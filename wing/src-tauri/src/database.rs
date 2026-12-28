use std::{path::Path, time::Duration};

use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::Serialize;
use serde_json::Value;

mod documents;
mod attachments;
mod memories;
pub(crate) use attachments::{AttachmentData, AttachmentRef, AttachmentUpload, ResolvedAttachment};
#[cfg(test)]
pub(crate) use attachments::AttachmentKind;
pub(crate) use documents::{Document, DocumentSummary, NewDocument, SaveDraftResult, StageDraft};
pub(crate) use documents::{MAX_PDF_BYTES, MAX_PDF_JSON, PdfImport};
pub(crate) use memories::{
    CORE_PROFILE_BUDGET_CHARS, MAX_MEMORY_ACTIONS, Memory, MemoryAction, MemoryExpectation,
    MemoryKind, encode_memories, fingerprint as memory_fingerprint, parse_memory_actions,
};

const SCHEMA_VERSION: i64 = 8;
const BUSY_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredWorkspace {
    pub revision: u64,
    pub workspace: Value,
}

pub struct Database {
    connection: Connection,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path
            .parent()
            .filter(|parent| !parent.as_os_str().is_empty())
        {
            std::fs::create_dir_all(parent).map_err(|error| {
                format!(
                    "Couldn't create the workspace database directory {}: {error}",
                    parent.display()
                )
            })?;
        }

        let mut connection = Connection::open(path).map_err(|error| {
            format!(
                "Couldn't open the workspace database {}: {error}",
                path.display()
            )
        })?;
        connection
            .busy_timeout(BUSY_TIMEOUT)
            .map_err(|error| format!("Couldn't configure the workspace database: {error}"))?;
        connection
            .pragma_update(None, "journal_mode", "WAL")
            .map_err(|error| format!("Couldn't enable the workspace write-ahead log: {error}"))?;
        connection
            .pragma_update(None, "synchronous", "FULL")
            .map_err(|error| format!("Couldn't configure workspace durability: {error}"))?;
        connection
            .pragma_update(None, "foreign_keys", true)
            .map_err(|error| format!("Couldn't enable local foreign keys: {error}"))?;

        initialize(&mut connection)?;

        Ok(Self { connection })
    }

    pub fn load(&self) -> Result<Option<StoredWorkspace>, String> {
        let row = self
            .connection
            .query_row(
                "SELECT revision, document FROM workspace_state WHERE id = 1",
                [],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
            )
            .optional()
            .map_err(|error| format!("Couldn't read the workspace: {error}"))?;

        let Some((revision, document)) = row else {
            return Ok(None);
        };
        let revision = u64::try_from(revision)
            .map_err(|_| "The stored workspace revision is invalid.".to_string())?;
        let workspace = serde_json::from_str(&document)
            .map_err(|error| format!("Couldn't decode the stored workspace: {error}"))?;

        Ok(Some(StoredWorkspace {
            revision,
            workspace,
        }))
    }

    pub fn save(&mut self, revision: u64, workspace: Value) -> Result<u64, String> {
        let expected = i64::try_from(revision)
            .map_err(|_| "The workspace revision is out of range.".to_string())?;
        let document = serde_json::to_string(&workspace)
            .map_err(|error| format!("Couldn't encode the workspace: {error}"))?;

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|error| format!("Couldn't start the workspace save: {error}"))?;

        let stored = transaction
            .query_row(
                "SELECT revision FROM workspace_state WHERE id = 1",
                [],
                |row| row.get::<_, i64>(0),
            )
            .optional()
            .map_err(|error| format!("Couldn't check the workspace revision: {error}"))?;
        let current = stored.unwrap_or(0);
        if expected != current {
            return Err(format!(
                "Workspace revision {revision} is stale: the stored workspace is at revision {current}. Reopen the workspace before saving."
            ));
        }

        let next = current
            .checked_add(1)
            .ok_or_else(|| "The workspace revision limit was reached.".to_string())?;
        transaction
            .execute(
                "INSERT INTO workspace_state (id, revision, document) VALUES (1, ?1, ?2)
                 ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, document = excluded.document",
                params![next, document],
            )
            .map_err(|error| format!("Couldn't write the workspace: {error}"))?;
        transaction
            .commit()
            .map_err(|error| format!("Couldn't commit the workspace save: {error}"))?;

        Ok(next as u64)
    }
}

