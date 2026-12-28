use super::Database;
use crate::providers::ResponseStyle;
use rusqlite::{Connection, OptionalExtension, TransactionBehavior, params};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{self, MapAccess, SeqAccess, Visitor},
};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fmt,
    time::{SystemTime, UNIX_EPOCH},
};

pub(crate) const MAX_MEMORY_KEY_CHARS: usize = 64;
pub(crate) const MAX_MEMORY_CHARS: usize = 500;
pub(crate) const MAX_MEMORY_ACTIONS: usize = 20;
pub(crate) const CORE_PROFILE_BUDGET_CHARS: usize = 3000;
pub(crate) const MEMORY_SEARCH_MAX_RESULTS: usize = 12;
pub(crate) const MEMORY_SEARCH_BUDGET_CHARS: usize = 3000;

const LEGACY_CONCISE_KEY: &str = "prefers-concise-answers";

fn key_tokens(key: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut previous: Option<char> = None;
    for character in key.chars() {
        if character.is_alphanumeric() {
            if character.is_uppercase()
                && previous.is_some_and(|previous| previous.is_lowercase() || previous.is_ascii_digit())
                && !current.is_empty()
            {
                tokens.push(std::mem::take(&mut current));
            }
            for lower in character.to_lowercase() {
                current.push(lower);
            }
            previous = Some(character);
        } else {
            if !current.is_empty() {
                tokens.push(std::mem::take(&mut current));
            }
            previous = None;
        }
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

fn text_words(text: &str) -> Vec<String> {
    text.split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_lowercase)
        .collect()
}

fn parse_known_style(text: &str) -> Option<ResponseStyle> {
    let trimmed = text.trim();
    let trimmed = trimmed.trim_end_matches(|character: char| matches!(character, '.' | '!' | ';'));
    ResponseStyle::parse(trimmed.trim())
}

fn is_strong_response_style_descriptor_word(word: &str) -> bool {
    matches!(
        word,
        "concise"
            | "concisely"
            | "brief"
            | "briefly"
            | "short"
            | "shorter"
            | "succinct"
            | "succinctly"
            | "terse"
            | "tersely"
            | "elaborate"
            | "elaborately"
            | "detailed"
            | "thorough"
            | "thoroughly"
            | "verbose"
            | "lengthy"
            | "comprehensive"
            | "formal"
            | "formally"
            | "professional"
            | "professionally"
            | "casual"
            | "casually"
            | "relaxed"
            | "conversational"
            | "informal"
            | "informally"
            | "default"
    )
}

fn is_style_descriptor_word(word: &str) -> bool {
    matches!(
        word,
        "concise"
            | "concisely"
            | "brief"
            | "briefly"
            | "short"
            | "shorter"
            | "succinct"
            | "succinctly"
            | "terse"
            | "tersely"
            | "minimal"
            | "minimally"
            | "minimalist"
            | "elaborate"
            | "elaborately"
            | "detailed"
            | "detail"
            | "thorough"
            | "thoroughly"
            | "verbose"
            | "lengthy"
            | "comprehensive"
            | "long"
            | "longer"
            | "deep"
            | "formal"
            | "formally"
            | "professional"
            | "professionally"
            | "measured"
            | "polished"
            | "casual"
            | "casually"
            | "relaxed"
            | "conversational"
            | "informal"
            | "informally"
            | "default"
            | "balanced"
    )
}

fn descriptor_phrase_at(words: &[String], index: usize) -> bool {
    let rest = &words[index..];
    rest.starts_with(&["to".to_owned(), "the".to_owned(), "point".to_owned()])
        || rest.starts_with(&["straight".to_owned(), "to".to_owned(), "the".to_owned(), "point".to_owned()])
        || rest.starts_with(&["in".to_owned(), "depth".to_owned()])
        || rest.starts_with(&["in".to_owned(), "detail".to_owned()])
        || rest.starts_with(&["long".to_owned(), "form".to_owned()])
        || rest.starts_with(&["short".to_owned(), "form".to_owned()])
}

fn descriptor_positions(words: &[String]) -> Vec<usize> {
    let mut positions = Vec::new();
    for (index, word) in words.iter().enumerate() {
        if is_style_descriptor_word(word) || descriptor_phrase_at(words, index) {
            positions.push(index);
        }
    }
    positions
}

fn is_response_context_word(word: &str) -> bool {
    matches!(
        word,
        "answer"
            | "answers"
            | "answering"
            | "answered"
            | "response"
            | "responses"
            | "reply"
            | "replies"
            | "replying"
            | "replied"
            | "respond"
            | "responds"
            | "responding"
            | "responded"
            | "tone"
            | "tones"
            | "explain"
            | "explains"
            | "explaining"
            | "explained"
            | "explanation"
            | "explanations"
            | "output"
            | "outputs"
            | "message"
            | "messages"
            | "chat"
            | "chats"
            | "assistant"
            | "writing"
            | "prose"
            | "language"
            | "languages"
    )
}

fn context_positions(words: &[String]) -> Vec<usize> {
    let mut positions = Vec::new();
    for (index, word) in words.iter().enumerate() {
        if is_response_context_word(word) {
            positions.push(index);
        }
    }
    for (index, window) in words.windows(2).enumerate() {
        if (window[0] == "writing" || window[0] == "communication")
            && (window[1] == "style" || window[1] == "tone")
        {
            positions.push(index);
        }
    }
    positions
}

fn has_unrelated_style_cue(words: &[String], key: &[String]) -> bool {
    const CUES: &[&str] = &[
        "clothing",
        "clothes",
        "fashion",
        "outfit",
        "outfits",
        "wardrobe",
        "art",
        "artistic",
        "artwork",
        "design",
        "decor",
        "decoration",
        "architecture",
        "architectural",
        "hair",
        "hairstyle",
        "music",
        "musical",
        "literature",
        "literary",
        "furniture",
        "interior",
        "painting",
        "painter",
        "photo",
        "photography",
        "game",
        "gaming",
        "sport",
        "sports",
        "cooking",
        "food",
        "garden",
        "gardening",
        "makeup",
        "tattoo",
    ];
    words
        .iter()
        .chain(key.iter())
        .any(|word| CUES.contains(&word.as_str()))
}

fn is_explicit_response_style_key_tokens(tokens: &[String]) -> bool {
    if tokens.is_empty() {
        return false;
    }
    let compact = tokens.concat();
    if compact == "prefersconciseanswers"
        || compact.contains("responsestyle")
        || compact.contains("answerstyle")
        || compact.contains("replystyle")
        || compact.contains("responsetone")
        || compact.contains("answertone")
        || compact.contains("replytone")
    {
        return true;
    }
    if tokens.len() >= 3
        && tokens[0] == "prefers"
        && matches!(
            tokens.last().map(String::as_str),
            Some("answers" | "responses" | "replies")
        )
    {
        let middle = tokens[1..tokens.len() - 1].join(" ");
        if ResponseStyle::parse(&middle).is_some() || is_style_descriptor_word(&middle) {
            return true;
        }
    }
    if tokens.len() >= 2 && tokens[0] == "prefers" {
        let rest = tokens[1..].join(" ");
        if ResponseStyle::parse(&rest).is_some() || is_style_descriptor_word(&rest) {
            return true;
        }
    }
    false
}

fn key_is_response_style_context_tokens(tokens: &[String]) -> bool {
    if is_explicit_response_style_key_tokens(tokens) {
        return true;
    }
    match tokens {
        [word] => matches!(
            word.as_str(),
            "style" | "tone" | "communication" | "writing" | "preference" | "preferences"
        ),
        [first, second] => {
            (matches!(
                first.as_str(),
                "writing" | "communication" | "speaking" | "response" | "answer" | "reply" | "assistant"
            ) && matches!(second.as_str(), "style" | "tone" | "preference" | "preferences"))
                || (matches!(first.as_str(), "style" | "tone" | "response" | "answer" | "reply")
                    && matches!(second.as_str(), "preference" | "preferences" | "setting" | "settings"))
                || (matches!(first.as_str(), "user" | "profile" | "personal")
                    && matches!(second.as_str(), "preference" | "preferences"))
        }
        _ => false,
    }
}

fn has_strong_descriptor(words: &[String]) -> bool {
    words
        .iter()
        .any(|word| is_strong_response_style_descriptor_word(word))
        || words.iter().enumerate().any(|(index, _)| descriptor_phrase_at(words, index))
}

fn context_and_descriptor_near(words: &[String]) -> bool {
    let contexts = context_positions(words);
    let descriptors = descriptor_positions(words);
    for context in contexts {
        for descriptor in &descriptors {
            if context.abs_diff(*descriptor) <= 6 {
                return true;
            }
        }
    }
    false
}

fn has_imperative_style_phrase(words: &[String]) -> bool {
    let descriptors = descriptor_positions(words);
    for (index, word) in words.iter().enumerate() {
        let window = match word.as_str() {
            "be" | "stay" => 2,
            "keep" => 4,
            "get" | "go" | "cut" => 4,
            _ => continue,
        };
        let end = (index + window + 1).min(words.len());
        if descriptors
            .iter()
            .any(|descriptor| *descriptor > index && *descriptor < end)
        {
            if matches!(word.as_str(), "get" | "go" | "cut") {
                if (index + 1..words.len().min(index + 5))
                    .any(|candidate| descriptor_phrase_at(words, candidate))
                {
                    return true;
                }
            } else {
                return true;
            }
        }
    }
    false
}

fn is_obvious_response_style_preference(key: &str, text: &str) -> bool {
    let key = key_tokens(key);
    if is_explicit_response_style_key_tokens(&key) {
        return true;
    }
    let words = text_words(text);
    if words.is_empty() {
        return false;
    }
    let unrelated = has_unrelated_style_cue(&words, &key);
    let key_context = key_is_response_style_context_tokens(&key);
    let generic_preference_key = matches!(key.as_slice(), [word] if word == "preference" || word == "preferences");
    if (key_context || generic_preference_key)
        && !unrelated
        && (parse_known_style(text).is_some()
            || (key_context && has_strong_descriptor(&words)))
    {
        return true;
    }
    if context_and_descriptor_near(&words) {
        return true;
    }
    if !unrelated && has_imperative_style_phrase(&words) {
        return true;
    }
    false
}

fn validate_memory_not_response_style(key: &str, text: &str) -> Result<(), String> {
    if is_obvious_response_style_preference(key, text) {
        return Err(
            "Response style is a setting, not a memory. Choose it in Settings → Response style."
                .into(),
        );
    }
    Ok(())
}

fn is_legacy_style_memory(key: &str, text: &str) -> Option<Option<ResponseStyle>> {
    let tokens = key_tokens(key);
    let compact = tokens.concat();
    if compact == "prefersconciseanswers" || key.trim().eq_ignore_ascii_case(LEGACY_CONCISE_KEY) {
        return Some(Some(ResponseStyle::Concise));
    }
    if tokens == ["response", "style"] || compact == "responsestyle" {
        return Some(parse_known_style(text));
    }
    None
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum MemoryKind {
    Core,
    Memory,
}

impl MemoryKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Core => "core",
            Self::Memory => "memory",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "core" => Some(Self::Core),
            "memory" => Some(Self::Memory),
            _ => None,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Memory {
    pub id: i64,
    pub key: String,
    pub text: String,
    pub kind: MemoryKind,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MemoryExpectation {
    pub key: String,
    pub text: String,
    pub kind: MemoryKind,
}

impl From<&Memory> for MemoryExpectation {
    fn from(memory: &Memory) -> Self {
        Self {
            key: memory.key.clone(),
            text: memory.text.clone(),
            kind: memory.kind,
        }
    }
}

const MEMORY_UPDATE_CONFLICT: &str =
    "This memory changed since you started editing. Refresh memories and review your changes before saving.";
const MEMORY_DELETE_CONFLICT: &str =
    "This memory changed since you opened delete. Refresh memories and review before deleting.";

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum MemoryAction {
    Search {
        query: String,
    },
    Save {
        key: String,
        text: String,
        kind: MemoryKind,
    },
    Update {
        id: i64,
        text: Option<String>,
        key: Option<String>,
        kind: Option<MemoryKind>,
    },
}

struct ActiveMemory {
    memory: Memory,
    updated_at: i64,
}

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| i64::try_from(duration.as_secs()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

fn memory_error(error: rusqlite::Error) -> String {
    format!("Couldn't access local memories: {error}")
}

fn schema_error(error: rusqlite::Error) -> String {
    format!("Couldn't initialize local memories: {error}")
}

fn create_tables(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch(
            "CREATE TABLE IF NOT EXISTS memories (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 key TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 1 AND 64),
                 text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
                 kind TEXT NOT NULL CHECK (kind IN ('core', 'memory')),
                 created_at INTEGER NOT NULL,
                 updated_at INTEGER NOT NULL
             );
             CREATE UNIQUE INDEX IF NOT EXISTS memories_key_nocase
                 ON memories(key COLLATE NOCASE);
             CREATE TABLE IF NOT EXISTS provider_sessions (
                 provider TEXT NOT NULL,
                 session_id TEXT NOT NULL,
                 memory_fingerprint TEXT NOT NULL,
                 PRIMARY KEY (provider, session_id)
             );",
        )
        .map_err(schema_error)
}

fn table_columns(connection: &Connection, table: &str) -> Result<HashSet<String>, String> {
    let mut statement = connection
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(schema_error)?;
    let rows = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(schema_error)?;
    let mut columns = HashSet::new();
    for name in rows {
        columns.insert(name.map_err(schema_error)?);
    }
    Ok(columns)
}

fn existing_key(text: &str, id: i64, used: &mut HashSet<String>) -> String {
    let mut base = String::new();
    let mut length = 0usize;
    for character in text.chars() {
        if character.is_alphanumeric() {
            for lower in character.to_lowercase() {
                if length >= 40 {
                    break;
                }
                base.push(lower);
                length += 1;
            }
            if length >= 40 {
                break;
            }
        } else if !base.is_empty() && !base.ends_with('-') && length < 40 {
            base.push('-');
            length += 1;
        }
    }
    let mut base = base.trim_matches('-').to_owned();
    if base.is_empty() {
        base = format!("memory-{id}");
    }
    if used.insert(base.clone()) {
        return base;
    }
    let suffix = format!("-{id}");
    let max_base = MAX_MEMORY_KEY_CHARS.saturating_sub(suffix.chars().count());
    let prefix = base.chars().take(max_base).collect::<String>();
    let mut candidate = format!("{prefix}{suffix}");
    let mut counter = 2usize;
    while !used.insert(candidate.clone()) {
        let suffix = format!("-{id}-{counter}");
        let max_base = MAX_MEMORY_KEY_CHARS.saturating_sub(suffix.chars().count());
        let prefix = base.chars().take(max_base).collect::<String>();
        candidate = format!("{prefix}{suffix}");
        counter += 1;
    }
    candidate
}

fn migrate_v5(connection: &Connection) -> Result<(), String> {
    connection
        .execute_batch("ALTER TABLE memories RENAME TO memories_legacy_v5;")
        .map_err(schema_error)?;
    create_tables(connection)?;

    let legacy = {
        let mut statement = connection
            .prepare("SELECT id, text FROM memories_legacy_v5 ORDER BY id ASC")
            .map_err(schema_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(schema_error)?;
        let mut entries = Vec::new();
        for row in rows {
            entries.push(row.map_err(schema_error)?);
        }
        entries
    };

    let now = now_unix();
    let mut used = HashSet::new();
    for (id, raw) in legacy {
        if id <= 0 {
            return Err("Couldn't migrate local memories: invalid legacy memory ID.".into());
        }
        let text = validated_text(&raw)
            .map_err(|error| format!("Couldn't migrate legacy memory {id}: {error}"))?;
        let key = existing_key(&text, id, &mut used);
        connection
            .execute(
                "INSERT INTO memories
                     (id, key, text, kind, created_at, updated_at)
                 VALUES (?1, ?2, ?3, 'memory', ?4, ?4)",
                params![id, key, text, now],
            )
            .map_err(schema_error)?;
    }
    connection
        .execute_batch("DROP TABLE memories_legacy_v5;")
        .map_err(schema_error)?;
    Ok(())
}

fn migrate_keyed(connection: &Connection, columns: &HashSet<String>) -> Result<(), String> {
    connection
        .execute_batch("ALTER TABLE memories RENAME TO memories_intermediate;")
        .map_err(schema_error)?;
    let created = if columns.contains("created_at") {
        "created_at"
    } else {
        "NULL"
    };
    let updated = if columns.contains("updated_at") {
        "updated_at"
    } else {
        "NULL"
    };
    let rows = {
        let mut statement = connection
            .prepare(&format!(
                "SELECT id, key, text, kind, {created}, {updated}
                 FROM memories_intermediate ORDER BY id ASC"
            ))
            .map_err(schema_error)?;
        let mapped = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<i64>>(4)?,
                    row.get::<_, Option<i64>>(5)?,
                ))
            })
            .map_err(schema_error)?;
        let mut entries = Vec::new();
        for row in mapped {
            entries.push(row.map_err(schema_error)?);
        }
        entries
    };
    create_tables(connection)?;

    let now = now_unix();
    let mut used = HashSet::new();
    for (id, raw_key, raw_text, raw_kind, created_at, updated_at) in rows {
        if id <= 0 {
            return Err("Couldn't migrate local memories: invalid memory ID.".into());
        }
        let text = validated_text(&raw_text)
            .map_err(|error| format!("Couldn't migrate memory {id}: {error}"))?;
        let key = match validated_key(&raw_key) {
            Ok(key) if used.insert(key.clone()) => key,
            _ => existing_key(&text, id, &mut used),
        };
        let kind = if raw_kind == "core" {
            MemoryKind::Core
        } else {
            // Legacy permanent/temporary rows become normal durable memories.
            MemoryKind::Memory
        };
        let created_at = created_at.unwrap_or(now);
        let updated_at = updated_at.unwrap_or(created_at);
        connection
            .execute(
                "INSERT INTO memories
                     (id, key, text, kind, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![id, key, text, kind.as_str(), created_at, updated_at],
            )
            .map_err(schema_error)?;
    }
    connection
        .execute_batch("DROP TABLE memories_intermediate;")
        .map_err(schema_error)?;
    Ok(())
}

pub(super) fn migrate(connection: &Connection) -> Result<(), String> {
    let exists: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'memories')",
            [],
            |row| row.get(0),
        )
        .map_err(schema_error)?;
    if !exists {
        return create_tables(connection);
    }
    let columns = table_columns(connection, "memories")?;
    if !columns.contains("key") {
        return migrate_v5(connection);
    }
    let has_legacy_kinds: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM memories WHERE kind NOT IN ('core', 'memory'))",
            [],
            |row| row.get(0),
        )
        .map_err(schema_error)?;
    if columns.contains("expires_at")
        || !columns.contains("created_at")
        || !columns.contains("updated_at")
        || has_legacy_kinds
    {
        migrate_keyed(connection, &columns)?;
    }
    create_tables(connection)
}

