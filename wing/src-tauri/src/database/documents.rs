use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::borrow::Cow;

use super::Database;
mod pdf;
pub(crate) use pdf::{MAX_PDF_BYTES, MAX_PDF_JSON, PdfImport, PdfOriginal, PdfPage};

const MAX_HTML_BYTES: usize = 256 * 1024;
const MAX_OFFER_BYTES: usize = 64 * 1024;
const MAX_WORD_BYTES: usize = 512 * 1024;
const MAX_TITLE_CHARS: usize = 120;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum DocumentKind {
    Html,
    Word,
    Pdf,
}

impl DocumentKind {
    fn name(self) -> &'static str {
        match self {
            Self::Html => "html",
            Self::Word => "word",
            Self::Pdf => "pdf",
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub(crate) enum DocumentContent {
    Html {
        source: String,
    },
    Word {
        #[serde(rename = "schemaVersion")]
        schema_version: u32,
        body: Value,
        warnings: Vec<String>,
    },
    Pdf {
        #[serde(rename = "schemaVersion")]
        schema_version: u32,
        original: PdfOriginal,
        pages: Vec<PdfPage>,
    },
}

impl DocumentContent {
    fn kind(&self) -> DocumentKind {
        match self {
            Self::Html { .. } => DocumentKind::Html,
            Self::Word { .. } => DocumentKind::Word,
            Self::Pdf { .. } => DocumentKind::Pdf,
        }
    }

    fn encode(&self, offer: bool) -> Result<Cow<'_, str>, String> {
        match self {
            Self::Pdf {
                schema_version,
                original,
                pages,
            } => {
                if *schema_version != 1 || offer {
                    return Err("Unsupported PDF version or artifact offer.".into());
                }
                pdf::validate_pdf(original, pages)?;
                let payload = serde_json::to_string(self).map_err(|e| e.to_string())?;
                if payload.len() > MAX_PDF_JSON {
                    return Err("PDF metadata exceeds 1 MiB.".into());
                }
                Ok(Cow::Owned(payload))
            }
            Self::Html { source } => {
                let max_bytes = if offer {
                    MAX_OFFER_BYTES
                } else {
                    MAX_HTML_BYTES
                };
                if source.len() > max_bytes {
                    return Err(format!(
                        "HTML source exceeds the {} KiB limit.",
                        max_bytes / 1024
                    ));
                }
                if source.contains('\0') {
                    return Err("HTML source contains a null character.".into());
                }
                Ok(Cow::Borrowed(source))
            }
            Self::Word {
                schema_version,
                body,
                warnings,
            } => {
                if *schema_version != 1
                    || body.get("type").and_then(Value::as_str) != Some("doc")
                    || !body
                        .get("content")
                        .and_then(Value::as_array)
                        .is_some_and(|items| !items.is_empty())
                    || warnings.len() > 12
                    || warnings.iter().any(|text| {
                        text.is_empty()
                            || text.chars().count() > 240
                            || text.chars().any(char::is_control)
                    })
                {
                    return Err(
                        "The Word document has invalid content or an unsupported version.".into(),
                    );
                }
                validate_word_body(body)?;
                let payload = serde_json::to_string(self).map_err(|error| error.to_string())?;
                let max_bytes = if offer {
                    2 * MAX_OFFER_BYTES
                } else {
                    MAX_WORD_BYTES
                };
                if payload.len() > max_bytes {
                    return Err(format!(
                        "Word document content exceeds the {} KiB limit.",
                        max_bytes / 1024
                    ));
                }
                Ok(Cow::Owned(payload))
            }
        }
    }
}

fn validate_word_body(body: &Value) -> Result<(), String> {
    fn children(
        value: Option<&Value>,
        allowed: &[&str],
        depth: usize,
        optional: bool,
        remaining: &mut usize,
    ) -> Result<(), String> {
        let invalid =
            || "The Word document contains invalid or unsupported editor content.".to_string();
        let Some(value) = value else {
            return if optional { Ok(()) } else { Err(invalid()) };
        };
        let items = value.as_array().ok_or_else(invalid)?;
        if (!optional && items.is_empty()) || depth > 32 || items.len() > *remaining {
            return Err(invalid());
        }
        let blocks = &["paragraph", "heading", "orderedList", "bulletList", "table"];
        for item in items {
            *remaining = remaining.checked_sub(1).ok_or_else(invalid)?;
            let kind = item
                .get("type")
                .and_then(Value::as_str)
                .ok_or_else(invalid)?;
            if !allowed.contains(&kind) {
                return Err(invalid());
            }
            let content = item.get("content");
            let attrs = item.get("attrs");
            let bounded = |key, high| {
                attrs
                    .and_then(|attrs| attrs.get(key))
                    .and_then(Value::as_u64)
                    .is_some_and(|number| (1..=high).contains(&number))
            };
            match kind {
                "text" => {
                    let text = item
                        .get("text")
                        .and_then(Value::as_str)
                        .ok_or_else(invalid)?;
                    if text.is_empty()
                        || text.chars().any(|ch| {
                            (ch.is_control() && !matches!(ch, '\t' | '\n' | '\r'))
                                || matches!(ch, '\u{fffe}' | '\u{ffff}')
                        })
                    {
                        return Err(invalid());
                    }
                    if let Some(marks) = item.get("marks") {
                        let marks = marks.as_array().ok_or_else(invalid)?;
                        let mut seen = Vec::new();
                        for mark in marks {
                            let mark = mark
                                .get("type")
                                .and_then(Value::as_str)
                                .ok_or_else(invalid)?;
                            if !["bold", "italic"].contains(&mark) || seen.contains(&mark) {
                                return Err(invalid());
                            }
                            seen.push(mark);
                        }
                    }
                }
                "hardBreak" => {}
                "paragraph" | "heading" => {
                    if kind == "heading" && !bounded("level", 3) {
                        return Err(invalid());
                    }
                    children(content, &["text", "hardBreak"], depth + 1, true, remaining)?;
                }
                "orderedList" | "bulletList" => {
                    if kind == "orderedList" && !bounded("start", 9999) {
                        return Err(invalid());
                    }
                    children(content, &["listItem"], depth + 1, false, remaining)?;
                }
                "listItem" | "tableCell" | "tableHeader" => {
                    if kind == "listItem" {
                        if content
                            .and_then(Value::as_array)
                            .and_then(|items| items.first())
                            .and_then(|item| item.get("type"))
                            .and_then(Value::as_str)
                            != Some("paragraph")
                        {
                            return Err(invalid());
                        }
                    } else if !bounded("colspan", 32) || !bounded("rowspan", 64) {
                        return Err(invalid());
                    }
                    children(content, blocks, depth + 1, false, remaining)?;
                }
                "table" => children(content, &["tableRow"], depth + 1, false, remaining)?,
                "tableRow" => children(
                    content,
                    &["tableCell", "tableHeader"],
                    depth + 1,
                    false,
                    remaining,
                )?,
                _ => return Err(invalid()),
            }
        }
        Ok(())
    }
    children(
        body.get("content"),
        &["paragraph", "heading", "orderedList", "bulletList", "table"],
        0,
        false,
        &mut 16_000,
    )
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DocumentOrigin {
    chat_id: String,
    message_id: String,
    fence_ordinal: u16,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NewDocument {
    id: String,
    title: String,
    content: DocumentContent,
    origin: Option<DocumentOrigin>,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct DocumentSummary {
    id: String,
    title: String,
    kind: DocumentKind,
    revision: u32,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Document {
    summary: DocumentSummary,
    content: DocumentContent,
    #[serde(skip_serializing_if = "Option::is_none")]
    recovery: Option<Recovery>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct StageDraft {
    id: String,
    draft_id: String,
    replaces: Option<String>,
    base_revision: u32,
    title: String,
    content: DocumentContent,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Recovery {
    id: String,
    base_revision: u32,
    title: String,
    content: DocumentContent,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub(crate) enum SaveDraftResult {
    Saved { revision: u32 },
    Conflict { revision: u32 },
}

pub(super) fn migrate(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE documents (
                 id TEXT PRIMARY KEY NOT NULL,
                 title TEXT NOT NULL,
                 kind TEXT NOT NULL,
                 revision INTEGER NOT NULL CHECK (revision BETWEEN 1 AND 4294967295),
                 origin TEXT UNIQUE,
                 payload TEXT NOT NULL
             );
             CREATE TABLE document_assets (
                 id TEXT PRIMARY KEY NOT NULL,
                 document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                 content_type TEXT NOT NULL,
                 payload BLOB NOT NULL
             );
             CREATE INDEX document_assets_document_id ON document_assets(document_id);",
        )
        .map_err(|error| format!("Couldn't initialize the document store: {error}"))
}

pub(super) fn migrate_drafts(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE document_drafts (
             document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
             draft_id TEXT NOT NULL,
             base_revision INTEGER NOT NULL CHECK (base_revision BETWEEN 1 AND 4294967295),
             title TEXT NOT NULL,
             payload TEXT NOT NULL,
             updated_at REAL NOT NULL,
             PRIMARY KEY (document_id, draft_id)
         );",
        )
        .map_err(database_error)
}

impl Database {
    pub(crate) fn list_documents(&self) -> Result<Vec<DocumentSummary>, String> {
        let mut statement = self
            .connection
            .prepare("SELECT id, title, kind, revision FROM documents ORDER BY rowid DESC")
            .map_err(database_error)?;
        statement
            .query_map([], read_summary)
            .map_err(database_error)?
            .map(|row| row.map_err(database_error).and_then(validate_summary))
            .collect()
    }

    pub(crate) fn open_document(&self, id: &str) -> Result<Document, String> {
        if !valid_id(id) {
            return Err("Invalid document ID.".into());
        }
        open_document(&self.connection, id, true)
    }

    pub(crate) fn create_document(&mut self, new: NewDocument) -> Result<Document, String> {
        if new.content.kind() == DocumentKind::Pdf {
            return Err("PDF documents require an owned original import or copy.".into());
        }
        let title = new.title.trim();
        if !valid_id(&new.id) || !valid_title(title) {
            return Err("Invalid document ID or title.".into());
        }
        let origin = new
            .origin
            .map(|origin| {
                if origin.chat_id.is_empty()
                    || origin.chat_id.len() > 256
                    || !valid_id(&origin.message_id)
                    || origin.fence_ordinal > 1023
                {
                    return Err("Invalid chat artifact origin.".to_string());
                }
                serde_json::to_string(&origin).map_err(|error| error.to_string())
            })
            .transpose()?;
        let payload = new.content.encode(origin.is_some())?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        if let Some(origin) = &origin {
            let existing = transaction
                .query_row(
                    "SELECT id FROM documents WHERE origin = ?1",
                    [origin],
                    |row| row.get::<_, String>(0),
                )
                .optional()
                .map_err(database_error)?;
            if let Some(id) = existing {
                return open_document(&transaction, &id, true);
            }
        }
        transaction
            .execute(
                "INSERT INTO documents (id, title, kind, revision, origin, payload)
                 VALUES (?1, ?2, ?3, 1, ?4, ?5)
                 ON CONFLICT(id) DO NOTHING",
                params![
                    new.id,
                    title,
                    new.content.kind().name(),
                    origin,
                    payload.as_ref()
                ],
            )
            .map_err(database_error)?;
        let document = open_document(&transaction, &new.id, true)?;
        transaction.commit().map_err(database_error)?;
        Ok(document)
    }

    pub(crate) fn stage_document_draft(&mut self, draft: StageDraft) -> Result<(), String> {
        let title = draft.title.trim();
        if !valid_id(&draft.id)
            || !valid_id(&draft.draft_id)
            || draft.base_revision == 0
            || !valid_title(title)
            || draft
                .replaces
                .as_ref()
                .is_some_and(|id| !valid_id(id) || id == &draft.draft_id)
        {
            return Err("Invalid document draft metadata.".into());
        }
        let payload = draft.content.encode(false)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        pdf::unchanged_pdf(&transaction, &draft.id, &draft.content)?;
        let changed = transaction.execute(
            "INSERT INTO document_drafts (document_id, draft_id, base_revision, title, payload, updated_at)
             SELECT id, ?2, ?3, ?4, ?5, unixepoch('subsec')
             FROM documents WHERE id = ?1 AND kind = ?6
             ON CONFLICT(document_id, draft_id) DO UPDATE SET
                 base_revision = excluded.base_revision, title = excluded.title,
                 payload = excluded.payload, updated_at = excluded.updated_at",
            params![draft.id, draft.draft_id, draft.base_revision, title, payload.as_ref(), draft.content.kind().name()],
        ).map_err(database_error)?;
        if changed != 1 {
            return Err("The document is missing or uses a different format.".into());
        }
        if let Some(previous) = &draft.replaces {
            delete_draft(&transaction, &draft.id, previous)?;
        }
        transaction.commit().map_err(database_error)
    }

    pub(crate) fn commit_document_draft(
        &mut self,
        id: &str,
        draft_id: &str,
    ) -> Result<SaveDraftResult, String> {
        if !valid_id(id) || !valid_id(draft_id) {
            return Err("Invalid document or draft ID.".into());
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let summary = transaction
            .query_row(
                "SELECT id, title, kind, revision FROM documents WHERE id = ?1",
                [id],
                read_summary,
            )
            .optional()
            .map_err(database_error)?
            .ok_or("The local document was not found.")?;
        let recovery = read_recovery(&transaction, &summary, Some(draft_id))?
            .ok_or("The local draft was not found. Retry to back up the current edits.")?;
        if summary.revision != recovery.base_revision {
            return Ok(SaveDraftResult::Conflict {
                revision: summary.revision,
            });
        }
        let next = summary
            .revision
            .checked_add(1)
            .ok_or("The document revision limit was reached.")?;
        let payload = recovery.content.encode(false)?;
        pdf::unchanged_pdf(&transaction, id, &recovery.content)?;
        transaction.execute(
            "UPDATE documents SET title = ?1, payload = ?2, revision = ?3 WHERE id = ?4 AND revision = ?5",
            params![recovery.title, payload.as_ref(), next, id, recovery.base_revision],
        ).map_err(database_error)?;
        delete_draft(&transaction, id, draft_id)?;
        transaction.commit().map_err(database_error)?;
        Ok(SaveDraftResult::Saved { revision: next })
    }

    pub(crate) fn discard_document_draft(&self, id: &str, draft_id: &str) -> Result<(), String> {
        if !valid_id(id) || !valid_id(draft_id) {
            return Err("Invalid document or draft ID.".into());
        }
        delete_draft(&self.connection, id, draft_id)
    }

    pub(crate) fn word_export_title(&self, id: &str, revision: u32) -> Result<String, String> {
        if !valid_id(id) {
            return Err("Invalid document ID.".into());
        }
        let document = open_document(&self.connection, id, false)?;
        if document.summary.kind != DocumentKind::Word || document.summary.revision != revision {
            return Err(
                "The saved Word document changed. Export the current version again.".into(),
            );
        }
        Ok(document.summary.title)
    }
}

fn valid_id(id: &str) -> bool {
    id.len() == 32
        && id
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn valid_title(title: &str) -> bool {
    !title.trim().is_empty()
        && title.chars().count() <= MAX_TITLE_CHARS
        && !title.chars().any(char::is_control)
}

fn validate_summary(summary: DocumentSummary) -> Result<DocumentSummary, String> {
    if !valid_id(&summary.id) || !valid_title(&summary.title) || summary.revision == 0 {
        return Err("A local document has invalid metadata.".into());
    }
    Ok(summary)
}

fn read_summary(row: &Row<'_>) -> rusqlite::Result<DocumentSummary> {
    let kind = match row.get_ref(2)?.as_str()? {
        "html" => DocumentKind::Html,
        "word" => DocumentKind::Word,
        "pdf" => DocumentKind::Pdf,
        _ => return Err(rusqlite::Error::InvalidQuery),
    };
    Ok(DocumentSummary {
        id: row.get(0)?,
        title: row.get(1)?,
        kind,
        revision: row.get(3)?,
    })
}

fn open_document(connection: &Connection, id: &str, recover: bool) -> Result<Document, String> {
    let (summary, payload) = connection
        .query_row(
            "SELECT id, title, kind, revision,
                    CASE WHEN length(CAST(payload AS BLOB)) <=
                        CASE kind WHEN 'html' THEN ?2 WHEN 'word' THEN ?3 WHEN 'pdf' THEN ?4 ELSE 0 END THEN payload ELSE NULL END
             FROM documents WHERE id = ?1",
            params![id, MAX_HTML_BYTES as u32, MAX_WORD_BYTES as u32, MAX_PDF_JSON as u32],
            |row| Ok((read_summary(row)?, row.get::<_, Option<String>>(4)?)),
        )
        .optional()
        .map_err(database_error)?
        .ok_or("The local document was not found.")?;
    let summary = validate_summary(summary)?;
    let content = decode_payload(summary.kind, payload)?;
    let recovery = if recover {
        read_recovery(connection, &summary, None)?
    } else {
        None
    };
    Ok(Document {
        summary,
        content,
        recovery,
    })
}

fn decode_payload(kind: DocumentKind, payload: Option<String>) -> Result<DocumentContent, String> {
    let payload = payload.ok_or("The saved document exceeds its size limit.")?;
    let content = match kind {
        DocumentKind::Html => DocumentContent::Html { source: payload },
        DocumentKind::Word | DocumentKind::Pdf => {
            let content: DocumentContent = serde_json::from_str(&payload)
                .map_err(|_| "The saved Word document has an unrecognized format.")?;
            if content.kind() != kind {
                return Err("The saved document format does not match its file type.".into());
            }
            content
        }
    };
    content.encode(false)?;
    Ok(content)
}

fn read_recovery(
    connection: &Connection,
    summary: &DocumentSummary,
    id: Option<&str>,
) -> Result<Option<Recovery>, String> {
    let entry = connection
        .query_row(
            "SELECT draft_id, base_revision, title,
            CASE WHEN length(CAST(payload AS BLOB)) <= ?3 THEN payload ELSE NULL END
         FROM document_drafts
         WHERE document_id = ?1 AND (?2 IS NULL OR draft_id = ?2)
         ORDER BY updated_at DESC, rowid DESC LIMIT 1",
            params![
                summary.id,
                id,
                match summary.kind {
                    DocumentKind::Html => MAX_HTML_BYTES,
                    DocumentKind::Word => MAX_WORD_BYTES,
                    DocumentKind::Pdf => MAX_PDF_JSON,
                } as u32
            ],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, u32>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, Option<String>>(3)?,
                ))
            },
        )
        .optional()
        .map_err(database_error)?;
    entry
        .map(|(id, base_revision, title, payload)| {
            if !valid_id(&id) || base_revision == 0 || !valid_title(&title) {
                return Err("The local recovery draft has invalid metadata.".into());
            }
            Ok(Recovery {
                id,
                base_revision,
                title,
                content: decode_payload(summary.kind, payload)?,
            })
        })
        .transpose()
}

fn delete_draft(connection: &Connection, id: &str, draft_id: &str) -> Result<(), String> {
    connection
        .execute(
            "DELETE FROM document_drafts WHERE document_id = ?1 AND draft_id = ?2",
            params![id, draft_id],
        )
        .map_err(database_error)?;
    Ok(())
}

fn database_error(error: rusqlite::Error) -> String {
    format!("Couldn't access the local document store: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::tests::TestDir;
    use serde_json::json;

    const ID: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const COPY_ID: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const DRAFT_ID: &str = "dddddddddddddddddddddddddddddddd";
    const OTHER_DRAFT_ID: &str = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

    fn html(source: &str) -> DocumentContent {
        DocumentContent::Html {
            source: source.into(),
        }
    }

    fn offer(id: &str) -> NewDocument {
        NewDocument {
            id: id.into(),
            title: "Draft".into(),
            content: html("<p>Original</p>"),
            origin: Some(DocumentOrigin {
                chat_id: "chat".into(),
                message_id: "cccccccccccccccccccccccccccccccc".into(),
                fence_ordinal: 1,
            }),
        }
    }

    fn draft(id: &str, draft_id: &str, content: DocumentContent) -> StageDraft {
        StageDraft {
            id: id.into(),
            draft_id: draft_id.into(),
            replaces: None,
            base_revision: 1,
            title: "Renamed".into(),
            content,
        }
    }

    #[test]
    fn v1_migration_keeps_workspace_and_document_edits_independent() {
        let dir = TestDir::new();
        let path = dir.database();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let legacy = Connection::open(&path).unwrap();
        legacy.execute_batch(
            "CREATE TABLE workspace_state (id INTEGER PRIMARY KEY, revision INTEGER, document TEXT);
             INSERT INTO workspace_state VALUES (1, 7, '{\"chats\":[\"original chat\"]}');
             PRAGMA user_version = 1;",
        ).unwrap();
        drop(legacy);

        let mut first = Database::open(&path).unwrap();
        assert!(first.list_documents().unwrap().is_empty());
        assert_eq!(first.create_document(offer(ID)).unwrap().summary.id, ID);
        let mut second = Database::open(&path).unwrap();
        assert_eq!(
            second.create_document(offer(COPY_ID)).unwrap().summary.id,
            ID
        );
        second
            .stage_document_draft(draft(ID, OTHER_DRAFT_ID, html("stale")))
            .unwrap();
        first
            .stage_document_draft(draft(ID, DRAFT_ID, html("<p>Edited</p>")))
            .unwrap();
        assert_eq!(
            first.commit_document_draft(ID, DRAFT_ID).unwrap(),
            SaveDraftResult::Saved { revision: 2 }
        );
        assert_eq!(
            second.commit_document_draft(ID, OTHER_DRAFT_ID).unwrap(),
            SaveDraftResult::Conflict { revision: 2 }
        );
        assert_eq!(second.list_documents().unwrap().len(), 1);
        let workspace = second.load().unwrap().unwrap();
        assert_eq!(workspace.revision, 7);
        assert_eq!(workspace.workspace, json!({ "chats": ["original chat"] }));
        drop(first);
        drop(second);

        let reopened = Database::open(&path).unwrap();
        let document = reopened.open_document(ID).unwrap();
        assert_eq!(document.content, html("<p>Edited</p>"));
        assert_eq!(document.summary.title, "Renamed");
        let recovery = document.recovery.unwrap();
        assert_eq!(recovery.base_revision, 1);
        assert_eq!(recovery.content, html("stale"));
        reopened.discard_document_draft(ID, OTHER_DRAFT_ID).unwrap();
        assert_eq!(reopened.open_document(ID).unwrap().recovery, None);
    }

    #[test]
    fn refuses_oversized_input_and_does_not_read_malformed_payloads() {
        let dir = TestDir::new();
        let mut db = Database::open(&dir.database()).unwrap();
        db.create_document(offer(ID)).unwrap();
        assert!(
            db.stage_document_draft(draft(ID, DRAFT_ID, html(&"é".repeat(MAX_HTML_BYTES))))
                .is_err()
        );
        assert!(
            db.stage_document_draft(draft(ID, DRAFT_ID, html("null \0 byte")))
                .is_err()
        );
        assert_eq!(db.open_document(ID).unwrap().summary.revision, 1);
        db.connection
            .execute(
                "UPDATE documents SET payload = ?1 WHERE id = ?2",
                params!["\0", ID],
            )
            .unwrap();
        assert_eq!(db.list_documents().unwrap().len(), 1);
        assert!(db.open_document(ID).is_err());
    }

    fn word(body: Value) -> DocumentContent {
        DocumentContent::Word {
            schema_version: 1,
            body,
            warnings: vec!["Page layout may change.".into()],
        }
    }

    #[test]
    fn word_draft_survives_failed_commit_and_reopen_until_explicit_retry() {
        let dir = TestDir::new();
        let path = dir.database();
        let original = json!({"type":"doc","content":[{"type":"paragraph","content":[]}]});
        let edited = json!({"type":"doc","content":[
            {"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Report","marks":[{"type":"bold"}]}]},
            {"type":"table","content":[{"type":"tableRow","content":[
                {"type":"tableCell","attrs":{"colspan":1,"rowspan":1},"content":[{"type":"paragraph","content":[{"type":"text","text":"Cell"}]}]}
            ]}]}
        ]});
        let mut db = Database::open(&path).unwrap();
        db.create_document(NewDocument {
            id: ID.into(),
            title: "Report".into(),
            content: word(original.clone()),
            origin: None,
        })
        .unwrap();
        db.stage_document_draft(draft(ID, DRAFT_ID, word(edited.clone())))
            .unwrap();
        db.connection
            .execute_batch(
                "CREATE TRIGGER fail_document_write BEFORE UPDATE ON documents
             BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;",
            )
            .unwrap();
        assert!(db.commit_document_draft(ID, DRAFT_ID).is_err());
        drop(db);

        let mut reopened = Database::open(&path).unwrap();
        let recovered = reopened.open_document(ID).unwrap();
        assert_eq!(recovered.summary.revision, 1);
        assert_eq!(recovered.content, word(original));
        assert_eq!(recovered.recovery.unwrap().content, word(edited.clone()));
        reopened
            .connection
            .execute_batch("DROP TRIGGER fail_document_write;")
            .unwrap();
        assert_eq!(
            reopened.commit_document_draft(ID, DRAFT_ID).unwrap(),
            SaveDraftResult::Saved { revision: 2 }
        );
        drop(reopened);
        let reopened = Database::open(&path).unwrap();
        let saved = reopened.open_document(ID).unwrap();
        assert_eq!(saved.content, word(edited));
        assert_eq!(saved.recovery, None);
        assert_eq!(reopened.word_export_title(ID, 2).unwrap(), "Renamed");
        assert!(reopened.word_export_title(ID, 1).is_err());
    }

    #[test]
    fn replacing_a_recovered_draft_is_atomic_and_does_not_remove_other_sessions() {
        let dir = TestDir::new();
        let mut db = Database::open(&dir.database()).unwrap();
        db.create_document(offer(ID)).unwrap();
        db.stage_document_draft(draft(ID, DRAFT_ID, html("recovered")))
            .unwrap();
        db.stage_document_draft(draft(ID, OTHER_DRAFT_ID, html("other session")))
            .unwrap();
        let mut replacement = draft(ID, COPY_ID, html("latest edit"));
        replacement.replaces = Some(DRAFT_ID.into());
        db.stage_document_draft(replacement).unwrap();
        let summary = db.list_documents().unwrap().remove(0);
        assert!(
            read_recovery(&db.connection, &summary, Some(DRAFT_ID))
                .unwrap()
                .is_none()
        );
        assert_eq!(
            read_recovery(&db.connection, &summary, Some(OTHER_DRAFT_ID))
                .unwrap()
                .unwrap()
                .content,
            html("other session")
        );
        assert_eq!(
            db.commit_document_draft(ID, COPY_ID).unwrap(),
            SaveDraftResult::Saved { revision: 2 }
        );
        assert_eq!(
            db.commit_document_draft(ID, OTHER_DRAFT_ID).unwrap(),
            SaveDraftResult::Conflict { revision: 2 }
        );
        let recovered = db.open_document(ID).unwrap();
        assert_eq!(recovered.content, html("latest edit"));
        assert_eq!(recovered.recovery.unwrap().content, html("other session"));
    }

    #[test]
    fn native_word_boundary_rejects_unknown_nodes_marks_versions_and_limits() {
        let dir = TestDir::new();
        let mut db = Database::open(&dir.database()).unwrap();
        let original = json!({"type":"doc","content":[{"type":"paragraph","content":[]}]});
        db.create_document(NewDocument {
            id: ID.into(),
            title: "Report".into(),
            content: word(original),
            origin: None,
        })
        .unwrap();
        for node in [
            json!({"type":"image","attrs":{"src":"https://invalid/"}}),
            json!({"type":"heading","attrs":{"level":9},"content":[]}),
            json!({"type":"paragraph","content":[{"type":"text","text":"Link","marks":[{"type":"link","attrs":{"href":"https://invalid/"}}]}]}),
            json!({"type":"orderedList","attrs":{"start":0},"content":[{"type":"listItem","content":[{"type":"paragraph"}]}]}),
            json!({"type":"paragraph","content":[{"type":"text","text":"bad\u{0001}"}]}),
            json!({"type":"table","content":[]}),
        ] {
            assert!(
                db.stage_document_draft(draft(
                    ID,
                    DRAFT_ID,
                    word(json!({"type":"doc","content":[node]}))
                ))
                .is_err()
            );
        }
        assert!(db.stage_document_draft(draft(ID, DRAFT_ID, word(json!({
            "type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"x".repeat(MAX_WORD_BYTES)}]}]
        })))).is_err());
        let mut version = word(json!({"type":"doc","content":[{"type":"paragraph"}]}));
        if let DocumentContent::Word { schema_version, .. } = &mut version {
            *schema_version = 2;
        }
        assert!(
            db.stage_document_draft(draft(ID, DRAFT_ID, version))
                .is_err()
        );
        assert_eq!(db.open_document(ID).unwrap().summary.revision, 1);
        assert_eq!(db.open_document(ID).unwrap().recovery, None);
    }
}