fn initialize(connection: &mut Connection) -> Result<(), String> {
    let transaction = connection
        .transaction_with_behavior(TransactionBehavior::Immediate)
        .map_err(|error| format!("Couldn't start workspace schema initialization: {error}"))?;
    let version: i64 = transaction
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|error| format!("Couldn't read the workspace schema version: {error}"))?;
    if version > SCHEMA_VERSION {
        return Err(format!(
            "The workspace database uses schema version {version}, but this app supports version {SCHEMA_VERSION}. Reopen with a newer app version."
        ));
    }
    if version == SCHEMA_VERSION {
        return Ok(());
    }

    if version == 0 {
        transaction
            .execute_batch(
                "CREATE TABLE IF NOT EXISTS workspace_state (
                  id INTEGER PRIMARY KEY CHECK (id = 1),
                  revision INTEGER NOT NULL CHECK (revision >= 0),
                  document TEXT NOT NULL
              );",
            )
            .map_err(|error| format!("Couldn't initialize the workspace database: {error}"))?;
    }
    if version < 2 {
        documents::migrate(&transaction)?;
    }
    if version < 3 { documents::migrate_drafts(&transaction)?; }
    if version < 4 { attachments::migrate(&transaction)?; }
    if version < 7 { memories::migrate(&transaction)?; }
    if version < 8 {
        memories::migrate_response_style(&transaction)?;
        memories::migrate_legacy_names(&transaction)?;
    }
    transaction
        .pragma_update(None, "user_version", SCHEMA_VERSION)
        .map_err(|error| format!("Couldn't record the workspace schema version: {error}"))?;
    transaction
        .commit()
        .map_err(|error| format!("Couldn't commit the workspace schema: {error}"))
}

#[cfg(test)]
mod tests {
    use std::{
        path::PathBuf,
        sync::{
            Arc, Barrier,
            atomic::{AtomicU64, Ordering},
        },
        thread,
    };

    use serde_json::json;

    use super::{Database, StoredWorkspace};

    pub(super) struct TestDir(PathBuf);

    impl TestDir {
        pub(super) fn new() -> Self {
            static NEXT: AtomicU64 = AtomicU64::new(0);
            let path = std::env::temp_dir().join(format!(
                "tnia-database-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        pub(super) fn database(&self) -> PathBuf {
            self.0.join("nested").join("workspace.db")
        }
    }

    impl Drop for TestDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn sample_workspace() -> serde_json::Value {
        json!({
            "settings": {
                "theme": "dark",
                "fontSize": 14,
                "settingsPanelWidth": 320
            },
            "history": [
                {
                    "id": "chat-1",
                    "title": "Plan the release",
                    "provider": "codex",
                    "updatedAt": "2026-12-09T10:00:00Z"
                },
                {
                    "id": "chat-2",
                    "title": "Fix the whitespace bug",
                    "provider": "claude",
                    "updatedAt": "2026-12-09T11:30:00Z"
                }
            ],
            "whitespace": "  leading spaces\n\tindented line\n\ntrailing spaces   \n"
        })
    }

    #[test]
    fn empty_database_loads_none_and_starts_at_revision_zero() {
        let dir = TestDir::new();
        let path = dir.database();

        let mut database = Database::open(&path).unwrap();
        assert_eq!(database.load().unwrap(), None);
        assert_eq!(database.save(0, json!({ "history": [] })).unwrap(), 1);

        drop(database);
        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.load().unwrap(),
            Some(StoredWorkspace {
                revision: 1,
                workspace: json!({ "history": [] }),
            })
        );
    }

    #[test]
    fn on_disk_roundtrip_preserves_whitespace_history_and_settings() {
        let dir = TestDir::new();
        let path = dir.database();
        let workspace = sample_workspace();

        let mut database = Database::open(&path).unwrap();
        assert_eq!(database.save(0, workspace.clone()).unwrap(), 1);
        drop(database);

        let database = Database::open(&path).unwrap();
        let stored = database.load().unwrap().unwrap();
        assert_eq!(stored.revision, 1);
        assert_eq!(stored.workspace, workspace);
        assert_eq!(
            stored.workspace["whitespace"],
            json!("  leading spaces\n\tindented line\n\ntrailing spaces   \n")
        );
        drop(database);

        let mut database = Database::open(&path).unwrap();
        let mut next = sample_workspace();
        next["settings"]["theme"] = json!("light");
        next["history"][0]["title"] = json!("Plan the release, revised");
        assert_eq!(database.save(1, next.clone()).unwrap(), 2);
        drop(database);

        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.load().unwrap(),
            Some(StoredWorkspace {
                revision: 2,
                workspace: next,
            })
        );
    }