pub(super) fn migrate_response_style(connection: &Connection) -> Result<(), String> {
    let memories_exist: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'memories')",
            [],
            |row| row.get(0),
        )
        .map_err(schema_error)?;
    if !memories_exist {
        return Ok(());
    }
    let rows = {
        let mut statement = connection
            .prepare("SELECT id, key, text FROM memories ORDER BY id ASC")
            .map_err(schema_error)?;
        let mapped = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(schema_error)?;
        let mut entries = Vec::new();
        for row in mapped {
            entries.push(row.map_err(schema_error)?);
        }
        entries
    };
    let mut legacy_ids = Vec::new();
    let mut migrated_style = None;
    for (id, key, text) in rows {
        if let Some(style) = is_legacy_style_memory(&key, &text) {
            legacy_ids.push(id);
            if migrated_style.is_none() {
                migrated_style = style;
            }
        }
    }
    if legacy_ids.is_empty() {
        return Ok(());
    }

    let workspace_exists: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'workspace_state')",
            [],
            |row| row.get(0),
        )
        .map_err(schema_error)?;
    if workspace_exists {
        let workspace = connection
            .query_row(
                "SELECT document FROM workspace_state WHERE id = 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(schema_error)?;
        if let Some(document) = workspace {
            let mut workspace: serde_json::Value = serde_json::from_str(&document)
                .map_err(|error| format!("Couldn't migrate the saved response style: {error}"))?;
            let explicit = workspace
                .get("view")
                .and_then(|view| view.get("responseStyle"))
                .and_then(serde_json::Value::as_str)
                .and_then(ResponseStyle::parse);
            if explicit.is_none() {
                if let Some(style) = migrated_style {
                    let Some(root) = workspace.as_object_mut() else {
                        return Err(
                            "Couldn't migrate the saved response style: the workspace is not an object."
                                .into(),
                        );
                    };
                    let view = root
                        .entry("view".to_owned())
                        .or_insert_with(|| serde_json::Value::Object(Default::default()));
                    let Some(view) = view.as_object_mut() else {
                        return Err(
                            "Couldn't migrate the saved response style: the workspace view is not an object."
                                .into(),
                        );
                    };
                    view.insert(
                        "responseStyle".into(),
                        serde_json::Value::String(style.as_str().into()),
                    );
                    let document = serde_json::to_string(&workspace)
                        .map_err(|error| format!("Couldn't migrate the saved response style: {error}"))?;
                    connection
                        .execute(
                            "UPDATE workspace_state SET document = ?1 WHERE id = 1",
                            params![document],
                        )
                        .map_err(schema_error)?;
                }
            }
        }
    }
    for id in legacy_ids {
        connection
            .execute("DELETE FROM memories WHERE id = ?1", [id])
            .map_err(schema_error)?;
    }
    Ok(())
}

fn auto_key_base(text: &str) -> String {
    let mut base = String::new();
    let mut length = 0usize;
    for character in text.chars() {
        if character.is_alphanumeric() {
            for lower in character.to_lowercase() {
                if length >= 40 {
                    break;
                }
                base.push(lower);
                length += 1;
            }
            if length >= 40 {
                break;
            }
        } else if !base.is_empty() && !base.ends_with('-') && length < 40 {
            base.push('-');
            length += 1;
        }
    }
    base.trim_matches('-').to_owned()
}

fn strip_prefix_ascii_case_insensitive<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let head = text.get(..prefix.len())?;
    head.eq_ignore_ascii_case(prefix).then(|| &text[prefix.len()..])
}

fn legacy_name_value(key: &str, text: &str) -> Option<String> {
    let key = key.trim().to_ascii_lowercase();
    if !(key.starts_with("name-is-") || key.starts_with("my-name-is-")) {
        return None;
    }
    let trimmed = text.trim();
    let rest = strip_prefix_ascii_case_insensitive(trimmed, "my name is ")
        .or_else(|| strip_prefix_ascii_case_insensitive(trimmed, "name is "))?;
    let value = rest
        .trim()
        .trim_end_matches(|character: char| matches!(character, '.' | '!' | ';'))
        .trim();
    if value.is_empty() || value.chars().count() > MAX_MEMORY_CHARS {
        return None;
    }
    if value
        .chars()
        .any(|character| character.is_control() || matches!(character, ',' | ';'))
    {
        return None;
    }
    if value.to_lowercase().contains(" and ") {
        return None;
    }
    let base = auto_key_base(trimmed);
    let alternate = if let Some(rest) = base.strip_prefix("my-") {
        rest.to_owned()
    } else if base.starts_with("name-is-") {
        format!("my-{base}")
    } else {
        String::new()
    };
    let matches_base = |candidate: &str| {
        key == candidate
            || key
                .strip_prefix(candidate)
                .is_some_and(|suffix| suffix.starts_with('-'))
    };
    if !matches_base(&base) && (alternate.is_empty() || !matches_base(&alternate)) {
        return None;
    }
    Some(value.to_owned())
}

pub(super) fn migrate_legacy_names(connection: &Connection) -> Result<(), String> {
    let memories_exist: bool = connection
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'memories')",
            [],
            |row| row.get(0),
        )
        .map_err(schema_error)?;
    if !memories_exist {
        return Ok(());
    }
    let rows = {
        let mut statement = connection
            .prepare("SELECT id, key, text FROM memories ORDER BY id ASC")
            .map_err(schema_error)?;
        let mapped = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                ))
            })
            .map_err(schema_error)?;
        let mut entries = Vec::new();
        for row in mapped {
            entries.push(row.map_err(schema_error)?);
        }
        entries
    };
    if rows
        .iter()
        .any(|(_, key, _)| key.eq_ignore_ascii_case("name"))
    {
        return Ok(());
    }
    let candidates = rows
        .into_iter()
        .filter_map(|(id, key, text)| {
            legacy_name_value(&key, &text).map(|value| (id, value))
        })
        .collect::<Vec<_>>();
    let Some((id, value)) = candidates.first() else {
        return Ok(());
    };
    let normalized = value.trim().to_lowercase();
    if candidates
        .iter()
        .any(|(_, other)| other.trim().to_lowercase() != normalized)
    {
        return Ok(());
    }
    connection
        .execute(
            "UPDATE memories SET key = 'name', text = ?1, kind = 'core' WHERE id = ?2",
            params![value, id],
        )
        .map_err(schema_error)?;
    Ok(())
}

fn validated_text(text: &str) -> Result<String, String> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let trimmed = normalized.trim();
    if trimmed.is_empty() {
        return Err("Enter a memory before saving.".into());
    }
    if trimmed.chars().count() > MAX_MEMORY_CHARS {
        return Err(format!(
            "A memory can be at most {MAX_MEMORY_CHARS} characters."
        ));
    }
    if trimmed.chars().any(|character| {
        character == '\0' || (character.is_control() && !matches!(character, '\n' | '\t'))
    }) {
        return Err("A memory cannot contain control characters.".into());
    }
    Ok(trimmed.to_owned())
}

fn validated_key(key: &str) -> Result<String, String> {
    let mut normalized = String::new();
    let mut pending_space = false;
    for character in key.chars() {
        if character == '\0' || (character.is_control() && !character.is_whitespace()) {
            return Err("A memory key cannot contain control characters.".into());
        }
        if character.is_whitespace() {
            pending_space = !normalized.is_empty();
        } else {
            if pending_space {
                normalized.push(' ');
                pending_space = false;
            }
            for lower in character.to_lowercase() {
                normalized.push(lower);
            }
        }
    }
    if normalized.is_empty() {
        return Err("Enter a memory key before saving.".into());
    }
    if normalized.chars().count() > MAX_MEMORY_KEY_CHARS {
        return Err(format!(
            "A memory key can be at most {MAX_MEMORY_KEY_CHARS} characters."
        ));
    }
    Ok(normalized)
}

fn insert_memory(
    connection: &Connection,
    key: String,
    text: String,
    kind: MemoryKind,
    now: i64,
) -> Result<Memory, String> {
    connection
        .execute(
            "INSERT INTO memories (key, text, kind, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?4)",
            params![key, text, kind.as_str(), now],
        )
        .map_err(|error| {
            if error.to_string().contains("UNIQUE") {
                "A memory with this key already exists.".into()
            } else {
                memory_error(error)
            }
        })?;
    Ok(Memory {
        id: connection.last_insert_rowid(),
        key,
        text,
        kind,
    })
}

fn read_active(connection: &Connection) -> Result<Vec<ActiveMemory>, String> {
    let mut statement = connection
        .prepare(
            "SELECT id, key, text, kind, updated_at
             FROM memories
             ORDER BY id ASC",
        )
        .map_err(memory_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, i64>(4)?,
            ))
        })
        .map_err(memory_error)?;
    let mut memories = Vec::new();
    for row in rows {
        let (id, key, text, raw_kind, updated_at) = row.map_err(memory_error)?;
        if id <= 0
            || validated_key(&key).ok().as_deref() != Some(key.as_str())
            || validated_text(&text).ok().as_deref() != Some(text.as_str())
        {
            return Err("A saved memory is invalid.".into());
        }
        let Some(kind) = MemoryKind::parse(&raw_kind) else {
            return Err("A saved memory is invalid.".into());
        };
        memories.push(ActiveMemory {
            memory: Memory {
                id,
                key,
                text,
                kind,
            },
            updated_at,
        });
    }
    Ok(memories)
}

