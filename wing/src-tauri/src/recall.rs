use crate::database::Memory;

// A direct profile question shouldn't depend on the model choosing to call memory_search.
pub(super) fn profile_key(prompt: &str, attachments: bool) -> Option<&'static str> {
    if attachments {
        return None;
    }
    let current = prompt.rsplit("\n\nCurrent user message:\n").next()?;
    let question = current
        .trim()
        .trim_end_matches(['?', '.', '!'])
        .trim_end()
        .to_lowercase();
    match question.as_str() {
        "what is my name"
        | "what's my name"
        | "what’s my name"
        | "do you know my name"
        | "do you remember my name"
        | "tell me my name" => Some("name"),
        "where do i live" | "what is my location" | "what's my location" => Some("location"),
        "what do i do for work"
        | "what is my occupation"
        | "what's my occupation"
        | "what is my job" => Some("occupation"),
        _ => None,
    }
}

pub(super) fn include_requested_fact(all: &[Memory], core: &mut Vec<Memory>, key: Option<&str>) {
    let Some(key) = key else { return };
    if core.iter().any(|m| m.key == key) {
        return;
    }
    let prefix = format!("{key} is ");
    let found = all.iter().find(|m| m.key == key).or_else(|| {
        let mut matches = all.iter().filter(|m| {
            let text = m.text.to_lowercase();
            text.strip_prefix("my ")
                .unwrap_or(&text)
                .starts_with(&prefix)
        });
        matches.next().filter(|_| matches.next().is_none())
    });
    if let Some(entry) = found.filter(|m| !core.iter().any(|item| item.id == m.id)) {
        core.push(entry.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::MemoryKind;

    #[test]
    fn direct_question_recalls_only_requested_fact_and_respects_core() {
        let question = "what is my name ?";
        let key = profile_key(question, false);
        let mut core = vec![];
        let entries = [Memory {
            id: 1,
            key: "name-is-alex".into(),
            text: "Name is Alex".into(),
            kind: MemoryKind::Memory,
        }];
        include_requested_fact(&entries, &mut core, key);
        assert_eq!(core, entries);
        core[0].key = "name".into();
        core[0].text = "Sam".into();
        include_requested_fact(&entries, &mut core, key);
        assert_eq!(core.len(), 1);
        assert_eq!(core[0].text, "Sam");
        assert_eq!(profile_key(question, true), None);
        assert_eq!(
            profile_key("what is my name ?\n\nCurrent user message:\nHi", false),
            None
        );
    }

    #[tokio::test]
    #[ignore = "Requires signed-in Codex and sends a synthetic profile to a live model"]
    async fn live_codex_name_recall() {
        live_recall(true).await;
    }

    #[tokio::test]
    #[ignore = "Requires signed-in Codex and sends synthetic search results to a live model"]
    async fn live_codex_name_search() {
        live_recall(false).await;
    }

    async fn live_recall(use_core: bool) {
        use crate::providers::{run_with_memory_search, Delivery, TurnRequest};
        let request: TurnRequest = serde_json::from_value(serde_json::json!({
            "id":"recall-test","provider":"codex","model":"gpt-6-luna",
            "prompt":"what is my name ?", "autoMemory":true, "responseStyle":"concise"
        }))
        .unwrap();
        let profile = [Memory {
            id: 1,
            key: "name".into(),
            text: "Robin Vale".into(),
            kind: if use_core {
                MemoryKind::Core
            } else {
                MemoryKind::Memory
            },
        }];
        let delivery =
            Delivery::prepare(&request, vec![], if use_core { &profile } else { &[] }).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let (_stop, mut cancel) = tokio::sync::oneshot::channel();
        let result = run_with_memory_search(
            &request,
            &delivery,
            dir.path(),
            dir.path(),
            &mut cancel,
            |_| {},
            |query| async move {
                assert!(
                    !use_core && query.to_lowercase().contains("name"),
                    "{query}"
                );
                Ok(profile.to_vec())
            },
        )
        .await
        .unwrap();
        let output = serde_json::to_value(result).unwrap();
        assert!(
            output["text"].as_str().unwrap().contains("Robin Vale"),
            "{output}"
        );
    }
}