    #[test]
    fn stale_save_is_rejected_and_newer_workspace_survives_reopen() {
        let dir = TestDir::new();
        let path = dir.database();
        let newest = json!({ "history": [{ "id": "newest" }], "settings": { "theme": "light" } });
        let stale = json!({ "history": [{ "id": "stale" }], "settings": { "theme": "dark" } });

        let mut database = Database::open(&path).unwrap();
        assert_eq!(database.save(0, json!({ "history": [] })).unwrap(), 1);
        assert_eq!(database.save(1, newest.clone()).unwrap(), 2);
        let error = database.save(0, stale.clone()).unwrap_err();
        assert!(error.contains("stale"), "{error}");
        assert!(error.contains("Reopen the workspace"), "{error}");
        assert_eq!(
            database.load().unwrap(),
            Some(StoredWorkspace {
                revision: 2,
                workspace: newest.clone(),
            })
        );
        drop(database);

        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.load().unwrap(),
            Some(StoredWorkspace {
                revision: 2,
                workspace: newest,
            })
        );
    }

    #[test]
    fn second_connection_cannot_overwrite_a_newer_revision() {
        let dir = TestDir::new();
        let path = dir.database();
        let first = json!({ "history": [{ "id": "first" }] });
        let second = json!({ "history": [{ "id": "second" }] });

        let mut one = Database::open(&path).unwrap();
        let mut two = Database::open(&path).unwrap();
        assert_eq!(one.save(0, first.clone()).unwrap(), 1);
        assert!(two.save(0, second).unwrap_err().contains("stale"));
        assert_eq!(
            two.load().unwrap(),
            Some(StoredWorkspace {
                revision: 1,
                workspace: first.clone(),
            })
        );
        assert_eq!(two.save(1, json!({ "history": [] })).unwrap(), 2);
        assert_eq!(one.load().unwrap().unwrap().revision, 2);
    }

    #[test]
    fn concurrent_writers_serialize_and_only_one_advances_the_revision() {
        let dir = TestDir::new();
        let path = dir.database();
        let barrier = Arc::new(Barrier::new(2));

        let first = Database::open(&path).unwrap();
        let second = Database::open(&path).unwrap();
        assert_eq!(first.load().unwrap(), None);

        let mut handles = Vec::new();
        for (mut database, id) in [(first, "first"), (second, "second")] {
            let barrier = Arc::clone(&barrier);
            handles.push(thread::spawn(move || {
                barrier.wait();
                database.save(0, json!({ "history": [{ "id": id }] }))
            }));
        }

        let mut succeeded = 0;
        let mut rejected = 0;
        for handle in handles {
            match handle.join().unwrap() {
                Ok(revision) => {
                    assert_eq!(revision, 1);
                    succeeded += 1;
                }
                Err(error) => {
                    assert!(error.contains("stale"), "{error}");
                    rejected += 1;
                }
            }
        }
        assert_eq!((succeeded, rejected), (1, 1));

        let database = Database::open(&path).unwrap();
        let stored = database.load().unwrap().unwrap();
        assert_eq!(stored.revision, 1);
        assert!(stored.workspace["history"].as_array().unwrap().len() == 1);
        assert!(matches!(
            stored.workspace["history"][0]["id"].as_str(),
            Some("first" | "second")
        ));
    }

    #[test]
    fn reopening_an_initialized_database_is_idempotent() {
        let dir = TestDir::new();
        let path = dir.database();

        for _ in 0..3 {
            let database = Database::open(&path).unwrap();
            assert_eq!(database.load().unwrap(), None);
        }

        let mut database = Database::open(&path).unwrap();
        assert_eq!(
            database
                .save(0, json!({ "settings": { "theme": "dark" } }))
                .unwrap(),
            1
        );
    }
}