fn read_memories(connection: &Connection) -> Result<Vec<Memory>, String> {
    Ok(read_active(connection)?
        .into_iter()
        .map(|entry| entry.memory)
        .collect())
}

fn escape_json(json: String) -> String {
    json.replace('<', "\\u003c").replace('>', "\\u003e")
}

pub(crate) fn encode_memories(memories: &[Memory]) -> String {
    escape_json(serde_json::to_string(memories).expect("memory data always serializes"))
}

fn encoded_memory_len(memory: &Memory) -> usize {
    escape_json(serde_json::to_string(memory).expect("memory data always serializes"))
        .chars()
        .count()
}

fn core_profile_over_budget(connection: &Connection) -> Result<bool, String> {
    let core = read_memories(connection)?
        .into_iter()
        .filter(|memory| memory.kind == MemoryKind::Core)
        .collect::<Vec<_>>();
    Ok(encode_memories(&core).chars().count() > CORE_PROFILE_BUDGET_CHARS)
}

const CORE_PROFILE_BUDGET_ERROR: &str = "The core profile is limited to 3000 compact JSON characters. Shorten or remove another core memory.";

fn ensure_core_budget(connection: &Connection) -> Result<(), String> {
    if core_profile_over_budget(connection)? {
        Err(CORE_PROFILE_BUDGET_ERROR.into())
    } else {
        Ok(())
    }
}

const STOP_WORDS: &[&str] = &[
    "a", "about", "an", "and", "are", "as", "at", "be", "but", "by", "can", "could", "did", "do",
    "does", "for", "from", "had", "has", "have", "he", "her", "him", "his", "how", "i", "if",
    "in", "into", "is", "it", "its", "me", "my", "of", "on", "or", "our", "please", "remember",
    "forget", "she", "should", "so", "tell", "that", "the", "their", "them", "they", "this", "to",
    "was", "we", "were", "what", "when", "where", "which", "who", "why", "will", "with", "would",
    "you", "your",
];

fn tokenize(text: &str) -> HashSet<String> {
    text.split(|character: char| !character.is_alphanumeric())
        .filter(|token| !token.is_empty())
        .map(str::to_lowercase)
        .collect()
}

fn query_terms(query: &str) -> HashSet<String> {
    tokenize(query)
        .into_iter()
        .filter(|term| !STOP_WORDS.contains(&term.as_str()))
        .collect()
}

fn lexical_score(memory: &Memory, terms: &HashSet<String>) -> usize {
    if terms.is_empty() {
        return 0;
    }
    let key = memory.key.to_lowercase();
    let text = memory.text.to_lowercase();
    let key_tokens = tokenize(&key);
    let text_tokens = tokenize(&text);
    let mut score = 0usize;
    for term in terms {
        let long_enough = term.chars().count() >= 3;
        if key_tokens.contains(term) {
            score += 6;
        } else if long_enough && key.contains(term.as_str()) {
            score += 2;
        }
        if text_tokens.contains(term) {
            score += 3;
        } else if long_enough && text.contains(term.as_str()) {
            score += 1;
        }
    }
    score
}

fn select_search_results(memories: &[ActiveMemory], query: &str) -> Vec<Memory> {
    let terms = query_terms(query);
    let mut candidates = memories
        .iter()
        .map(|entry| {
            let score = lexical_score(&entry.memory, &terms);
            (entry, score)
        })
        .collect::<Vec<_>>();
    if terms.is_empty() {
        candidates.sort_by(|left, right| {
            let left_core = left.0.memory.kind == MemoryKind::Core;
            let right_core = right.0.memory.kind == MemoryKind::Core;
            right_core
                .cmp(&left_core)
                .then_with(|| right.0.updated_at.cmp(&left.0.updated_at))
                .then_with(|| right.0.memory.id.cmp(&left.0.memory.id))
        });
    } else {
        candidates.retain(|(_, score)| *score > 0);
        candidates.sort_by(|left, right| {
            let left_core = left.0.memory.kind == MemoryKind::Core;
            let right_core = right.0.memory.kind == MemoryKind::Core;
            right
                .1
                .cmp(&left.1)
                .then_with(|| right_core.cmp(&left_core))
                .then_with(|| right.0.updated_at.cmp(&left.0.updated_at))
                .then_with(|| right.0.memory.id.cmp(&left.0.memory.id))
        });
    }

    let mut selected = Vec::new();
    let mut used = 2usize;
    for (entry, _) in candidates {
        if selected.len() >= MEMORY_SEARCH_MAX_RESULTS {
            break;
        }
        let entry_len = encoded_memory_len(&entry.memory);
        let extra = entry_len + usize::from(!selected.is_empty());
        if used.saturating_add(extra) <= MEMORY_SEARCH_BUDGET_CHARS {
            used += extra;
            selected.push(entry.memory.clone());
        }
    }
    selected
}

pub(crate) fn fingerprint(memories: &[Memory]) -> String {
    let mut ordered = memories.iter().collect::<Vec<_>>();
    ordered.sort_by_key(|memory| memory.id);
    let canonical = serde_json::to_vec(&ordered).expect("memory data always serializes");
    format!("{:x}", Sha256::digest(canonical))
}

enum StrictJson {
    Null,
    Bool,
    Number(serde_json::Number),
    String(String),
    Array(Vec<StrictJson>),
    Object(Vec<(String, StrictJson)>),
}

impl<'de> Deserialize<'de> for StrictJson {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        struct StrictVisitor;

        impl<'de> Visitor<'de> for StrictVisitor {
            type Value = StrictJson;

            fn expecting(&self, formatter: &mut fmt::Formatter) -> fmt::Result {
                formatter.write_str("valid JSON")
            }

            fn visit_unit<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(StrictJson::Null)
            }

            fn visit_none<E: de::Error>(self) -> Result<Self::Value, E> {
                Ok(StrictJson::Null)
            }

            fn visit_some<D: Deserializer<'de>>(
                self,
                deserializer: D,
            ) -> Result<Self::Value, D::Error> {
                StrictJson::deserialize(deserializer)
            }

            fn visit_bool<E: de::Error>(self, _value: bool) -> Result<Self::Value, E> {
                Ok(StrictJson::Bool)
            }

            fn visit_i64<E: de::Error>(self, value: i64) -> Result<Self::Value, E> {
                Ok(StrictJson::Number(serde_json::Number::from(value)))
            }

            fn visit_u64<E: de::Error>(self, value: u64) -> Result<Self::Value, E> {
                Ok(StrictJson::Number(serde_json::Number::from(value)))
            }

            fn visit_f64<E: de::Error>(self, value: f64) -> Result<Self::Value, E> {
                serde_json::Number::from_f64(value)
                    .map(StrictJson::Number)
                    .ok_or_else(|| E::custom("invalid JSON number"))
            }

            fn visit_str<E: de::Error>(self, value: &str) -> Result<Self::Value, E> {
                Ok(StrictJson::String(value.to_owned()))
            }

            fn visit_string<E: de::Error>(self, value: String) -> Result<Self::Value, E> {
                Ok(StrictJson::String(value))
            }

            fn visit_seq<A: SeqAccess<'de>>(
                self,
                mut sequence: A,
            ) -> Result<Self::Value, A::Error> {
                let mut values = Vec::new();
                while let Some(value) = sequence.next_element()? {
                    values.push(value);
                }
                Ok(StrictJson::Array(values))
            }

            fn visit_map<A: MapAccess<'de>>(
                self,
                mut map: A,
            ) -> Result<Self::Value, A::Error> {
                let mut fields: Vec<(String, StrictJson)> = Vec::new();
                while let Some(key) = map.next_key::<String>()? {
                    if fields.iter().any(|(existing, _)| existing == &key) {
                        return Err(de::Error::custom("duplicate JSON key"));
                    }
                    let value = map.next_value()?;
                    fields.push((key, value));
                }
                Ok(StrictJson::Object(fields))
            }
        }

        deserializer.deserialize_any(StrictVisitor)
    }
}

fn json_field<'a>(fields: &'a [(String, StrictJson)], name: &str) -> Option<&'a StrictJson> {
    fields
        .iter()
        .find(|(key, _)| key == name)
        .map(|(_, value)| value)
}

fn contains_token_marker(text: &str, marker: &str) -> bool {
    let bytes = text.as_bytes();
    let mut search = 0;
    while let Some(relative) = text[search..].find(marker) {
        let start = search + relative;
        search = start + marker.len();
        let before_ok = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
        if !before_ok {
            continue;
        }
        let token_chars = text[search..]
            .chars()
            .take_while(|character| {
                character.is_ascii_alphanumeric() || matches!(character, '_' | '-' | '.')
            })
            .count();
        if token_chars >= 4 {
            return true;
        }
    }
    false
}

fn keyword_has_value(lower: &str, keyword: &str) -> bool {
    let bytes = lower.as_bytes();
    let mut search = 0;
    while let Some(relative) = lower[search..].find(keyword) {
        let start = search + relative;
        let end = start + keyword.len();
        search = end;
        let before_ok = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
        let after_ok = end == bytes.len() || !bytes[end].is_ascii_alphanumeric();
        if !before_ok || !after_ok {
            continue;
        }
        let mut rest = lower[end..].trim_start();
        if let Some(stripped) = rest.strip_prefix('"').or_else(|| rest.strip_prefix('\'')) {
            rest = stripped.trim_start();
        }
        let value = if let Some(stripped) = rest
            .strip_prefix(':')
            .or_else(|| rest.strip_prefix('='))
        {
            Some(stripped)
        } else if let Some(stripped) = rest.strip_prefix("is") {
            if stripped.is_empty() || !stripped.as_bytes()[0].is_ascii_alphanumeric() {
                let stripped = stripped.trim_start();
                Some(
                    stripped
                        .strip_prefix(':')
                        .or_else(|| stripped.strip_prefix('='))
                        .unwrap_or(stripped),
                )
            } else {
                None
            }
        } else {
            None
        };
        if let Some(value) = value {
            let value = value
                .trim_start()
                .trim_start_matches(|character| character == '"' || character == '\'');
            if value
                .chars()
                .next()
                .is_some_and(|first| !matches!(first, ',' | '}' | ']' | ')' | ';'))
            {
                return true;
            }
        }
    }
    false
}

const SECRET_KEYWORDS: &[&str] = &[
    "password",
    "passwd",
    "passphrase",
    "pwd",
    "secret",
    "token",
    "api_key",
    "api-key",
    "apikey",
    "api key",
    "access_key",
    "access-key",
    "access key",
    "private_key",
    "private-key",
    "private key",
    "client_secret",
    "client-secret",
    "client secret",
    "credential",
    "credentials",
    "authorization",
    "session cookie",
];

fn contains_secret(text: &str) -> bool {
    let lower = text.to_lowercase();
    if lower.contains("-----begin ") && lower.contains("private key-----") {
        return true;
    }
    for marker in [
        "sk-",
        "sk_live_",
        "rk_live_",
        "pk_live_",
        "ghp_",
        "gho_",
        "ghu_",
        "ghs_",
        "ghr_",
        "github_pat_",
        "glpat-",
        "xoxb-",
        "xoxp-",
        "xoxa-",
        "xoxr-",
        "xoxs-",
        "ya29.",
        "npm_",
    ] {
        if contains_token_marker(&lower, marker) {
            return true;
        }
    }
    for marker in ["AKIA", "AIza"] {
        if contains_token_marker(text, marker) {
            return true;
        }
    }
    if let Some(bearer) = lower.find("bearer ") {
        let token = lower[bearer + "bearer ".len()..].trim_start();
        if token
            .chars()
            .take_while(|character| !character.is_whitespace())
            .count()
            >= 4
        {
            return true;
        }
    }
    for token in text.split(|character: char| {
        character.is_whitespace() || matches!(character, '"' | '\'' | ',' | ';' | '(' | ')')
    }) {
        let token = token.trim_matches(|character: char| {
            !character.is_ascii_alphanumeric() && !matches!(character, '.' | '_' | '-')
        });
        if token.starts_with("eyJ") && token.len() >= 20 && token.matches('.').count() >= 2 {
            return true;
        }
    }
    SECRET_KEYWORDS
        .iter()
        .any(|keyword| keyword_has_value(&lower, keyword))
}

fn parse_kind(value: &StrictJson) -> Option<MemoryKind> {
    match value {
        StrictJson::String(kind) => MemoryKind::parse(kind),
        _ => None,
    }
}

fn parse_action_key(value: &StrictJson) -> Option<String> {
    match value {
        StrictJson::String(key) => validated_key(key).ok(),
        _ => None,
    }
}

fn parse_action_text(value: &StrictJson) -> Option<String> {
    match value {
        StrictJson::String(text) => validated_text(text).ok(),
        _ => None,
    }
}

