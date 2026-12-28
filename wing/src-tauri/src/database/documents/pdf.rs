use super::*;
use sha2::{Digest, Sha256};

pub(crate) const MAX_PDF_BYTES: usize = 50_000_000;
pub(crate) const MAX_PDF_JSON: usize = 1024 * 1024;

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PdfOriginal {
    asset_id: String,
    sha256: String,
    byte_length: usize,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::tests::TestDir;
    const ID: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const COPY: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const DRAFT: &str = "dddddddddddddddddddddddddddddddd";
    const OTHER: &str = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
    const BYTES: &[u8] = include_bytes!("../../../../tests/fixtures/pdf/geometry.pdf");
    fn manifest(id: &str) -> PdfImport {
        PdfImport {
            id: id.into(),
            title: "Geometry".into(),
            pages: [0, 90, 180, 270, 90]
                .into_iter()
                .enumerate()
                .map(|(i, rotation)| PdfPage {
                    view_box: [20., 30., 220., 130.],
                    rotation,
                    user_unit: if i == 4 { 2. } else { 1. },
                })
                .collect(),
        }
    }
    fn stage(content: DocumentContent, draft_id: &str) -> StageDraft {
        StageDraft {
            id: ID.into(),
            draft_id: draft_id.into(),
            replaces: None,
            base_revision: 1,
            title: "Renamed PDF".into(),
            content,
        }
    }
    fn original(content: &DocumentContent) -> &PdfOriginal {
        let DocumentContent::Pdf { original, .. } = content else {
            panic!("not PDF")
        };
        original
    }
    #[test]
    fn original_bytes_are_immutable_through_save_recovery_conflict_and_owned_copy() {
        let dir = TestDir::new();
        let path = dir.database();
        let mut db = Database::open(&path).unwrap();
        let initial = db.import_pdf_document(manifest(ID), BYTES).unwrap();
        let original_id = original(&initial.content).asset_id.clone();
        assert_eq!(
            original(&initial.content).sha256,
            format!("{:x}", Sha256::digest(BYTES))
        );
        assert_eq!(
            db.import_pdf_document(manifest(ID), BYTES).unwrap(),
            initial
        );
        assert!(
            db.create_document(NewDocument {
                id: COPY.into(),
                title: "Forged".into(),
                content: initial.content.clone(),
                origin: None
            })
            .is_err()
        );
        db.stage_document_draft(stage(initial.content.clone(), OTHER))
            .unwrap();
        db.stage_document_draft(stage(initial.content.clone(), DRAFT))
            .unwrap();
        db.connection.execute_batch("CREATE TRIGGER fail_pdf BEFORE UPDATE ON documents BEGIN SELECT RAISE(ABORT,'failed save'); END;").unwrap();
        assert!(db.commit_document_draft(ID, DRAFT).is_err());
        drop(db);
        let mut db = Database::open(&path).unwrap();
        assert!(db.open_document(ID).unwrap().recovery.is_some());
        assert_eq!(db.read_pdf_original(ID, &original_id).unwrap(), BYTES);
        db.connection
            .execute_batch("DROP TRIGGER fail_pdf;")
            .unwrap();
        assert_eq!(
            db.commit_document_draft(ID, DRAFT).unwrap(),
            SaveDraftResult::Saved { revision: 2 }
        );
        assert_eq!(
            db.commit_document_draft(ID, OTHER).unwrap(),
            SaveDraftResult::Conflict { revision: 2 }
        );
        let recovered = db.open_document(ID).unwrap().recovery.unwrap();
        let copy = db
            .copy_pdf_document(
                ID,
                NewDocument {
                    id: COPY.into(),
                    title: "PDF copy".into(),
                    content: recovered.content,
                    origin: None,
                },
            )
            .unwrap();
        let copy_asset = &original(&copy.content).asset_id;
        assert_ne!(copy_asset, &original_id);
        assert_eq!(db.read_pdf_original(COPY, copy_asset).unwrap(), BYTES);
        assert!(db.read_pdf_original(ID, copy_asset).is_err());
        assert!(db.read_pdf_original(COPY, &original_id).is_err());
        assert_eq!(db.read_pdf_original(ID, &original_id).unwrap(), BYTES);
        assert!(db.load().unwrap().is_none());
        let saved = db.open_document(ID).unwrap();
        assert_eq!(saved.content, initial.content);
        assert_eq!(saved.summary.title, "Renamed PDF");
        assert!(serde_json::to_string(&saved.content).unwrap().len() < 2048);
    }
    #[test]
    fn forged_references_pages_versions_and_import_ids_are_rejected() {
        let dir = TestDir::new();
        let mut db = Database::open(&dir.database()).unwrap();
        let initial = db.import_pdf_document(manifest(ID), BYTES).unwrap();
        for change in ["asset", "hash", "size", "page", "version"] {
            let mut content = initial.content.clone();
            if let DocumentContent::Pdf {
                original,
                pages,
                schema_version,
            } = &mut content
            {
                match change {
                    "asset" => original.asset_id = COPY.into(),
                    "hash" => original.sha256 = "0".repeat(64),
                    "size" => original.byte_length += 1,
                    "page" => pages[0].rotation = 90,
                    "version" => *schema_version = 2,
                    _ => unreachable!(),
                }
            }
            assert!(db.stage_document_draft(stage(content, DRAFT)).is_err());
        }
        assert!(
            db.import_pdf_document(manifest(ID), b"%PDF-different")
                .is_err()
        );
        let mut bad = manifest(COPY);
        bad.pages = vec![];
        assert!(db.import_pdf_document(bad, BYTES).is_err());
        let mut bad = manifest(COPY);
        bad.pages = vec![manifest(ID).pages[0].clone(); 501];
        assert!(db.import_pdf_document(bad, BYTES).is_err());
        let mut bad = manifest(COPY);
        bad.pages[0].view_box[2] = 1e9;
        assert!(db.import_pdf_document(bad, BYTES).is_err());
        let mut data = serde_json::to_value(&initial.content).unwrap();
        data["annotations"] = serde_json::json!([]);
        assert!(serde_json::from_value::<DocumentContent>(data).is_err());
        assert_eq!(db.open_document(ID).unwrap(), initial);
    }
    #[test]
    fn import_rolls_back_document_when_asset_insertion_fails() {
        let dir = TestDir::new();
        let mut db = Database::open(&dir.database()).unwrap();
        db.connection.execute_batch("CREATE TRIGGER fail_asset BEFORE INSERT ON document_assets BEGIN SELECT RAISE(ABORT,'asset failed'); END;").unwrap();
        assert!(db.import_pdf_document(manifest(ID), BYTES).is_err());
        assert!(db.list_documents().unwrap().is_empty());
        assert_eq!(
            db.connection
                .query_row("SELECT count(*) FROM document_assets", [], |r| r
                    .get::<_, u32>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn exact_byte_limit_is_accepted_and_oversized_blob_is_not_read() {
        let dir = TestDir::new();
        let mut db = Database::open(&dir.database()).unwrap();
        let mut bytes = vec![0; MAX_PDF_BYTES];
        bytes[..5].copy_from_slice(b"%PDF-");
        let doc = db.import_pdf_document(manifest(ID), &bytes).unwrap();
        let asset = &original(&doc.content).asset_id;
        assert_eq!(
            db.read_pdf_original(ID, asset).unwrap().len(),
            MAX_PDF_BYTES
        );
        bytes.push(0);
        assert!(db.import_pdf_document(manifest(COPY), &bytes).is_err());
        db.connection
            .execute(
                "UPDATE document_assets SET payload=zeroblob(?1) WHERE id=?2",
                params![(MAX_PDF_BYTES + 1) as i64, asset],
            )
            .unwrap();
        assert!(db.read_pdf_original(ID, asset).is_err());
        assert_eq!(db.list_documents().unwrap().len(), 1);
    }
}
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct PdfPage {
    view_box: [f64; 4],
    rotation: u16,
    user_unit: f64,
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PdfImport {
    id: String,
    title: String,
    pages: Vec<PdfPage>,
}

pub(super) fn validate_pages(pages: &[PdfPage]) -> Result<(), String> {
    if pages.is_empty() || pages.len() > 500 {
        return Err("PDF documents must have 1–500 pages.".into());
    }
    for page in pages {
        let [x1, y1, x2, y2] = page.view_box;
        if !page.view_box.iter().all(|n| n.is_finite())
            || ![0, 90, 180, 270].contains(&page.rotation)
            || !page.user_unit.is_finite()
            || page.user_unit <= 0.0
            || x2 <= x1
            || y2 <= y1
            || (x2 - x1) * page.user_unit <= 0.0
            || (y2 - y1) * page.user_unit <= 0.0
            || (x2 - x1) * page.user_unit > 100_000.0
            || (y2 - y1) * page.user_unit > 100_000.0
        {
            return Err("The PDF page dimensions are invalid or too large.".into());
        }
    }
    Ok(())
}
pub(super) fn validate_pdf(original: &PdfOriginal, pages: &[PdfPage]) -> Result<(), String> {
    validate_pages(pages)?;
    if !valid_id(&original.asset_id)
        || original.sha256.len() != 64
        || !original
            .sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        || !(5..=MAX_PDF_BYTES).contains(&original.byte_length)
    {
        return Err("Invalid PDF original.".into());
    }
    Ok(())
}

pub(super) fn unchanged_pdf(
    connection: &Connection,
    id: &str,
    content: &DocumentContent,
) -> Result<(), String> {
    let saved = open_document(connection, id, false)?;
    match (&saved.content, content) {
        (
            DocumentContent::Pdf {
                original: a,
                pages: ap,
                ..
            },
            DocumentContent::Pdf {
                original: b,
                pages: bp,
                ..
            },
        ) if a == b && ap == bp => {
            let owned: bool = connection.query_row(
                "SELECT EXISTS(SELECT 1 FROM document_assets WHERE id=?1 AND document_id=?2 AND content_type='application/pdf' AND length(payload)=?3)",
                params![a.asset_id,id,a.byte_length as i64], |row|row.get(0)).map_err(database_error)?;
            if owned {
                Ok(())
            } else {
                Err("The PDF original is missing or not owned by this document.".into())
            }
        }
        (DocumentContent::Pdf { .. }, _) | (_, DocumentContent::Pdf { .. }) => {
            Err("PDF originals and page manifests cannot be changed.".into())
        }
        _ => Ok(()),
    }
}

impl Database {
    pub(crate) fn import_pdf_document(
        &mut self,
        import: PdfImport,
        bytes: &[u8],
    ) -> Result<Document, String> {
        if !valid_id(&import.id)
            || !valid_title(import.title.trim())
            || bytes.len() > MAX_PDF_BYTES
            || !bytes.starts_with(b"%PDF-")
        {
            return Err(
                "Invalid PDF import metadata, header, or file size (50 MB maximum).".into(),
            );
        }
        validate_pages(&import.pages)?;
        let hash = format!("{:x}", Sha256::digest(bytes));
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        let exists: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM documents WHERE id=?1)",
                [&import.id],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        if exists {
            let saved = open_document(&transaction, &import.id, true)?;
            if let DocumentContent::Pdf {
                original, pages, ..
            } = &saved.content
            {
                if original.sha256 == hash
                    && original.byte_length == bytes.len()
                    && pages == &import.pages
                {
                    return Ok(saved);
                }
            }
            return Err("This import ID already belongs to a different document.".into());
        }
        let asset_id: String = transaction
            .query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
            .map_err(database_error)?;
        let content = DocumentContent::Pdf {
            schema_version: 1,
            original: PdfOriginal {
                asset_id: asset_id.clone(),
                sha256: hash,
                byte_length: bytes.len(),
            },
            pages: import.pages,
        };
        let payload = content.encode(false)?;
        transaction
            .execute(
                "INSERT INTO documents (id,title,kind,revision,payload) VALUES (?1,?2,'pdf',1,?3)",
                params![import.id, import.title.trim(), payload.as_ref()],
            )
            .map_err(database_error)?;
        transaction.execute("INSERT INTO document_assets (id,document_id,content_type,payload) VALUES (?1,?2,'application/pdf',?3)",params![asset_id,import.id,bytes]).map_err(database_error)?;
        let document = open_document(&transaction, &import.id, true)?;
        transaction.commit().map_err(database_error)?;
        Ok(document)
    }

    pub(crate) fn read_pdf_original(
        &self,
        document_id: &str,
        asset_id: &str,
    ) -> Result<Vec<u8>, String> {
        if !valid_id(document_id) || !valid_id(asset_id) {
            return Err("Invalid PDF identity.".into());
        }
        self.connection.query_row(
            "SELECT payload FROM document_assets WHERE id=?1 AND document_id=?2 AND content_type='application/pdf' AND length(payload)<=?3",
            params![asset_id,document_id,MAX_PDF_BYTES as i64],|row|row.get(0)).optional().map_err(database_error)?.ok_or("The bounded PDF original was not found for this document.".into())
    }

    pub(crate) fn copy_pdf_document(
        &mut self,
        source_id: &str,
        mut new: NewDocument,
    ) -> Result<Document, String> {
        if !valid_id(source_id)
            || !valid_id(&new.id)
            || !valid_title(&new.title)
            || new.origin.is_some()
        {
            return Err("Invalid PDF copy metadata.".into());
        }
        new.content.encode(false)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(database_error)?;
        unchanged_pdf(&transaction, source_id, &new.content)?;
        let DocumentContent::Pdf { original, .. } = &mut new.content else {
            return Err("Only PDF copies use this operation.".into());
        };
        let source_asset = original.asset_id.clone();
        let exists: bool = transaction
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM documents WHERE id=?1)",
                [&new.id],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        if exists {
            let saved = open_document(&transaction, &new.id, true)?;
            let DocumentContent::Pdf {
                original: saved_original,
                pages: saved_pages,
                ..
            } = &saved.content
            else {
                return Err("The copy ID already exists.".into());
            };
            let DocumentContent::Pdf {
                original, pages, ..
            } = &new.content
            else {
                unreachable!()
            };
            if saved_original.sha256 != original.sha256
                || saved_original.byte_length != original.byte_length
                || pages != saved_pages
                || saved.summary.title != new.title
            {
                return Err("The copy ID already belongs to different content.".into());
            }
            return Ok(saved);
        }
        original.asset_id = transaction
            .query_row("SELECT lower(hex(randomblob(16)))", [], |row| row.get(0))
            .map_err(database_error)?;
        let asset_id = original.asset_id.clone();
        let payload = new.content.encode(false)?;
        transaction
            .execute(
                "INSERT INTO documents (id,title,kind,revision,payload) VALUES (?1,?2,'pdf',1,?3)",
                params![new.id, new.title, payload.as_ref()],
            )
            .map_err(database_error)?;
        let count = transaction.execute("INSERT INTO document_assets (id,document_id,content_type,payload) SELECT ?1,?2,content_type,payload FROM document_assets WHERE id=?3 AND document_id=?4 AND length(payload)<=?5",params![asset_id,new.id,source_asset,source_id,MAX_PDF_BYTES as i64]).map_err(database_error)?;
        if count != 1 {
            return Err("The PDF copy original is missing.".into());
        }
        let document = open_document(&transaction, &new.id, true)?;
        transaction.commit().map_err(database_error)?;
        Ok(document)
    }
}
