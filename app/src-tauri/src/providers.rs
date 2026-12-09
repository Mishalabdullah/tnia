use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::{Child, Command},
    sync::oneshot,
};

use crate::discovery;

const CHAT_AGENT: &str = "tnia-chat";
const SYSTEM_PROMPT: &str = concat!(
    include_str!("../../system-prompt.md"),
    "\n",
    include_str!("../a2ui-prompt.md")
);

pub fn prepare_chat_workspace(folder: &Path) -> std::io::Result<()> {
    let agent = folder.join(".agents/agents").join(CHAT_AGENT);
    std::fs::create_dir_all(&agent)?;
    let path = agent.join("agent.md");
    let text = format!(
        "---\nname: {CHAT_AGENT}\ndescription: TNIA chat\ntools: [finish]\n\
         commandExecutionPolicy: \"off\"\nsubagent: false\n---\n{SYSTEM_PROMPT}"
    );
    if std::fs::read(&path).is_ok_and(|stored| stored == text.as_bytes()) {
        return Ok(());
    }
    std::fs::write(path, text)
}

pub fn isolate_opencode(command: &mut Command, config_root: &Path) {
    // Keep OpenCode's credential/data directory, but skip user and project extensions.
    command
        .env_remove("OPENCODE_CONFIG")
        .env_remove("OPENCODE_CONFIG_CONTENT")
        .env("XDG_CONFIG_HOME", config_root)
        .env("OPENCODE_CONFIG_DIR", config_root.join("opencode"))
        .env("OPENCODE_CONFIG_PROJECT_DISABLE", "1")
        .env("OPENCODE_DISABLE_CLAUDE_CODE", "1");
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Codex,
    Claude,
    Antigravity,
    OpenCode,
}

impl Provider {
    fn binary(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Antigravity => "agy",
            Self::OpenCode => "opencode",
        }
    }

    pub async fn executable(self, configured: Option<&str>) -> Result<PathBuf, String> {
        let path = discovery::resolve(self.binary(), configured)?;
        if self == Self::Antigravity {
            // Older print-mode launches can interrupt other conversations sharing this login.
            let mut check = Command::from(discovery::command(&path));
            check
                .arg("--version")
                .stdin(Stdio::null())
                .kill_on_drop(true);
            let output = tokio::time::timeout(Duration::from_secs(3), check.output())
                .await
                .map_err(|_| "Antigravity CLI version check timed out.")?
                .map_err(|error| format!("Couldn't check Antigravity CLI version: {error}"))?;
            let version = String::from_utf8_lossy(&output.stdout);
            let version = version.trim();
            if !output.status.success() || !supported_agy_version(version) {
                let found = if version.is_empty() {
                    "unknown version"
                } else {
                    version
                };
                return Err(format!(
                    "Antigravity CLI 1.5.24 or later is required (found {found})."
                ));
            }
        }
        Ok(path)
    }

    fn command(
        self,
        session_id: Option<&str>,
        model: Option<&str>,
        executable: PathBuf,
        opencode_config: &Path,
    ) -> Command {
        let mut command = Command::from(discovery::command(&executable));
        match self {
            Self::Codex => {
                command.args([
                    "exec",
                    "--json",
                    "--skip-git-repo-check",
                    "--color",
                    "never",
                    "--ignore-user-config",
                    "--ignore-rules",
                    "--sandbox",
                    "read-only",
                    "-c",
                    "approval_policy=\"never\"",
                    "-c",
                    "mcp_servers={}",
                    "-c",
                    "project_doc_max_bytes=0",
                    "-c",
                    "web_search=\"disabled\"",
                ]);
                for feature in [
                    "shell_tool",
                    "unified_exec",
                    "hooks",
                    "plugins",
                    "apps",
                    "browser_use",
                    "computer_use",
                    "multi_agent",
                    "multi_agent_v2",
                ] {
                    command.args(["--disable", feature]);
                }
                command.args([
                    "-c",
                    &format!(
                        "instructions={}",
                        serde_json::Value::String(SYSTEM_PROMPT.into())
                    ),
                ]);
                if let Some(model) = model {
                    command.args(["--model", model]);
                }
                if let Some(id) = session_id {
                    command.args(["resume", id]);
                }
                command.arg("-");
            }
            Self::Claude => {
                command.args([
                    "--print",
                    "--output-format",
                    "stream-json",
                    "--verbose",
                    "--system-prompt",
                    SYSTEM_PROMPT,
                    "--permission-mode",
                    "plan",
                    "--tools",
                    "",
                    "--strict-mcp-config",
                    "--mcp-config",
                    r#"{"mcpServers":{}}"#,
                    "--setting-sources",
                    "",
                    "--settings",
                    r#"{"disableAllHooks":true}"#,
                    "--disable-slash-commands",
                ]);
                if let Some(model) = model {
                    command.args(["--model", model]);
                }
                if let Some(id) = session_id {
                    command.args(["--resume", id]);
                }
            }
            Self::Antigravity => {
                command.args([
                    "--input-format",
                    "stream-json",
                    "--output-format",
                    "stream-json",
                    "--agent",
                    CHAT_AGENT,
                    "--disable-slash-commands",
                    "--sandbox",
                    "--settings",
                    r#"{"agentMode":"plan","permissions":{"deny":["command(*)","write_file(*)","mcp(*)","execute_url(*)"]}}"#,
                ]);
                if let Some(model) = model {
                    command.args(["--model", model]);
                }
                if let Some(id) = session_id {
                    command.args(["--conversation", id]);
                }
            }
            Self::OpenCode => {
                isolate_opencode(&mut command, opencode_config);
                command
                    .args(["run", "--standalone", "--format", "json", "--agent", CHAT_AGENT])
                    .env(
                        "OPENCODE_CONFIG_CONTENT",
                        serde_json::json!({
                            "agents": {
                                CHAT_AGENT: {
                                    "description": "TNIA chat",
                                    "mode": "primary",
                                    "system": SYSTEM_PROMPT,
                                    "permissions": [{"action": "*", "resource": "*", "effect": "deny"}]
                                }
                            }
                        }).to_string(),
                    );
                if let Some(model) = model {
                    command.args(["--model", model]);
                }
                if let Some(id) = session_id {
                    command.args(["--session", id]);
                }
            }
        }
        command
    }
}