pub(crate) fn parse_memory_actions(json: &str) -> Option<Vec<MemoryAction>> {
    let root: StrictJson = serde_json::from_str(json).ok()?;
    let StrictJson::Array(items) = root else {
        return None;
    };
    if items.len() > MAX_MEMORY_ACTIONS {
        return None;
    }
    let mut actions = Vec::with_capacity(items.len());
    let item_count = items.len();
    for item in items {
        let StrictJson::Object(fields) = item else {
            return None;
        };
        let tool = match json_field(&fields, "tool")? {
            StrictJson::String(tool) => tool.as_str(),
            _ => return None,
        };
        match tool {
            "memory_search" => {
                if item_count != 1
                    || fields.len() != 2
                    || fields
                        .iter()
                        .any(|(name, _)| !matches!(name.as_str(), "tool" | "query"))
                {
                    return None;
                }
                let query = parse_action_text(json_field(&fields, "query")?)?;
                actions.push(MemoryAction::Search { query });
            }
            "memory_save" => {
                if fields.len() != 4
                    || fields.iter().any(|(name, _)| {
                        !matches!(name.as_str(), "tool" | "key" | "text" | "kind")
                    })
                {
                    return None;
                }
                let key = parse_action_key(json_field(&fields, "key")?)?;
                let text = parse_action_text(json_field(&fields, "text")?)?;
                let kind = parse_kind(json_field(&fields, "kind")?)?;
                if contains_secret(&key) || contains_secret(&text) {
                    return None;
                }
                if is_obvious_response_style_preference(&key, &text) {
                    continue;
                }
                actions.push(MemoryAction::Save { key, text, kind });
            }
            "memory_update" => {
                if !(3..=5).contains(&fields.len())
                    || fields.iter().any(|(name, _)| {
                        !matches!(name.as_str(), "tool" | "id" | "text" | "key" | "kind")
                    })
                {
                    return None;
                }
                let id = match json_field(&fields, "id")? {
                    StrictJson::Number(number) => number.as_i64()?,
                    _ => return None,
                };
                if id <= 0 {
                    return None;
                }
                let text = match json_field(&fields, "text")? {
                    StrictJson::Null => None,
                    value => {
                        let text = parse_action_text(value)?;
                        if contains_secret(&text) {
                            return None;
                        }
                        Some(text)
                    }
                };
                let key = match json_field(&fields, "key") {
                    None => None,
                    Some(value) => {
                        let key = parse_action_key(value)?;
                        if contains_secret(&key) {
                            return None;
                        }
                        Some(key)
                    }
                };
                let kind = match json_field(&fields, "kind") {
                    None => None,
                    Some(value) => Some(parse_kind(value)?),
                };
                let style_blocked = match (&text, &key) {
                    (None, _) => false,
                    (Some(text), Some(key)) => is_obvious_response_style_preference(key, text),
                    (Some(text), None) => is_obvious_response_style_preference("", text),
                };
                if style_blocked {
                    continue;
                }
                actions.push(MemoryAction::Update {
                    id,
                    text,
                    key,
                    kind,
                });
            }
            _ => return None,
        }
    }
    Some(actions)
}

impl Database {
    pub(crate) fn list_memories(&self) -> Result<Vec<Memory>, String> {
        read_memories(&self.connection)
    }

    pub(crate) fn memories_for_turn(&self) -> Result<(Vec<Memory>, Vec<Memory>), String> {
        let all = read_memories(&self.connection)?;
        let core = all
            .iter()
            .filter(|memory| memory.kind == MemoryKind::Core)
            .cloned()
            .collect();
        Ok((all, core))
    }

    pub(crate) fn search_memories(&self, query: &str) -> Result<Vec<Memory>, String> {
        let active = read_active(&self.connection)?;
        Ok(select_search_results(&active, query))
    }

    pub(crate) fn add_memory(
        &mut self,
        key: &str,
        text: &str,
        kind: MemoryKind,
    ) -> Result<Vec<Memory>, String> {
        self.add_memory_at(key, text, kind, now_unix())
    }

    fn add_memory_at(
        &mut self,
        key: &str,
        text: &str,
        kind: MemoryKind,
        now: i64,
    ) -> Result<Vec<Memory>, String> {
        let key = validated_key(key)?;
        let text = validated_text(text)?;
        validate_memory_not_response_style(&key, &text)?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(memory_error)?;
        let duplicate = transaction
            .query_row(
                "SELECT id FROM memories WHERE key = ?1 COLLATE NOCASE",
                [&key],
                |row| row.get::<_, i64>(0),
            )
            .optional()
            .map_err(memory_error)?;
        if duplicate.is_some() {
            return Err("A memory with this key already exists.".into());
        }
        insert_memory(&transaction, key, text, kind, now)?;
        if kind == MemoryKind::Core {
            ensure_core_budget(&transaction)?;
        }
        let memories = read_memories(&transaction)?;
        transaction.commit().map_err(memory_error)?;
        Ok(memories)
    }

    pub(crate) fn update_memory(
        &mut self,
        id: i64,
        expected: &MemoryExpectation,
        key: Option<&str>,
        text: Option<&str>,
        kind: Option<MemoryKind>,
    ) -> Result<Vec<Memory>, String> {
        self.update_memory_at(id, expected, key, text, kind, now_unix())
    }

    fn update_memory_at(
        &mut self,
        id: i64,
        expected: &MemoryExpectation,
        key: Option<&str>,
        text: Option<&str>,
        kind: Option<MemoryKind>,
        now: i64,
    ) -> Result<Vec<Memory>, String> {
        if id <= 0 {
            return Err("Invalid memory ID.".into());
        }
        if key.is_none() && text.is_none() && kind.is_none() {
            return Err("Choose a memory field to update.".into());
        }
        let key = key.map(validated_key).transpose()?;
        let text = text.map(validated_text).transpose()?;
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(memory_error)?;
        let current = transaction
            .query_row(
                "SELECT key, text, kind FROM memories WHERE id = ?1",
                [id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                },
            )
            .optional()
            .map_err(memory_error)?;
        let Some((current_key, current_text, raw_kind)) = current else {
            return Err("That memory no longer exists.".into());
        };
        let Some(current_kind) = MemoryKind::parse(&raw_kind) else {
            return Err("A saved memory is invalid.".into());
        };
        if current_key != expected.key
            || current_text != expected.text
            || current_kind != expected.kind
        {
            return Err(MEMORY_UPDATE_CONFLICT.into());
        }
        let new_key = key.unwrap_or_else(|| current_key.clone());
        let new_text = text.unwrap_or_else(|| current_text.clone());
        let new_kind = kind.unwrap_or(current_kind);
        let changed =
            new_key != current_key || new_text != current_text || new_kind != current_kind;
        if changed {
            validate_memory_not_response_style(&new_key, &new_text)?;
            let duplicate = transaction
                .query_row(
                    "SELECT id FROM memories WHERE key = ?1 COLLATE NOCASE AND id <> ?2",
                    params![new_key, id],
                    |row| row.get::<_, i64>(0),
                )
                .optional()
                .map_err(memory_error)?;
            if duplicate.is_some() {
                return Err("A memory with this key already exists.".into());
            }
            let changed_rows = transaction
                .execute(
                    "UPDATE memories
                     SET key = ?1, text = ?2, kind = ?3, updated_at = ?4
                     WHERE id = ?5 AND key = ?6 AND text = ?7 AND kind = ?8",
                    params![
                        new_key,
                        new_text,
                        new_kind.as_str(),
                        now,
                        id,
                        current_key,
                        current_text,
                        current_kind.as_str()
                    ],
                )
                .map_err(|error| {
                    if error.to_string().contains("UNIQUE") {
                        "A memory with this key already exists.".into()
                    } else {
                        memory_error(error)
                    }
                })?;
            if changed_rows != 1 {
                return Err(MEMORY_UPDATE_CONFLICT.into());
            }
            if new_kind == MemoryKind::Core {
                ensure_core_budget(&transaction)?;
            }
        }
        let memories = read_memories(&transaction)?;
        transaction.commit().map_err(memory_error)?;
        Ok(memories)
    }