fn supported_agy_version(version: &str) -> bool {
    let mut parts = version.split('.');
    let version = (
        parts.next().and_then(|part| part.parse::<u32>().ok()),
        parts.next().and_then(|part| part.parse::<u32>().ok()),
        parts.next().and_then(|part| part.parse::<u32>().ok()),
    );
    matches!(version, (Some(major), Some(minor), Some(patch)) if (major, minor, patch) >= (1, 5, 24))
        && parts.next().is_none()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnRequest {
    pub id: String,
    pub provider: Provider,
    prompt: String,
    pub folder: Option<PathBuf>,
    session_id: Option<String>,
    model: Option<String>,
    executable: Option<String>,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

impl TurnRequest {
    pub fn validate(&self) -> Result<(), String> {
        if !valid_id(&self.id) || self.session_id.as_deref().is_some_and(|id| !valid_id(id)) {
            return Err("Invalid chat or provider session ID.".into());
        }
        if self.prompt.trim().is_empty() || self.prompt.contains('\0') {
            return Err("Enter a valid message before sending.".into());
        }
        if self.model.as_deref().is_some_and(|model| {
            model.is_empty()
                || model.len() > 512
                || model.starts_with('-')
                || model
                    .chars()
                    .any(|character| character.is_control() || character.is_whitespace())
        }) {
            return Err("Invalid model ID.".into());
        }
        Ok(())
    }
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum TurnEvent {
    Session { id: String },
    Text { text: String },
}

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnResult {
    session_id: Option<String>,
    text: String,
    notice: Option<String>,
}

#[derive(Default)]
struct Output {
    result: TurnResult,
    final_text: Option<String>,
    diagnostic: String,
}

impl Output {
    fn parse(&mut self, provider: Provider, line: &[u8], emit: &impl Fn(TurnEvent)) {
        let Ok(event) = serde_json::from_slice::<Value>(line) else {
            return;
        };
        let kind = event["type"].as_str().or_else(|| event["event"].as_str());
        let session = match provider {
            Provider::Codex if kind == Some("thread.started") => &event["thread_id"],
            Provider::Codex => &Value::Null,
            Provider::Claude => &event["session_id"],
            Provider::Antigravity => event
                .pointer("/result/conversation_id")
                .or_else(|| event.pointer("/step_update/conversation_id"))
                .unwrap_or(&event["conversation_id"]),
            Provider::OpenCode => &event["sessionID"],
        };
        if let Some(id) = session
            .as_str()
            .filter(|id| valid_id(id) && self.result.session_id.as_deref() != Some(*id))
        {
            self.result.session_id = Some(id.to_owned());
            emit(TurnEvent::Session { id: id.to_owned() });
        }

        match (provider, kind) {
            (Provider::Codex, Some("item.completed"))
                if event["item"]["type"] == "agent_message" =>
            {
                self.append(event["item"]["text"].as_str(), "\n\n", emit);
            }
            (Provider::Codex, Some("turn.failed")) => {
                self.fail(event.pointer("/error/message").and_then(Value::as_str));
            }
            (Provider::Codex, Some("error")) => {
                self.fail(event["message"].as_str());
            }
            (Provider::Codex, Some("turn.completed")) => {
                self.result.notice = None;
            }
            (Provider::Claude, Some("assistant")) => {
                if let Some(blocks) = event["message"]["content"].as_array() {
                    for block in blocks.iter().filter(|block| block["type"] == "text") {
                        self.append(block["text"].as_str(), "\n\n", emit);
                    }
                }
            }
            (Provider::Claude, Some("result")) => {
                if event["is_error"] == true {
                    let errors = event["errors"].as_array().map(|errors| {
                        errors
                            .iter()
                            .filter_map(Value::as_str)
                            .collect::<Vec<_>>()
                            .join("\n")
                    });
                    self.fail(event["result"].as_str().or(errors.as_deref()));
                } else if self.result.text.is_empty() {
                    self.final_text = event["result"].as_str().map(str::to_owned);
                }
            }
            (Provider::Antigravity, Some("step_update"))
                if event["step_update"]["step_type"] == "agent_response" =>
            {
                self.append(event["step_update"]["text_delta"].as_str(), "", emit);
            }
            (Provider::Antigravity, Some("result")) => {
                let result = &event["result"];
                if result["status"] == "SUCCESS" {
                    self.final_text = result["response"].as_str().map(str::to_owned);
                } else {
                    self.fail(
                        result["error"]
                            .as_str()
                            .or_else(|| result["status"].as_str()),
                    );
                }
            }
            (Provider::OpenCode, Some("text")) => {
                self.append(event["part"]["text"].as_str(), "", emit);
            }
            (Provider::OpenCode, Some("error")) => {
                self.fail(
                    event
                        .pointer("/error/data/message")
                        .and_then(Value::as_str)
                        .or_else(|| event.pointer("/error/message").and_then(Value::as_str))
                        .or_else(|| event["error"].as_str()),
                );
            }
            _ => {}
        }
    }

    fn append(&mut self, text: Option<&str>, separator: &str, emit: &impl Fn(TurnEvent)) {
        if let Some(text) = text.filter(|text| !text.is_empty()) {
            let text = if self.result.text.is_empty() {
                text.to_owned()
            } else {
                format!("{separator}{text}")
            };
            self.result.text.push_str(&text);
            emit(TurnEvent::Text { text });
        }
    }

    fn fail(&mut self, message: Option<&str>) {
        self.result.notice = Some(
            message
                .filter(|message| !message.is_empty())
                .unwrap_or("The CLI reported that the turn failed.")
                .to_owned(),
        );
    }
}

pub async fn run(
    request: &TurnRequest,
    folder: &Path,
    opencode_config: &Path,
    mut cancelled: oneshot::Receiver<()>,
    emit: impl Fn(TurnEvent),
) -> Result<TurnResult, String> {
    let provider = request.provider;
    let binary = provider.binary();
    let executable = provider.executable(request.executable.as_deref()).await?;
    let mut command = provider.command(
        request.session_id.as_deref(),
        request.model.as_deref(),
        executable,
        opencode_config,
    );
    command
        .current_dir(folder)
        .kill_on_drop(true)
        .env("NO_COLOR", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    command.process_group(0);
    let mut child = command
        .spawn()
        .map_err(|error| format!("Could not start {binary}: {error}"))?;
    let mut input = child.stdin.take();
    let mut stdout = BufReader::new(child.stdout.take().ok_or("Missing CLI stdout.")?);
    let mut stderr = BufReader::new(child.stderr.take().ok_or("Missing CLI stderr.")?);
    let mut output = Output::default();

    let finished = {
        let write_input = async {
            if let Some(mut input) = input.take() {
                let antigravity_prompt;
                let prompt = match provider {
                    Provider::Antigravity => {
                        antigravity_prompt = format!(
                            "{}\n",
                            serde_json::json!({
                                "event": "user",
                                "message": { "content": request.prompt },
                            })
                        );
                        antigravity_prompt.as_bytes()
                    }
                    _ => request.prompt.as_bytes(),
                };
                // If the CLI already exited, its own diagnostic is more useful than a broken pipe.
                let _ = input.write_all(prompt).await;
            }
        };
        let mut out_line = Vec::new();
        let mut err_line = Vec::new();
        let read_output = async {
            let mut stdout_open = true;
            let mut stderr_open = true;
            while stdout_open || stderr_open {
                tokio::select! {
                    read = stdout.read_until(b'\n', &mut out_line), if stdout_open => {
                        stdout_open = read.map_err(|error| error.to_string())? != 0;
                        output.parse(provider, &out_line, &emit);
                        out_line.clear();
                    }
                    read = stderr.read_until(b'\n', &mut err_line), if stderr_open => {
                        stderr_open = read.map_err(|error| error.to_string())? != 0;
                        let line = String::from_utf8_lossy(&err_line);
                        if !line.trim().is_empty() {
                            output.diagnostic = line.trim().chars().take(1_500).collect();
                        }
                        err_line.clear();
                    }
                }
            }
            Ok::<_, String>(())
        };
        tokio::select! {
            result = async {
                let (_, read) = tokio::join!(write_input, read_output);
                read?;
                child.wait().await.map_err(|error| error.to_string())
            } => Some(result?),
            _ = &mut cancelled => None,
        }
    };

    match finished {
        None => {
            stop_child(&mut child).await;
            output.result.notice = Some("Response stopped.".into());
        }
        Some(status) => {
            if let Some(text) = output.final_text {
                output.result.text = text;
            }
            if output.result.notice.is_none()
                && (!status.success() || output.result.text.trim().is_empty())
            {
                let message = if !output.diagnostic.is_empty() {
                    output.diagnostic.as_str()
                } else if status.success() {
                    "The CLI returned no assistant text."
                } else {
                    "The CLI exited without a diagnostic."
                };
                output.result.notice = Some(format!("{binary}: {message} ({status})"));
            }
        }
    }
    Ok(output.result)
}

async fn stop_child(child: &mut Child) {
    #[cfg(unix)]
    if let Some(pid) = child.id().and_then(|pid| i32::try_from(pid).ok()) {
        // The child is the leader of its own process group, separate from TNIA.
        unsafe { libc::kill(-pid, libc::SIGINT) };
        if tokio::time::timeout(Duration::from_secs(2), child.wait())
            .await
            .is_ok()
        {
            return;
        }
        unsafe { libc::kill(-pid, libc::SIGKILL) };
    }
    let _ = child.kill().await;
}

#[cfg(test)]
mod tests {
    use super::{Output, Provider, supported_agy_version};

    #[test]
    fn native_assistant_events_supply_text_and_a_resume_id() {
        let cases: [(Provider, &[&str], &str); 4] = [
            (
                Provider::Codex,
                &[
                    r#"{"type":"thread.started","thread_id":"session-1"}"#,
                    r#"{"type":"item.completed","item":{"type":"agent_message","text":"hello"}}"#,
                ],
                "hello",
            ),
            (
                Provider::Claude,
                &[
                    r#"{"type":"system","subtype":"init","session_id":"session-1"}"#,
                    r#"{"type":"assistant","message":{"content":[{"type":"text","text":"hello"},{"type":"tool_use","name":"Read"}]}}"#,
                    r#"{"type":"result","is_error":false,"result":"hello","session_id":"session-1"}"#,
                ],
                "hello",
            ),
            (
                Provider::Antigravity,
                &[
                    r#"{"event":"init","conversation_id":"session-1"}"#,
                    r#"{"event":"step_update","step_update":{"step_type":"tool","text_delta":"ignore me"}}"#,
                    r#"{"event":"step_update","step_update":{"step_type":"agent_response","text_delta":"hello"}}"#,
                    r#"{"event":"result","result":{"status":"SUCCESS","conversation_id":"session-1","response":"hello"}}"#,
                ],
                "hello",
            ),
            (
                Provider::OpenCode,
                &[
                    r#"{"type":"text","sessionID":"session-1","part":{"text":"hel"}}"#,
                    r#"{"type":"reasoning","sessionID":"session-1","part":{"text":"ignore me"}}"#,
                    r#"{"type":"text","sessionID":"session-1","part":{"text":"lo"}}"#,
                ],
                "hello",
            ),
        ];

        for (provider, lines, expected) in cases {
            let mut output = Output::default();
            for line in lines {
                output.parse(provider, line.as_bytes(), &|_| {});
            }
            assert_eq!(
                output.result.session_id.as_deref(),
                Some("session-1"),
                "{provider:?}"
            );
            assert_eq!(output.result.text, expected, "{provider:?}");
            assert!(output.result.notice.is_none(), "{provider:?}");
        }
    }

    #[test]
    fn rejects_antigravity_versions_with_the_headless_restart_bug() {
        assert!(!supported_agy_version("1.5.22"));
        assert!(!supported_agy_version(""));
        assert!(supported_agy_version("1.5.24"));
        assert!(supported_agy_version("1.6.0"));
    }
}