    pub(crate) fn delete_memory(
        &mut self,
        id: i64,
        expected: &MemoryExpectation,
    ) -> Result<Vec<Memory>, String> {
        if id <= 0 {
            return Err("Invalid memory ID.".into());
        }
        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(memory_error)?;
        let current = transaction
            .query_row(
                "SELECT key, text, kind FROM memories WHERE id = ?1",
                [id],
                |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                },
            )
            .optional()
            .map_err(memory_error)?;
        let Some((current_key, current_text, raw_kind)) = current else {
            return Err("That memory no longer exists.".into());
        };
        let Some(current_kind) = MemoryKind::parse(&raw_kind) else {
            return Err("A saved memory is invalid.".into());
        };
        if current_key != expected.key
            || current_text != expected.text
            || current_kind != expected.kind
        {
            return Err(MEMORY_DELETE_CONFLICT.into());
        }
        let changed = transaction
            .execute(
                "DELETE FROM memories WHERE id = ?1 AND key = ?2 AND text = ?3 AND kind = ?4",
                params![id, expected.key, expected.text, expected.kind.as_str()],
            )
            .map_err(memory_error)?;
        if changed != 1 {
            return Err(MEMORY_DELETE_CONFLICT.into());
        }
        let memories = read_memories(&transaction)?;
        transaction.commit().map_err(memory_error)?;
        Ok(memories)
    }

    pub(crate) fn apply_memory_actions(
        &mut self,
        expected: &[Memory],
        actions: &[MemoryAction],
    ) -> Result<bool, String> {
        self.apply_memory_actions_at(expected, actions, now_unix())
    }

    fn apply_memory_actions_at(
        &mut self,
        expected: &[Memory],
        actions: &[MemoryAction],
        now: i64,
    ) -> Result<bool, String> {
        if actions.is_empty() || actions.len() > MAX_MEMORY_ACTIONS {
            return Ok(false);
        }
        enum NormalizedAction {
            Save {
                key: String,
                text: String,
                kind: MemoryKind,
            },
            Update {
                id: i64,
                text: Option<String>,
                key: Option<String>,
                kind: Option<MemoryKind>,
            },
        }
        let mut normalized = Vec::with_capacity(actions.len());
        for action in actions {
            match action {
                MemoryAction::Search { .. } => return Ok(false),
                MemoryAction::Save { key, text, kind } => {
                    let Ok(key) = validated_key(key) else {
                        return Ok(false);
                    };
                    let Ok(text) = validated_text(text) else {
                        return Ok(false);
                    };
                    if contains_secret(&key) || contains_secret(&text) {
                        return Ok(false);
                    }
                    if is_obvious_response_style_preference(&key, &text) {
                        continue;
                    }
                    normalized.push(NormalizedAction::Save {
                        key,
                        text,
                        kind: *kind,
                    });
                }
                MemoryAction::Update {
                    id,
                    text,
                    key,
                    kind,
                } => {
                    if *id <= 0 {
                        return Ok(false);
                    }
                    let text = match text {
                        None => None,
                        Some(text) => {
                            let Ok(text) = validated_text(text) else {
                                return Ok(false);
                            };
                            if contains_secret(&text) {
                                return Ok(false);
                            }
                            Some(text)
                        }
                    };
                    let key = match key {
                        None => None,
                        Some(key) => {
                            let Ok(key) = validated_key(key) else {
                                return Ok(false);
                            };
                            if contains_secret(&key) {
                                return Ok(false);
                            }
                            Some(key)
                        }
                    };
                    let style_blocked = match (&text, &key) {
                        (None, _) => false,
                        (Some(text), Some(key)) => is_obvious_response_style_preference(key, text),
                        (Some(text), None) => is_obvious_response_style_preference("", text),
                    };
                    if style_blocked {
                        continue;
                    }
                    normalized.push(NormalizedAction::Update {
                        id: *id,
                        text,
                        key,
                        kind: *kind,
                    });
                }
            }
        }

        let transaction = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(memory_error)?;
        let current = read_memories(&transaction)?;
        if current != expected {
            return Ok(false);
        }
        let mut state = current;
        let mut changed = false;
        for action in normalized {
            match action {
                NormalizedAction::Save { key, text, kind } => {
                    if is_obvious_response_style_preference(&key, &text) {
                        continue;
                    }
                    if let Some(index) = state.iter().position(|memory| memory.key == key) {
                        if state[index].text == text && state[index].kind == kind {
                            continue;
                        }
                        let id = state[index].id;
                        transaction
                            .execute(
                                "UPDATE memories
                                 SET text = ?1, kind = ?2, updated_at = ?3
                                 WHERE id = ?4",
                                params![text, kind.as_str(), now, id],
                            )
                            .map_err(memory_error)?;
                        state[index] = Memory {
                            id,
                            key,
                            text,
                            kind,
                        };
                        changed = true;
                    } else {
                        let memory = insert_memory(&transaction, key, text, kind, now)?;
                        state.push(memory);
                        changed = true;
                    }
                }
                NormalizedAction::Update {
                    id,
                    text,
                    key,
                    kind,
                } => {
                    let Some(index) = state.iter().position(|memory| memory.id == id) else {
                        return Ok(false);
                    };
                    match text {
                        None => {
                            transaction
                                .execute("DELETE FROM memories WHERE id = ?1", [id])
                                .map_err(memory_error)?;
                            state.remove(index);
                            changed = true;
                        }
                        Some(text) => {
                            let new_key = key.unwrap_or_else(|| state[index].key.clone());
                            let new_kind = kind.unwrap_or(state[index].kind);
                            if is_obvious_response_style_preference(&new_key, &text) {
                                continue;
                            }
                            if state
                                .iter()
                                .enumerate()
                                .any(|(other, memory)| other != index && memory.key == new_key)
                            {
                                return Ok(false);
                            }
                            if state[index].key == new_key
                                && state[index].text == text
                                && state[index].kind == new_kind
                            {
                                continue;
                            }
                            transaction
                                .execute(
                                    "UPDATE memories
                                     SET key = ?1, text = ?2, kind = ?3, updated_at = ?4
                                     WHERE id = ?5",
                                    params![new_key, text, new_kind.as_str(), now, id],
                                )
                                .map_err(|error| {
                                    if error.to_string().contains("UNIQUE") {
                                        "A memory with this key already exists.".into()
                                    } else {
                                        memory_error(error)
                                    }
                                })?;
                            state[index] = Memory {
                                id,
                                key: new_key,
                                text,
                                kind: new_kind,
                            };
                            changed = true;
                        }
                    }
                }
            }
        }
        if core_profile_over_budget(&transaction)? {
            return Ok(false);
        }
        transaction.commit().map_err(memory_error)?;
        Ok(changed)
    }

    pub(crate) fn can_resume_session(
        &self,
        provider: &str,
        session_id: &str,
        memory_fingerprint: &str,
        has_memories: bool,
    ) -> Result<bool, String> {
        let stored = self
            .connection
            .query_row(
                "SELECT memory_fingerprint FROM provider_sessions
                 WHERE provider = ?1 AND session_id = ?2",
                params![provider, session_id],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|error| format!("Couldn't check the provider session: {error}"))?;
        Ok(match stored {
            Some(stored) => stored == memory_fingerprint,
            // Sessions created before session tracking can only continue while
            // no memories could have been injected into the provider context.
            None => !has_memories,
        })
    }

    pub(crate) fn record_session(
        &mut self,
        provider: &str,
        session_id: &str,
        memory_fingerprint: &str,
    ) -> Result<(), String> {
        self.connection
            .execute(
                "INSERT INTO provider_sessions (provider, session_id, memory_fingerprint)
                 VALUES (?1, ?2, ?3)
                 ON CONFLICT(provider, session_id) DO UPDATE
                 SET memory_fingerprint = excluded.memory_fingerprint",
                params![provider, session_id, memory_fingerprint],
            )
            .map_err(|error| format!("Couldn't record the provider session: {error}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::tests::TestDir;

    fn memory(id: i64, key: &str, text: &str, kind: MemoryKind) -> Memory {
        Memory {
            id,
            key: key.into(),
            text: text.into(),
            kind,
        }
    }

    fn expectation_for(database: &Database, id: i64) -> MemoryExpectation {
        database
            .list_memories()
            .unwrap()
            .into_iter()
            .find(|memory| memory.id == id)
            .map(|memory| MemoryExpectation::from(&memory))
            .unwrap_or(MemoryExpectation {
                key: String::new(),
                text: String::new(),
                kind: MemoryKind::Memory,
            })
    }

    fn update_existing(
        database: &mut Database,
        id: i64,
        key: Option<&str>,
        text: Option<&str>,
        kind: Option<MemoryKind>,
    ) -> Result<Vec<Memory>, String> {
        let expected = expectation_for(database, id);
        database.update_memory(id, &expected, key, text, kind)
    }

    fn delete_existing(database: &mut Database, id: i64) -> Result<Vec<Memory>, String> {
        let expected = expectation_for(database, id);
        database.delete_memory(id, &expected)
    }

    fn set_updated_at(database: &Database, id: i64, updated_at: i64) {
        database
            .connection
            .execute(
                "UPDATE memories SET updated_at = ?1 WHERE id = ?2",
                params![updated_at, id],
            )
            .unwrap();
    }

    #[test]
    fn wire_contract_and_manual_crud_normalize_unique_keys() {
        let dir = TestDir::new();
        let path = dir.database();
        let mut database = Database::open(&path).unwrap();
        assert!(database.list_memories().unwrap().is_empty());

        let added = database
            .add_memory("  Favorite   Color ", "  Blue  ", MemoryKind::Memory)
            .unwrap();
        assert_eq!(added.len(), 1);
        assert_eq!(added[0].key, "favorite color");
        assert_eq!(added[0].text, "Blue");
        assert_eq!(added[0].kind, MemoryKind::Memory);
        let permanent_id = added[0].id;
        assert!(permanent_id > 0);

        let wire = serde_json::to_value(&added[0]).unwrap();
        assert_eq!(wire.as_object().unwrap().len(), 4);
        assert_eq!(wire["id"], permanent_id);
        assert_eq!(wire["key"], "favorite color");
        assert_eq!(wire["text"], "Blue");
        assert_eq!(wire["kind"], "memory");
        assert!(wire.get("expiresAt").is_none());

        let core = database
            .add_memory("Name", "Alex", MemoryKind::Core)
            .unwrap();
        assert_eq!(core.len(), 2);
        assert_eq!(core[1].key, "name");
        assert_eq!(core[1].kind, MemoryKind::Core);
        let core_id = core[1].id;
        let wire = serde_json::to_value(&core[1]).unwrap();
        assert_eq!(wire["kind"], "core");
        assert_eq!(wire.as_object().unwrap().len(), 4);

        let duplicate = database
            .add_memory(" FAVORITE color ", "Red", MemoryKind::Memory)
            .unwrap_err();
        assert!(duplicate.contains("already exists"), "{duplicate}");
        assert_eq!(database.list_memories().unwrap().len(), 2);
        assert!(database
            .add_memory("NAME", "Other", MemoryKind::Core)
            .is_err());

        for (key, text) in [
            ("", "value"),
            ("   \n\t", "value"),
            ("bad\0key", "value"),
            ("bad\x07key", "value"),
            (&"k".repeat(65), "value"),
            ("valid", ""),
            ("valid", "   \n\t"),
            ("valid", &"x".repeat(501)),
            ("valid", "bad\0text"),
            ("valid", "bad\x07text"),
        ] {
            assert!(
                database.add_memory(key, text, MemoryKind::Memory).is_err(),
                "{key:?} {text:?}"
            );
        }
        let longest_key = "é".repeat(MAX_MEMORY_KEY_CHARS);
        let longest_text = "é".repeat(MAX_MEMORY_CHARS);
        let added = database
            .add_memory(&longest_key, &longest_text, MemoryKind::Memory)
            .unwrap();
        assert_eq!(added.len(), 3);
        assert_eq!(added[2].key, longest_key);
        assert_eq!(added[2].text, longest_text);

        let normalized = database
            .add_memory("  A\n\tB  ", "x", MemoryKind::Memory)
            .unwrap();
        assert_eq!(normalized.last().unwrap().key, "a b");

        let updated = update_existing(&mut database, permanent_id, Some("Favorite Sport"), Some("Skiing"), None)
            .unwrap();
        assert_eq!(updated.len(), 4);
        assert_eq!(
            updated[0],
            memory(permanent_id, "favorite sport", "Skiing", MemoryKind::Memory)
        );
        let promoted = update_existing(&mut database, core_id, None, Some("Alex Rivera"), Some(MemoryKind::Memory))
            .unwrap();
        assert_eq!(
            promoted.iter().find(|memory| memory.id == core_id).unwrap().kind,
            MemoryKind::Memory
        );

        let conflict = update_existing(&mut database, permanent_id, Some("NAME"), None, None)
            .unwrap_err();
        assert!(conflict.contains("already exists"), "{conflict}");
        let duplicate = update_existing(&mut database, permanent_id, Some("A B"), None, None)
            .unwrap_err();
        assert!(duplicate.contains("already exists"), "{duplicate}");
        assert_eq!(database.list_memories().unwrap()[0].key, "favorite sport");

        assert!(update_existing(&mut database, 0, None, Some("x"), None).is_err());
        assert!(update_existing(&mut database, permanent_id, None, None, None).is_err());
        assert!(update_existing(&mut database, 9999, Some("missing"), None, None).is_err());
        assert!(update_existing(&mut database, permanent_id, Some(" "), None, None).is_err());
        assert!(update_existing(&mut database, permanent_id, None, Some(&"x".repeat(501)), None)
            .is_err());

        let after_delete = delete_existing(&mut database, core_id).unwrap();
        assert_eq!(after_delete.len(), 3);
        assert!(!after_delete.iter().any(|memory| memory.id == core_id));
        assert!(delete_existing(&mut database, core_id).is_err());
        assert!(delete_existing(&mut database, 0).is_err());
        drop(database);

        let reopened = Database::open(&path).unwrap();
        let stored = reopened.list_memories().unwrap();
        assert_eq!(stored.len(), 3);
        assert_eq!(stored[0].key, "favorite sport");
        assert_eq!(stored[0].kind, MemoryKind::Memory);
    }

    #[test]
    fn normal_memories_are_unlimited_and_core_uses_a_compact_size_budget_without_count_cap() {
        let dir = TestDir::new();
        let mut database = Database::open(&dir.database()).unwrap();
        for index in 0..100 {
            database
                .add_memory(
                    &format!("normal {index}"),
                    &format!("durable value {index}"),
                    MemoryKind::Memory,
                )
                .unwrap();
        }
        assert_eq!(database.list_memories().unwrap().len(), 100);

        let mut accepted_core = 0usize;
        let mut overflow_error = None;
        for index in 0..100 {
            match database.add_memory(
                &format!("core {index}"),
                "brief profile value",
                MemoryKind::Core,
            ) {
                Ok(_) => accepted_core += 1,
                Err(error) => {
                    overflow_error = Some(error);
                    break;
                }
            }
        }
        assert!(
            accepted_core >= 10,
            "core budget allows multiple entries without a count cap: {accepted_core}"
        );
        let error = overflow_error.expect("compact core budget eventually rejects overflow");
        assert!(error.contains("core profile"), "{error}");
        let stored = database.list_memories().unwrap();
        assert_eq!(stored.len(), 100 + accepted_core);
        let core = stored
            .iter()
            .filter(|memory| memory.kind == MemoryKind::Core)
            .cloned()
            .collect::<Vec<_>>();
        assert!(encode_memories(&core).chars().count() <= CORE_PROFILE_BUDGET_CHARS);

        // Moving one core entry back to normal frees budget for another core entry.
        let core_id = core[0].id;
        let moved = update_existing(&mut database, core_id, None, None, Some(MemoryKind::Memory))
            .unwrap();
        assert_eq!(moved.len(), 100 + accepted_core);
        let added = database
            .add_memory("replacement core", "brief", MemoryKind::Core)
            .unwrap();
        assert_eq!(added.len(), 100 + accepted_core + 1);

        // Automatic batches that would overflow the core profile are rejected atomically.
        let snapshot = database.list_memories().unwrap();
        let mut actions = Vec::new();
        for index in 0..MAX_MEMORY_ACTIONS {
            actions.push(MemoryAction::Save {
                key: format!("auto core {index}"),
                text: "x".repeat(200),
                kind: MemoryKind::Core,
            });
        }
        assert!(!database.apply_memory_actions(&snapshot, &actions).unwrap());
        assert_eq!(database.list_memories().unwrap(), snapshot);
    }

    #[test]
    fn memories_for_turn_returns_all_entries_but_only_core_for_initial_context() {
        let dir = TestDir::new();
        let mut database = Database::open(&dir.database()).unwrap();
        database
            .add_memory("Name", "Alex", MemoryKind::Core)
            .unwrap();
        database
            .add_memory("Location", "Berlin", MemoryKind::Core)
            .unwrap();
        for index in 0..30 {
            database
                .add_memory(
                    &format!("project {index}"),
                    &format!("Bluefin durable detail {index} {}", "note ".repeat(20)),
                    MemoryKind::Memory,
                )
                .unwrap();
        }
        let (all, core) = database.memories_for_turn().unwrap();
        assert_eq!(all.len(), 32);
        assert_eq!(core.len(), 2);
        assert!(core.iter().all(|memory| memory.kind == MemoryKind::Core));
        assert_eq!(
            core.iter().map(|memory| memory.key.as_str()).collect::<Vec<_>>(),
            vec!["name", "location"]
        );
        assert!(core.iter().all(|memory| memory.id > 0));
        assert!(
            encode_memories(&core).chars().count() <= CORE_PROFILE_BUDGET_CHARS
        );
        assert!(!core.iter().any(|memory| memory.key.starts_with("project ")));
        let found = database.search_memories("bluefin").unwrap();
        assert!(!found.is_empty());
        assert!(found.len() <= MEMORY_SEARCH_MAX_RESULTS);
        assert!(found.iter().all(|memory| memory.kind == MemoryKind::Memory));
    }

    #[test]
    fn automatic_memory_actions_parse_strictly_for_core_memory_search_and_updates() {
        let parsed = parse_memory_actions(
            r#"[{"tool":"memory_save","key":"  Favorite   Drink ","text":"  Green tea ","kind":"memory"},
                {"tool":"memory_save","key":"style","text":"brief replies","kind":"core"},
                {"tool":"memory_update","id":7,"text":"Lives in Berlin"},
                {"tool":"memory_update","id":8,"text":"Renamed","key":"Location Label","kind":"core"},
                {"tool":"memory_update","id":9,"text":null}]"#,
        )
        .unwrap();
        assert_eq!(
            parsed,
            vec![
                MemoryAction::Save {
                    key: "favorite drink".into(),
                    text: "Green tea".into(),
                    kind: MemoryKind::Memory,
                },
                MemoryAction::Update {
                    id: 7,
                    text: Some("Lives in Berlin".into()),
                    key: None,
                    kind: None,
                },
                MemoryAction::Update {
                    id: 8,
                    text: Some("Renamed".into()),
                    key: Some("location label".into()),
                    kind: Some(MemoryKind::Core),
                },
                MemoryAction::Update {
                    id: 9,
                    text: None,
                    key: None,
                    kind: None,
                },
            ]
        );
        assert_eq!(parse_memory_actions("[]"), Some(vec![]));
        let search = parse_memory_actions(
            r#"[{"tool":"memory_search","query":"  favorite  food "}]"#,
        )
        .unwrap();
        assert_eq!(
            search,
            vec![MemoryAction::Search {
                query: "favorite  food".into()
            }]
        );
        assert!(parse_memory_actions(r#"{"tool":"memory_save","key":"x","text":"y","kind":"core"}"#).is_none());
        for invalid in [
            r#"[{"tool":"memory_delete","id":1}]"#,
            r#"[{"tool":"memory_save","text":"legacy without key"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"missing kind"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"y","kind":"permanent"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"y","kind":"temporary"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"y","kind":"forever"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"y","kind":"core","extra":1}]"#,
            r#"[{"tool":"memory_save","key":"x","key":"y","text":"z","kind":"core"}]"#,
            r#"[{"tool":"memory_save","key":3,"text":"y","kind":"memory"}]"#,
            r#"[{"tool":"memory_save","key":" ","text":"y","kind":"core"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":3,"kind":"core"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"   ","kind":"core"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"bad\0text","kind":"core"}]"#,
            r#"[{"tool":"memory_update","id":1}]"#,
            r#"[{"tool":"memory_update","id":1,"key":"only key"}]"#,
            r#"[{"tool":"memory_update","id":1,"key":"only key","kind":"core"}]"#,
            r#"[{"tool":"memory_update","id":"1","text":"x"}]"#,
            r#"[{"tool":"memory_update","id":0,"text":"x"}]"#,
            r#"[{"tool":"memory_update","id":-1,"text":"x"}]"#,
            r#"[{"tool":"memory_update","id":1.5,"text":"x"}]"#,
            r#"[{"tool":"memory_update","id":1,"text":7}]"#,
            r#"[{"tool":"memory_update","id":1,"text":"x","extra":1}]"#,
            r#"[{"tool":"memory_update","id":1,"text":"x","key":null}]"#,
            r#"[{"tool":"memory_update","id":1,"text":"x","kind":"permanent"}]"#,
            r#"[{"tool":"memory_update","id":1,"text":"x","text":"y"}]"#,
            r#"[{"tool":"memory_save","key":"api","text":"My API key is sk-1234567890abcdef","kind":"memory"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"password=hunter2","kind":"core"}]"#,
            r#"[{"tool":"memory_update","id":1,"text":"Authorization: Bearer abcdef123456"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"ghp_1234567890abcdef","kind":"memory"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"-----BEGIN PRIVATE KEY-----","kind":"memory"}]"#,
            r#"[{"tool":"memory_save","key":"x","text":"eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature123","kind":"memory"}]"#,
            r#"[{"tool":"memory_search","query":""}]"#,
            r#"[{"tool":"memory_search","query":"x","extra":1}]"#,
            r#"[{"tool":"memory_search","query":"x","query":"y"}]"#,
            r#"[{"tool":"memory_search","query":"bad\0query"}]"#,
            r#"[{"tool":"memory_search","query":"x"},{"tool":"memory_search","query":"y"}]"#,
            r#"[{"tool":"memory_search","query":"x"},{"tool":"memory_save","key":"k","text":"v","kind":"core"}]"#,
        ] {
            assert!(parse_memory_actions(invalid).is_none(), "{invalid}");
        }
        let mut actions = Vec::new();
        for index in 0..MAX_MEMORY_ACTIONS {
            actions.push(format!(
                r#"{{"tool":"memory_save","key":"preference {index}","text":"value {index}","kind":"memory"}}"#
            ));
        }
        let json = format!("[{}]", actions.join(","));
        assert_eq!(
            parse_memory_actions(&json).unwrap().len(),
            MAX_MEMORY_ACTIONS
        );
        actions.push(
            r#"{"tool":"memory_save","key":"extra","text":"value","kind":"memory"}"#.into(),
        );
        assert!(parse_memory_actions(&format!("[{}]", actions.join(","))).is_none());
        let harmless = parse_memory_actions(
            r#"[{"tool":"memory_save","key":"password manager","text":"Uses 1Password","kind":"memory"}]"#,
        )
        .unwrap();
        assert_eq!(harmless.len(), 1);
    }

    #[test]
    fn automatic_memory_actions_apply_with_snapshot_uniqueness_core_budget_and_atomicity() {
        let dir = TestDir::new();
        let mut database = Database::open(&dir.database()).unwrap();
        let start = 1_000_000i64;
        let initial = database
            .add_memory_at("preference", "Use metric", MemoryKind::Memory, start)
            .unwrap();
        let with_core = database
            .add_memory_at("name", "Alex", MemoryKind::Core, start)
            .unwrap();
        let preference_id = initial[0].id;
        let core_id = with_core[1].id;
        let snapshot = database.list_memories().unwrap();

        let changed = database
            .apply_memory_actions_at(
                &snapshot,
                &[
                    MemoryAction::Save {
                        key: "Favorite Drink".into(),
                        text: "Tea".into(),
                        kind: MemoryKind::Memory,
                    },
                    MemoryAction::Save {
                        key: "favorite   drink".into(),
                        text: "Coffee".into(),
                        kind: MemoryKind::Memory,
                    },
                    MemoryAction::Save {
                        key: "preference".into(),
                        text: "Use metric".into(),
                        kind: MemoryKind::Memory,
                    },
                    MemoryAction::Save {
                        key: "location".into(),
                        text: "Berlin".into(),
                        kind: MemoryKind::Core,
                    },
                    MemoryAction::Update {
                        id: preference_id,
                        text: Some("Use Celsius".into()),
                        key: Some("Unit Preference".into()),
                        kind: None,
                    },
                ],
                start + 1_000,
            )
            .unwrap();
        assert!(changed);
        let current = database.list_memories().unwrap();
        assert_eq!(current.len(), 4);
        let keys = current.iter().map(|memory| memory.key.as_str()).collect::<Vec<_>>();
        assert_eq!(keys, vec!["unit preference", "name", "favorite drink", "location"]);
        let favorite = current.iter().find(|memory| memory.key == "favorite drink").unwrap();
        assert_eq!(favorite.text, "Coffee", "save on an existing key updates without duplicating");
        assert_eq!(
            current.iter().find(|memory| memory.key == "location").unwrap().kind,
            MemoryKind::Core
        );

        // A no-op batch does not report changes.
        let no_change = database
            .apply_memory_actions_at(
                &current,
                &[
                    MemoryAction::Save {
                        key: "FAVORITE DRINK".into(),
                        text: "Coffee".into(),
                        kind: MemoryKind::Memory,
                    },
                    MemoryAction::Update {
                        id: preference_id,
                        text: Some("Use Celsius".into()),
                        key: None,
                        kind: None,
                    },
                ],
                start + 5_000,
            )
            .unwrap();
        assert!(!no_change);
        assert_eq!(database.list_memories().unwrap(), current);

        // Missing target rolls back the whole batch atomically.
        assert!(
            !database
                .apply_memory_actions_at(
                    &current,
                    &[
                        MemoryAction::Save {
                            key: "should roll back".into(),
                            text: "No write".into(),
                            kind: MemoryKind::Memory,
                        },
                        MemoryAction::Update {
                            id: 9999,
                            text: None,
                            key: None,
                            kind: None,
                        },
                    ],
                    start + 6_000,
                )
                .unwrap()
        );
        assert_eq!(database.list_memories().unwrap(), current);

        // Updating a key onto another existing key is rejected atomically.
        let favorite_id = current
            .iter()
            .find(|memory| memory.key == "favorite drink")
            .unwrap()
            .id;
        assert!(
            !database
                .apply_memory_actions_at(
                    &current,
                    &[MemoryAction::Update {
                        id: favorite_id,
                        text: Some("Coffee".into()),
                        key: Some("name".into()),
                        kind: None,
                    }],
                    start + 7_000,
                )
                .unwrap()
        );
        assert_eq!(database.list_memories().unwrap(), current);

        // Stale snapshots, invalid payloads and secret payloads are rejected atomically.
        let manually_edited = update_existing(&mut database, preference_id, None, Some("Use Kelvin"), None)
            .unwrap();
        assert!(
            !database
                .apply_memory_actions_at(
                    &current,
                    &[MemoryAction::Save {
                        key: "stale".into(),
                        text: "write".into(),
                        kind: MemoryKind::Memory,
                    }],
                    start + 8_000,
                )
                .unwrap()
        );
        assert_eq!(database.list_memories().unwrap(), manually_edited);
        assert!(
            !database
                .apply_memory_actions(
                    &manually_edited,
                    &[
                        MemoryAction::Save {
                            key: "safe".into(),
                            text: "Safe preference".into(),
                            kind: MemoryKind::Memory,
                        },
                        MemoryAction::Save {
                            key: "secret".into(),
                            text: "password=hunter2".into(),
                            kind: MemoryKind::Memory,
                        },
                    ],
                )
                .unwrap()
        );
        assert_eq!(database.list_memories().unwrap(), manually_edited);
        assert!(
            !database
                .apply_memory_actions(
                    &manually_edited,
                    &[MemoryAction::Save {
                        key: " ".into(),
                        text: "invalid".into(),
                        kind: MemoryKind::Memory,
                    }],
                )
                .unwrap()
        );
        assert!(
            !database
                .apply_memory_actions(
                    &manually_edited,
                    &[MemoryAction::Search {
                        query: "anything".into()
                    }],
                )
                .unwrap()
        );

        // Updates can change keys, kinds, and content; core budget is enforced on writes.
        let promoted = database
            .apply_memory_actions(
                &manually_edited,
                &[MemoryAction::Update {
                    id: preference_id,
                    text: Some("Prefer Celsius".into()),
                    key: Some("unit preference".into()),
                    kind: Some(MemoryKind::Core),
                }],
            )
            .unwrap();
        assert!(promoted);
        let after_promotion = database.list_memories().unwrap();
        assert_eq!(
            after_promotion
                .iter()
                .find(|memory| memory.id == preference_id)
                .unwrap()
                .kind,
            MemoryKind::Core
        );
        let update_back = database
            .apply_memory_actions(
                &after_promotion,
                &[MemoryAction::Update {
                    id: core_id,
                    text: Some("Alex Rivera".into()),
                    key: None,
                    kind: None,
                }],
            )
            .unwrap();
        assert!(update_back);

        // Null text forgets an entry and releases its key.
        let before_forget = database.list_memories().unwrap();
        assert!(
            database
                .apply_memory_actions(
                    &before_forget,
                    &[MemoryAction::Update {
                        id: favorite_id,
                        text: None,
                        key: None,
                        kind: None,
                    }],
                )
                .unwrap()
        );
        let remaining = database.list_memories().unwrap();
        assert!(!remaining.iter().any(|memory| memory.id == favorite_id));
        let saved_again = database
            .apply_memory_actions(
                &remaining,
                &[MemoryAction::Save {
                    key: "favorite drink".into(),
                    text: "Tea".into(),
                    kind: MemoryKind::Memory,
                }],
            )
            .unwrap();
        assert!(saved_again);

        let mut too_many = Vec::new();
        for index in 0..=MAX_MEMORY_ACTIONS {
            too_many.push(MemoryAction::Save {
                key: format!("action {index}"),
                text: "value".into(),
                kind: MemoryKind::Memory,
            });
        }
        let latest = database.list_memories().unwrap();
        assert!(!database.apply_memory_actions(&latest, &too_many).unwrap());
        assert_eq!(database.list_memories().unwrap(), latest);
    }

    #[test]
    fn memory_expectation_wire_contract_requires_key_text_and_kind() {
        let expected: MemoryExpectation = serde_json::from_value(serde_json::json!({
            "key": "units",
            "text": "Metric",
            "kind": "memory"
        }))
        .unwrap();
        assert_eq!(
            expected,
            MemoryExpectation {
                key: "units".into(),
                text: "Metric".into(),
                kind: MemoryKind::Memory,
            }
        );
        assert_eq!(
            serde_json::to_value(&expected).unwrap(),
            serde_json::json!({"key": "units", "text": "Metric", "kind": "memory"})
        );
        for invalid in [
            serde_json::json!({"key": "units", "text": "Metric"}),
            serde_json::json!({"key": "units", "kind": "memory"}),
            serde_json::json!({"text": "Metric", "kind": "memory"}),
            serde_json::json!({"key": "units", "text": "Metric", "kind": "other"}),
        ] {
            assert!(serde_json::from_value::<MemoryExpectation>(invalid).is_err());
        }
    }

    #[test]
    fn manual_update_and_delete_require_matching_original_fields_and_persist_conflicts() {
        let dir = TestDir::new();
        let path = dir.database();
        let mut database = Database::open(&path).unwrap();
        let added = database
            .add_memory("preference", "Metric", MemoryKind::Memory)
            .unwrap();
        let id = added[0].id;
        let original = MemoryExpectation::from(&added[0]);

        for stale in [
            MemoryExpectation {
                key: "other".into(),
                ..original.clone()
            },
            MemoryExpectation {
                text: "Other".into(),
                ..original.clone()
            },
            MemoryExpectation {
                kind: MemoryKind::Core,
                ..original.clone()
            },
        ] {
            let error = database
                .update_memory(id, &stale, None, Some("Changed"), None)
                .unwrap_err();
            assert!(error.contains("changed"), "{error}");
            let error = database.delete_memory(id, &stale).unwrap_err();
            assert!(error.contains("changed"), "{error}");
            assert_eq!(database.list_memories().unwrap(), added);
        }

        let updated = database
            .update_memory(
                id,
                &original,
                Some("Units"),
                Some("Celsius"),
                Some(MemoryKind::Core),
            )
            .unwrap();
        assert_eq!(updated[0], memory(id, "units", "Celsius", MemoryKind::Core));

        // Once an entry changes, the previous version cannot overwrite or delete it.
        let error = database
            .update_memory(id, &original, None, Some("Kelvin"), None)
            .unwrap_err();
        assert!(error.contains("changed"), "{error}");
        let error = database.delete_memory(id, &original).unwrap_err();
        assert!(error.contains("changed"), "{error}");
        assert_eq!(database.list_memories().unwrap(), updated);

        let current = MemoryExpectation::from(&updated[0]);
        for stale in [
            MemoryExpectation {
                key: "preference".into(),
                ..current.clone()
            },
            MemoryExpectation {
                text: "Metric".into(),
                ..current.clone()
            },
            MemoryExpectation {
                kind: MemoryKind::Memory,
                ..current.clone()
            },
        ] {
            let error = database.delete_memory(id, &stale).unwrap_err();
            assert!(error.contains("changed"), "{error}");
            assert_eq!(database.list_memories().unwrap(), updated);
        }

        assert!(database.delete_memory(id, &current).unwrap().is_empty());
        let error = database.delete_memory(id, &current).unwrap_err();
        assert!(error.contains("no longer exists"), "{error}");
        drop(database);

        let reopened = Database::open(&path).unwrap();
        assert!(reopened.list_memories().unwrap().is_empty());
    }

    #[test]
    fn manual_concurrent_writers_serialize_and_reject_stale_expectations() {
        let dir = TestDir::new();
        let path = dir.database();
        let mut seed = Database::open(&path).unwrap();
        let initial = seed
            .add_memory("shared", "Original", MemoryKind::Memory)
            .unwrap();
        let id = initial[0].id;
        let original = MemoryExpectation::from(&initial[0]);
        drop(seed);

        let mut first = Database::open(&path).unwrap();
        let mut second = Database::open(&path).unwrap();
        first
            .update_memory(id, &original, None, Some("First"), None)
            .unwrap();
        let error = second
            .update_memory(id, &original, None, Some("Second"), None)
            .unwrap_err();
        assert!(error.contains("changed"), "{error}");
        let error = second.delete_memory(id, &original).unwrap_err();
        assert!(error.contains("changed"), "{error}");
        let after_first = second.list_memories().unwrap();
        assert_eq!(after_first.len(), 1);
        assert_eq!(after_first[0].text, "First");

        let shared_expected = MemoryExpectation::from(&after_first[0]);
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
        let first_barrier = std::sync::Arc::clone(&barrier);
        let first_expected = shared_expected.clone();
        let first_handle = std::thread::spawn(move || {
            first_barrier.wait();
            first.update_memory(id, &first_expected, None, Some("Alpha"), None)
        });
        let second_barrier = std::sync::Arc::clone(&barrier);
        let second_expected = shared_expected;
        let second_handle = std::thread::spawn(move || {
            second_barrier.wait();
            second.update_memory(id, &second_expected, None, Some("Beta"), None)
        });

        let mut succeeded = 0;
        let mut conflicted = 0;
        for result in [first_handle.join().unwrap(), second_handle.join().unwrap()] {
            match result {
                Ok(memories) => {
                    assert_eq!(memories.len(), 1);
                    assert!(matches!(memories[0].text.as_str(), "Alpha" | "Beta"));
                    succeeded += 1;
                }
                Err(error) => {
                    assert!(error.contains("changed"), "{error}");
                    conflicted += 1;
                }
            }
        }
        assert_eq!((succeeded, conflicted), (1, 1));

        let reopened = Database::open(&path).unwrap();
        let stored = reopened.list_memories().unwrap();
        assert_eq!(stored.len(), 1);
        assert!(matches!(stored[0].text.as_str(), "Alpha" | "Beta"));
    }

    #[test]
    fn stale_automatic_updates_are_noop_and_write_failures_roll_back_atomically() {
        let dir = TestDir::new();
        let path = dir.database();
        let mut primary = Database::open(&path).unwrap();
        let initial = primary
            .add_memory_at("plan", "Draft A", MemoryKind::Memory, 100)
            .unwrap();
        let plan_id = initial[0].id;
        let snapshot = primary.list_memories().unwrap();
        let mut other = Database::open(&path).unwrap();
        let expected = MemoryExpectation::from(&snapshot[0]);
        let manual = other
            .update_memory(plan_id, &expected, None, Some("Manual edit"), None)
            .unwrap();

        // A stale automatic batch is rejected atomically instead of overwriting a manual edit.
        assert!(
            !primary
                .apply_memory_actions(
                    &snapshot,
                    &[
                        MemoryAction::Save {
                            key: "plan".into(),
                            text: "Stale auto".into(),
                            kind: MemoryKind::Memory,
                        },
                        MemoryAction::Save {
                            key: "extra".into(),
                            text: "Should not appear".into(),
                            kind: MemoryKind::Memory,
                        },
                    ],
                )
                .unwrap()
        );
        assert_eq!(primary.list_memories().unwrap(), manual);
        assert_eq!(other.list_memories().unwrap(), manual);

        // A no-op automatic batch does not rewrite rows or bump updated_at.
        set_updated_at(&primary, plan_id, 4_242);
        let current = primary.list_memories().unwrap();
        assert!(
            !primary
                .apply_memory_actions(
                    &current,
                    &[
                        MemoryAction::Save {
                            key: "PLAN".into(),
                            text: "Manual edit".into(),
                            kind: MemoryKind::Memory,
                        },
                        MemoryAction::Update {
                            id: plan_id,
                            text: Some("Manual edit".into()),
                            key: Some("plan".into()),
                            kind: Some(MemoryKind::Memory),
                        },
                    ],
                )
                .unwrap()
        );
        assert_eq!(primary.list_memories().unwrap(), current);
        let updated_at: i64 = primary
            .connection
            .query_row(
                "SELECT updated_at FROM memories WHERE id = ?1",
                [plan_id],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(updated_at, 4_242);

        // A write error after an earlier action must roll back the entire batch.
        primary
            .connection
            .execute_batch(
                "CREATE TRIGGER fail_memory_update BEFORE UPDATE ON memories
                 BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;",
            )
            .unwrap();
        let error = primary
            .apply_memory_actions_at(
                &current,
                &[
                    MemoryAction::Save {
                        key: "temporary".into(),
                        text: "Rollback me".into(),
                        kind: MemoryKind::Memory,
                    },
                    MemoryAction::Update {
                        id: plan_id,
                        text: Some("Triggered edit".into()),
                        key: None,
                        kind: None,
                    },
                ],
                5_000,
            )
            .unwrap_err();
        assert!(error.contains("simulated write failure"), "{error}");
        assert_eq!(primary.list_memories().unwrap(), current);
        primary
            .connection
            .execute_batch("DROP TRIGGER fail_memory_update;")
            .unwrap();
        drop(other);
        drop(primary);

        let reopened = Database::open(&path).unwrap();
        let stored = reopened.list_memories().unwrap();
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].id, plan_id);
        assert_eq!(stored[0].text, "Manual edit");
    }

    #[test]
    fn memory_search_scans_all_durable_rows_and_returns_bounded_matches_with_ids() {
        let dir = TestDir::new();
        let mut database = Database::open(&dir.database()).unwrap();
        let now = 100_000i64;
        let name = database
            .add_memory_at("name", "Alex", MemoryKind::Core, now)
            .unwrap();
        let name_id = name[0].id;
        set_updated_at(&database, name_id, 1);

        for index in 0..60 {
            let added = database
                .add_memory_at(
                    &format!("filler {index}"),
                    &format!("{} unrelated recent detail {index}", "filler ".repeat(18)),
                    MemoryKind::Memory,
                    now,
                )
                .unwrap();
            let id = added.last().unwrap().id;
            set_updated_at(&database, id, 100 + index as i64);
        }
        let matching = database
            .add_memory_at(
                "project codename",
                "Bluefin launches in May",
                MemoryKind::Memory,
                now,
            )
            .unwrap();
        let matching_id = matching.last().unwrap().id;
        set_updated_at(&database, matching_id, 2);
        let second = database
            .add_memory_at(
                "conference trip",
                "Bluefin summit in June",
                MemoryKind::Memory,
                now,
            )
            .unwrap();
        let second_id = second.last().unwrap().id;
        set_updated_at(&database, second_id, 3);

        let (_, core) = database.memories_for_turn().unwrap();
        assert_eq!(core.len(), 1);
        assert!(!core.iter().any(|memory| memory.id == matching_id));

        let found = database.search_memories("bluefin").unwrap();
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|memory| memory.id > 0));
        assert!(found.iter().any(|memory| memory.id == matching_id));
        assert!(found.iter().any(|memory| memory.id == second_id));
        assert!(encode_memories(&found).chars().count() <= MEMORY_SEARCH_BUDGET_CHARS);
        let wire = serde_json::to_value(&found[0]).unwrap();
        assert!(wire["id"].as_i64().unwrap() > 0);
        assert!(wire.get("expiresAt").is_none());

        for index in 0..30 {
            let added = database
                .add_memory_at(
                    &format!("bluefin note {index}"),
                    &format!("bluefin detail {index} {}", "long ".repeat(40)),
                    MemoryKind::Memory,
                    now,
                )
                .unwrap();
            set_updated_at(&database, added.last().unwrap().id, 4);
        }
        let bounded = database.search_memories("bluefin").unwrap();
        assert!(bounded.len() <= MEMORY_SEARCH_MAX_RESULTS);
        assert!(bounded.len() < 32);
        assert!(encode_memories(&bounded).chars().count() <= MEMORY_SEARCH_BUDGET_CHARS);
        let ids = bounded.iter().map(|memory| memory.id).collect::<HashSet<_>>();
        assert_eq!(ids.len(), bounded.len());
        for memory in &bounded {
            assert!(
                memory.key.to_lowercase().contains("bluefin")
                    || memory.text.to_lowercase().contains("bluefin")
            );
        }

        let stopword_query = database.search_memories("what about my").unwrap();
        assert!(!stopword_query.is_empty());
        assert!(stopword_query.len() <= MEMORY_SEARCH_MAX_RESULTS);
        assert_eq!(stopword_query[0].id, name_id, "core profile is prioritized on an empty query");
        assert!(
            encode_memories(&stopword_query).chars().count() <= MEMORY_SEARCH_BUDGET_CHARS
        );
    }

    #[test]
    fn fingerprint_tracks_keys_text_and_kinds() {
        let dir = TestDir::new();
        let mut database = Database::open(&dir.database()).unwrap();
        let empty = fingerprint(&[]);
        assert_eq!(empty.len(), 64);

        let one = database
            .add_memory("name", "Alex", MemoryKind::Core)
            .unwrap();
        let first = fingerprint(&one);
        assert_ne!(first, empty);

        let two = update_existing(&mut database, one[0].id, Some("full name"), None, None)
            .unwrap();
        let second = fingerprint(&two);
        assert_ne!(second, first);

        let three = update_existing(&mut database, one[0].id, None, Some("Alex Rivera"), Some(MemoryKind::Memory))
            .unwrap();
        let third = fingerprint(&three);
        assert_ne!(third, second);

        let four = update_existing(&mut database, one[0].id, None, Some("Alex R."), None)
            .unwrap();
        let fourth = fingerprint(&four);
        assert_ne!(fourth, third);

        let deleted = delete_existing(&mut database, one[0].id).unwrap();
        assert_eq!(fingerprint(&deleted), empty);
    }

    #[test]
    fn legacy_v5_memories_migrate_to_normal_unique_keys_and_preserve_sessions() {
        let dir = TestDir::new();
        let path = dir.database();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let legacy = Connection::open(&path).unwrap();
        legacy
            .execute_batch(
                "CREATE TABLE memories (
                     id INTEGER PRIMARY KEY AUTOINCREMENT,
                     text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500)
                 );
                 CREATE TABLE provider_sessions (
                     provider TEXT NOT NULL,
                     session_id TEXT NOT NULL,
                     memory_fingerprint TEXT NOT NULL,
                     PRIMARY KEY (provider, session_id)
                 );
                 INSERT INTO memories (id, text) VALUES
                     (3, 'Use metric units'),
                     (7, 'Use metric units'),
                     (9, 'Likes green tea');
                 INSERT INTO provider_sessions VALUES ('codex', 'legacy-session', 'old-fingerprint');
                 PRAGMA user_version = 5;",
            )
            .unwrap();
        drop(legacy);

        let mut database = Database::open(&path).unwrap();
        let version: i64 = database
            .connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 8);
        let migrated = database.list_memories().unwrap();
        assert_eq!(migrated.len(), 3);
        assert_eq!(
            migrated.iter().map(|memory| memory.id).collect::<Vec<_>>(),
            vec![3, 7, 9]
        );
        assert_eq!(
            migrated.iter().map(|memory| memory.text.as_str()).collect::<Vec<_>>(),
            vec!["Use metric units", "Use metric units", "Likes green tea"]
        );
        assert!(migrated.iter().all(|memory| memory.kind == MemoryKind::Memory));
        let keys = migrated.iter().map(|memory| memory.key.clone()).collect::<Vec<_>>();
        assert_eq!(keys[0], "use-metric-units");
        assert_eq!(keys[1], "use-metric-units-7");
        assert_eq!(keys[2], "likes-green-tea");
        assert_eq!(keys.iter().collect::<HashSet<_>>().len(), 3);
        for memory in &migrated {
            assert_eq!(validated_key(&memory.key).unwrap(), memory.key);
        }
        let stored_fingerprint: String = database
            .connection
            .query_row(
                "SELECT memory_fingerprint FROM provider_sessions
                 WHERE provider = 'codex' AND session_id = 'legacy-session'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stored_fingerprint, "old-fingerprint");

        let added = database
            .add_memory("new key", "New durable memory", MemoryKind::Memory)
            .unwrap();
        assert_eq!(added.len(), 4);
        assert_eq!(added[3].id, 10, "new rows continue after preserved legacy IDs");
        drop(database);

        let reopened = Database::open(&path).unwrap();
        assert_eq!(reopened.list_memories().unwrap(), added);
    }

    #[test]
    fn intermediate_keyed_schema_migrates_to_core_and_memory_without_expiry() {
        let dir = TestDir::new();
        let path = dir.database();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let intermediate = Connection::open(&path).unwrap();
        intermediate
            .execute_batch(
                "CREATE TABLE memories (
                     id INTEGER PRIMARY KEY AUTOINCREMENT,
                     key TEXT NOT NULL UNIQUE,
                     text TEXT NOT NULL,
                     kind TEXT NOT NULL,
                     expires_at INTEGER,
                     created_at INTEGER NOT NULL,
                     updated_at INTEGER NOT NULL
                 );
                 CREATE TABLE provider_sessions (
                     provider TEXT NOT NULL,
                     session_id TEXT NOT NULL,
                     memory_fingerprint TEXT NOT NULL,
                     PRIMARY KEY (provider, session_id)
                 );
                 INSERT INTO memories (id, key, text, kind, expires_at, created_at, updated_at) VALUES
                     (1, 'name', 'Alex', 'permanent', NULL, 100, 200),
                     (2, 'trip plan', 'Tokyo', 'temporary', 999999, 100, 300);
                 INSERT INTO provider_sessions VALUES ('codex', 'saved-session', 'fingerprint');
                 PRAGMA user_version = 6;",
            )
            .unwrap();
        drop(intermediate);

        let mut database = Database::open(&path).unwrap();
        let version: i64 = database
            .connection
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 8);
        let columns = table_columns(&database.connection, "memories").unwrap();
        assert!(!columns.contains("expires_at"));
        let migrated = database.list_memories().unwrap();
        assert_eq!(
            migrated,
            vec![
                memory(1, "name", "Alex", MemoryKind::Memory),
                memory(2, "trip plan", "Tokyo", MemoryKind::Memory),
            ]
        );
        let updated_at: i64 = database
            .connection
            .query_row("SELECT updated_at FROM memories WHERE id = 2", [], |row| row.get(0))
            .unwrap();
        assert_eq!(updated_at, 300);
        let stored_fingerprint: String = database
            .connection
            .query_row(
                "SELECT memory_fingerprint FROM provider_sessions
                 WHERE provider = 'codex' AND session_id = 'saved-session'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(stored_fingerprint, "fingerprint");
        let added = database
            .add_memory("role", "Designer", MemoryKind::Core)
            .unwrap();
        assert_eq!(added.len(), 3);
        assert_eq!(added[2].id, 3);
        drop(database);

        let reopened = Database::open(&path).unwrap();
        assert_eq!(reopened.list_memories().unwrap(), added);
    }

    #[test]
    fn v4_database_migrates_without_losing_existing_data() {
        let dir = TestDir::new();
        let path = dir.database();
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let legacy = Connection::open(&path).unwrap();
        legacy
            .execute_batch(
                "CREATE TABLE workspace_state (
                     id INTEGER PRIMARY KEY CHECK (id = 1),
                     revision INTEGER NOT NULL CHECK (revision >= 0),
                     document TEXT NOT NULL
                 );
                 CREATE TABLE documents (
                     id TEXT PRIMARY KEY NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL,
                     revision INTEGER NOT NULL, origin TEXT UNIQUE, payload TEXT NOT NULL
                 );
                 CREATE TABLE document_assets (
                     id TEXT PRIMARY KEY NOT NULL,
                     document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                     content_type TEXT NOT NULL, payload BLOB NOT NULL
                 );
                 CREATE TABLE document_drafts (
                     document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
                     draft_id TEXT NOT NULL, base_revision INTEGER NOT NULL, title TEXT NOT NULL,
                     payload TEXT NOT NULL, updated_at REAL NOT NULL,
                     PRIMARY KEY (document_id, draft_id)
                 );
                 CREATE TABLE attachment_assets (
                     id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
                     media_type TEXT NOT NULL, byte_length INTEGER NOT NULL, text_chars INTEGER NOT NULL,
                     warnings TEXT NOT NULL, extracted_text TEXT NOT NULL, payload BLOB NOT NULL
                 );
                 INSERT INTO workspace_state VALUES (1, 4, '{\"chats\":[\"kept\"]}');
                 PRAGMA user_version = 4;",
            )
            .unwrap();
        drop(legacy);

        let mut database = Database::open(&path).unwrap();
        assert_eq!(database.load().unwrap().unwrap().revision, 4);
        assert!(database.list_memories().unwrap().is_empty());
        database
            .add_memory("location", "Berlin", MemoryKind::Core)
            .unwrap();
        drop(database);

        let reopened = Database::open(&path).unwrap();
        let memories = reopened.list_memories().unwrap();
        assert_eq!(memories.len(), 1);
        assert_eq!(memories[0].key, "location");
        assert_eq!(memories[0].text, "Berlin");
        assert_eq!(memories[0].kind, MemoryKind::Core);
        assert_eq!(reopened.load().unwrap().unwrap().workspace["chats"][0], "kept");
    }

    fn create_v7_database(
        path: &std::path::Path,
        workspace: Option<(i64, &str)>,
        memories: &[(i64, &str, &str, &str)],
    ) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let legacy = Connection::open(path).unwrap();
        legacy
            .execute_batch(
                "CREATE TABLE memories (
                     id INTEGER PRIMARY KEY AUTOINCREMENT,
                     key TEXT NOT NULL UNIQUE CHECK (length(key) BETWEEN 1 AND 64),
                     text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
                     kind TEXT NOT NULL CHECK (kind IN ('core', 'memory')),
                     created_at INTEGER NOT NULL,
                     updated_at INTEGER NOT NULL
                 );
                 CREATE UNIQUE INDEX memories_key_nocase
                     ON memories(key COLLATE NOCASE);
                 CREATE TABLE provider_sessions (
                     provider TEXT NOT NULL,
                     session_id TEXT NOT NULL,
                     memory_fingerprint TEXT NOT NULL,
                     PRIMARY KEY (provider, session_id)
                 );",
            )
            .unwrap();
        if let Some((revision, document)) = workspace {
            legacy
                .execute_batch(
                    "CREATE TABLE workspace_state (
                         id INTEGER PRIMARY KEY CHECK (id = 1),
                         revision INTEGER NOT NULL CHECK (revision >= 0),
                         document TEXT NOT NULL
                     );",
                )
                .unwrap();
            legacy
                .execute(
                    "INSERT INTO workspace_state (id, revision, document) VALUES (1, ?1, ?2)",
                    params![revision, document],
                )
                .unwrap();
        }
        for (id, key, text, kind) in memories {
            legacy
                .execute(
                    "INSERT INTO memories (id, key, text, kind, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, 100, 200)",
                    params![id, key, text, kind],
                )
                .unwrap();
        }
        legacy
            .execute_batch("PRAGMA user_version = 7;")
            .unwrap();
    }

    #[test]
    fn response_style_is_never_stored_in_memory_manually_or_automatically() {
        let dir = TestDir::new();
        let mut database = Database::open(&dir.database()).unwrap();
        for kind in [MemoryKind::Core, MemoryKind::Memory] {
            for (key, text) in [
                ("response_style", "concise"),
                ("Response Style", "formal"),
                ("responseStyle", "casual"),
                ("response-style", "elaborate"),
                ("prefers-concise-answers", "true"),
                ("preferences", "Prefers concise answers"),
                ("communication", "Always respond formally"),
                ("tone", "Use a casual tone"),
                ("notes", "Wants detailed explanations"),
                ("style", "brief replies"),
            ] {
                let error = database.add_memory(key, text, kind).unwrap_err();
                assert!(error.contains("setting"), "{key}/{text}: {error}");
            }
        }
        assert!(database.list_memories().unwrap().is_empty());

        database
            .add_memory("favorite art style", "Impressionism", MemoryKind::Memory)
            .unwrap();
        database
            .add_memory("clothing style", "casual", MemoryKind::Memory)
            .unwrap();
        database
            .add_memory("style", "mid-century modern", MemoryKind::Core)
            .unwrap();
        let allowed = database
            .add_memory("preferences", "Likes green tea", MemoryKind::Core)
            .unwrap();
        assert_eq!(allowed.len(), 4);
        let preference_id = allowed[3].id;
        assert!(update_existing(&mut database, preference_id, Some("response_style"), Some("concise"), None)
            .is_err());
        assert!(update_existing(&mut database, preference_id, None, Some("Prefers concise answers"), None)
            .is_err());
        assert_eq!(database.list_memories().unwrap(), allowed);

        let parsed = parse_memory_actions(
            r#"[{"tool":"memory_save","key":"response_style","text":"concise","kind":"core"},
                {"tool":"memory_save","key":"favorite drink","text":"Green tea","kind":"memory"},
                {"tool":"memory_save","key":"preferences","text":"Prefers brief replies","kind":"core"},
                {"tool":"memory_update","id":1,"text":"Prefers detailed answers"},
                {"tool":"memory_save","key":"clothing style","text":"casual","kind":"memory"}]"#,
        )
        .unwrap();
        assert_eq!(
            parsed,
            vec![
                MemoryAction::Save {
                    key: "favorite drink".into(),
                    text: "Green tea".into(),
                    kind: MemoryKind::Memory,
                },
                MemoryAction::Save {
                    key: "clothing style".into(),
                    text: "casual".into(),
                    kind: MemoryKind::Memory,
                },
            ]
        );
        assert!(parse_memory_actions(
            r#"[{"tool":"memory_save","key":"response_style","text":"concise","kind":"core"}]"#
        )
        .unwrap()
        .is_empty());

        let snapshot = database.list_memories().unwrap();
        assert!(!database
            .apply_memory_actions(
                &snapshot,
                &[MemoryAction::Save {
                    key: "response_style".into(),
                    text: "formal".into(),
                    kind: MemoryKind::Core,
                }],
            )
            .unwrap());
        assert_eq!(database.list_memories().unwrap(), snapshot);

        let changed = database
            .apply_memory_actions(
                &snapshot,
                &[
                    MemoryAction::Save {
                        key: "response_style".into(),
                        text: "concise".into(),
                        kind: MemoryKind::Core,
                    },
                    MemoryAction::Save {
                        key: "favorite color".into(),
                        text: "Blue".into(),
                        kind: MemoryKind::Memory,
                    },
                    MemoryAction::Update {
                        id: preference_id,
                        text: Some("Prefers concise answers".into()),
                        key: None,
                        kind: None,
                    },
                    MemoryAction::Update {
                        id: preference_id,
                        key: Some("response_style".into()),
                        text: Some("casual".into()),
                        kind: None,
                    },
                ],
            )
            .unwrap();
        assert!(changed);
        let current = database.list_memories().unwrap();
        assert_eq!(current.len(), 5);
        assert!(current.iter().any(|memory| memory.key == "favorite color"
            && memory.text == "Blue"
            && memory.kind == MemoryKind::Memory));
        assert!(!current
            .iter()
            .any(|memory| memory.key == "response_style"));
        assert_eq!(
            current
                .iter()
                .find(|memory| memory.id == preference_id)
                .unwrap(),
            &allowed[3]
        );
    }

    #[test]
    fn v7_legacy_response_style_preferences_migrate_to_workspace_setting_atomically() {
        let dir = TestDir::new();
        let path = dir.database();
        let workspace = r#"{"chats":[{"id":"c1"}],"view":{"autoMemory":true,"theme":"dark"},"unrelated":"kept"}"#;
        create_v7_database(
            &path,
            Some((9, workspace)),
            &[
                (1, "prefers-concise-answers", "true", "core"),
                (2, "location", "Berlin", "memory"),
            ],
        );
        let database = Database::open(&path).unwrap();
        let stored = database.load().unwrap().unwrap();
        assert_eq!(stored.revision, 9);
        assert_eq!(stored.workspace["view"]["responseStyle"], "concise");
        assert_eq!(stored.workspace["view"]["autoMemory"], true);
        assert_eq!(stored.workspace["view"]["theme"], "dark");
        assert_eq!(stored.workspace["chats"][0]["id"], "c1");
        assert_eq!(stored.workspace["unrelated"], "kept");
        assert_eq!(
            database.list_memories().unwrap(),
            vec![memory(2, "location", "Berlin", MemoryKind::Memory)]
        );
        drop(database);

        let path = dir.database().with_file_name("case-2.db");
        create_v7_database(
            &path,
            Some((3, r#"{"view":{"responseStyle":"formal"}}"#)),
            &[
                (1, "response_style", "concise", "memory"),
                (2, "prefers-concise-answers", "true", "core"),
                (3, "favorite drink", "Green tea", "memory"),
            ],
        );
        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.load().unwrap().unwrap().workspace["view"]["responseStyle"],
            "formal"
        );
        assert_eq!(
            database.list_memories().unwrap(),
            vec![memory(3, "favorite drink", "Green tea", MemoryKind::Memory)]
        );
        drop(database);

        let path = dir.database().with_file_name("case-3.db");
        create_v7_database(
            &path,
            Some((1, r#"{"view":{"theme":"light"}}"#)),
            &[(1, "response_style", "Elaborate.", "core")],
        );
        let database = Database::open(&path).unwrap();
        let stored = database.load().unwrap().unwrap();
        assert_eq!(stored.workspace["view"]["responseStyle"], "elaborate");
        assert_eq!(stored.workspace["view"]["theme"], "light");
        assert!(database.list_memories().unwrap().is_empty());
        drop(database);

        let path = dir.database().with_file_name("case-4.db");
        create_v7_database(
            &path,
            Some((1, "{not valid json")),
            &[(1, "prefers-concise-answers", "true", "core")],
        );
        assert!(Database::open(&path).is_err());
        let raw = Connection::open(&path).unwrap();
        let count: i64 = raw
            .query_row("SELECT COUNT(*) FROM memories WHERE id = 1", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 1);
        let version: i64 = raw
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 7);
    }

    #[test]
    fn v7_legacy_auto_generated_name_memories_promote_to_core_without_collisions() {
        let dir = TestDir::new();
        let path = dir.database();
        create_v7_database(
            &path,
            Some((4, r#"{"chats":["kept"]}"#)),
            &[
                (1, "name-is-mishal", "Name is Mishal", "memory"),
                (2, "location", "Berlin", "memory"),
            ],
        );
        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.list_memories().unwrap(),
            vec![
                memory(1, "name", "Mishal", MemoryKind::Core),
                memory(2, "location", "Berlin", MemoryKind::Memory),
            ]
        );
        assert_eq!(
            database.load().unwrap().unwrap().workspace["chats"][0],
            "kept"
        );
        drop(database);

        let path = dir.database().with_file_name("case-2.db");
        create_v7_database(
            &path,
            None,
            &[(1, "my-name-is-ada-lovelace", "My name is Ada Lovelace.", "memory")],
        );
        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.list_memories().unwrap(),
            vec![memory(1, "name", "Ada Lovelace", MemoryKind::Core)]
        );
        drop(database);

        let path = dir.database().with_file_name("case-3.db");
        create_v7_database(
            &path,
            None,
            &[
                (1, "name", "Alex", "core"),
                (2, "name-is-mishal", "Name is Mishal", "memory"),
            ],
        );
        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.list_memories().unwrap(),
            vec![
                memory(1, "name", "Alex", MemoryKind::Core),
                memory(2, "name-is-mishal", "Name is Mishal", MemoryKind::Memory),
            ]
        );
        drop(database);

        let path = dir.database().with_file_name("case-4.db");
        create_v7_database(
            &path,
            None,
            &[
                (1, "name-is-mishal", "Name is Mishal", "memory"),
                (2, "my-name-is-bob", "My name is Bob", "memory"),
                (3, "name-is-other", "Name is Alice", "memory"),
                (4, "name-is-mishal-and-more", "Name is Mishal and lives in Berlin", "memory"),
            ],
        );
        let database = Database::open(&path).unwrap();
        assert_eq!(
            database.list_memories().unwrap(),
            vec![
                memory(1, "name-is-mishal", "Name is Mishal", MemoryKind::Memory),
                memory(2, "my-name-is-bob", "My name is Bob", MemoryKind::Memory),
                memory(3, "name-is-other", "Name is Alice", MemoryKind::Memory),
                memory(
                    4,
                    "name-is-mishal-and-more",
                    "Name is Mishal and lives in Berlin",
                    MemoryKind::Memory,
                ),
            ]
        );
    }
}
