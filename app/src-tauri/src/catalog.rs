//! Reading each provider's live, native model catalog.
//!
//! Every provider is asked with its own non-interactive command or machine
//! protocol. There are no built-in model lists and no prompts: if a provider is
//! not signed in or cannot answer, the connection reports that instead of
//! falling back to stale entries.

use std::{collections::HashSet, path::Path, process::Stdio, time::Duration};

use serde::Serialize;
use serde_json::{Value, json};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStderr, ChildStdin, ChildStdout, Command},
    time::timeout,
};

use crate::{discovery, providers::Provider};

const AUTH_TIMEOUT: Duration = Duration::from_secs(10);
const CATALOG_TIMEOUT: Duration = Duration::from_secs(20);
const STDERR_LIMIT: usize = 800;
const MAX_CATALOG_PAGES: usize = 20;

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
pub struct ModelOption {
    pub id: String,
    pub name: String,
}

/// Connects to one provider and returns the models it currently offers.
pub async fn connect(
    provider: Provider,
    executable: &Path,
    folder: Option<&Path>,
    opencode_config: &Path,
) -> Result<Vec<ModelOption>, String> {
    match provider {
        Provider::Codex => codex(executable, folder).await,
        Provider::Claude => claude(executable, folder).await,
        Provider::Antigravity => antigravity(executable, folder).await,
        Provider::OpenCode => opencode(executable, folder, opencode_config).await,
    }
}

fn base_command(executable: &Path, folder: Option<&Path>) -> Command {
    let mut command = Command::from(discovery::command(executable));
    command.kill_on_drop(true).env("NO_COLOR", "1");
    if let Some(folder) = folder {
        command.current_dir(folder);
    }
    command
}

async fn output(
    provider: &str,
    mut command: Command,
    args: &[&str],
    limit: Duration,
) -> Result<std::process::Output, String> {
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    timeout(limit, command.output())
        .await
        .map_err(|_| {
            format!(
                "{provider} did not answer within {} seconds.",
                limit.as_secs()
            )
        })?
        .map_err(|error| format!("Couldn't run {provider}: {error}"))
}

fn output_text(output: &std::process::Output) -> String {
    let mut text = String::new();
    for stream in [&output.stdout[..], &output.stderr[..]] {
        let stream = String::from_utf8_lossy(stream);
        let stream = stream.trim();
        if !stream.is_empty() {
            if !text.is_empty() {
                text.push('\n');
            }
            text.push_str(stream);
        }
    }
    text.chars().take(STDERR_LIMIT).collect()
}

fn push_model(models: &mut Vec<ModelOption>, seen: &mut HashSet<String>, id: &str, name: &str) {
    let id = id.trim();
    if id.is_empty() || !seen.insert(id.to_owned()) {
        return;
    }
    let name = name.trim();
    models.push(ModelOption {
        id: id.to_owned(),
        name: if name.is_empty() {
            id.to_owned()
        } else {
            name.to_owned()
        },
    });
}

async fn send_json(stdin: &mut ChildStdin, message: &Value) -> Result<(), String> {
    let mut line = serde_json::to_vec(message).map_err(|error| error.to_string())?;
    line.push(b'\n');
    stdin
        .write_all(&line)
        .await
        .map_err(|error| format!("Couldn't write to the provider: {error}"))?;
    stdin
        .flush()
        .await
        .map_err(|error| format!("Couldn't write to the provider: {error}"))
}

async fn finish_catalog(
    mut child: Child,
    mut stderr: ChildStderr,
    result: Result<Vec<ModelOption>, String>,
) -> Result<Vec<ModelOption>, String> {
    let _ = child.kill().await;
    match result {
        Ok(models) => Ok(models),
        Err(error) => {
            let mut diagnostic = String::new();
            let _ = timeout(
                Duration::from_millis(500),
                stderr.read_to_string(&mut diagnostic),
            )
            .await;
            let diagnostic = diagnostic.trim();
            if diagnostic.is_empty() {
                Err(error)
            } else {
                let diagnostic: String = diagnostic.chars().take(STDERR_LIMIT).collect();
                Err(format!("{error} ({diagnostic})"))
            }
        }
    }
}

async fn codex(executable: &Path, folder: Option<&Path>) -> Result<Vec<ModelOption>, String> {
    let status = output(
        "Codex",
        base_command(executable, folder),
        &["login", "status"],
        AUTH_TIMEOUT,
    )
    .await?;
    if !status.status.success() {
        let detail = output_text(&status);
        return Err(if detail.is_empty() {
            "Codex is not signed in. Run `codex login` and try again.".into()
        } else {
            format!("Codex is not signed in ({detail}). Run `codex login` and try again.")
        });
    }
    codex_models(executable, folder).await
}

async fn codex_models(
    executable: &Path,
    folder: Option<&Path>,
) -> Result<Vec<ModelOption>, String> {
    let mut command = base_command(executable, folder);
    command
        .arg("app-server")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| format!("Couldn't start `codex app-server`: {error}"))?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or("Codex app-server stdin is unavailable.")?;
    let mut stdout = BufReader::new(
        child
            .stdout
            .take()
            .ok_or("Codex app-server stdout is unavailable.")?,
    );
    let stderr = child
        .stderr
        .take()
        .ok_or("Codex app-server stderr is unavailable.")?;

    let exchange = async {
        send_json(
            &mut stdin,
            &json!({
                "id": 1,
                "method": "initialize",
                "params": {
                    "clientInfo": {
                        "name": "tnia",
                        "version": env!("CARGO_PKG_VERSION"),
                    },
                },
            }),
        )
        .await?;
        let response = read_jsonrpc_response(&mut stdout, 1).await?;
        check_jsonrpc_error("Codex", &response)?;
        send_json(&mut stdin, &json!({ "method": "initialized" })).await?;

        let mut cursor: Option<String> = None;
        let mut models = Vec::new();
        let mut seen = HashSet::new();
        for request_id in (2_u64..).take(MAX_CATALOG_PAGES) {
            let params = match &cursor {
                Some(cursor) => json!({ "cursor": cursor, "includeHidden": false }),
                None => json!({ "includeHidden": false }),
            };
            send_json(
                &mut stdin,
                &json!({
                    "id": request_id,
                    "method": "model/list",
                    "params": params,
                }),
            )
            .await?;
            let response = read_jsonrpc_response(&mut stdout, request_id).await?;
            check_jsonrpc_error("Codex", &response)?;
            let (page, next) = parse_codex_page(&response["result"])?;
            for model in page {
                if seen.insert(model.id.clone()) {
                    models.push(model);
                }
            }
            cursor = next;
            if cursor.is_none() {
                return if models.is_empty() {
                    Err("Codex returned no models. Run `codex login` and try again.".into())
                } else {
                    Ok(models)
                };
            }
        }
        Err("Codex returned too many model catalog pages.".into())
    };

    let result = match timeout(CATALOG_TIMEOUT, exchange).await {
        Ok(result) => result,
        Err(_) => Err(format!(
            "Codex did not return its model catalog within {} seconds.",
            CATALOG_TIMEOUT.as_secs()
        )),
    };
    finish_catalog(child, stderr, result).await
}

async fn read_jsonrpc_response(
    stdout: &mut BufReader<ChildStdout>,
    id: u64,
) -> Result<Value, String> {
    let mut line = Vec::new();
    loop {
        line.clear();
        let read = stdout
            .read_until(b'\n', &mut line)
            .await
            .map_err(|error| format!("Couldn't read Codex app-server output: {error}"))?;
        if read == 0 {
            return Err("Codex app-server closed before answering.".into());
        }
        let Ok(value) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        let matches = value.get("id").is_some_and(|candidate| {
            candidate.as_u64() == Some(id)
                || candidate
                    .as_str()
                    .and_then(|candidate| candidate.parse::<u64>().ok())
                    == Some(id)
        });
        if matches {
            return Ok(value);
        }
    }
}

fn check_jsonrpc_error(provider: &str, response: &Value) -> Result<(), String> {
    let Some(error) = response.get("error").filter(|error| !error.is_null()) else {
        return Ok(());
    };
    let message = error
        .get("message")
        .and_then(Value::as_str)
        .unwrap_or("unknown error");
    let data = error
        .get("data")
        .filter(|data| !data.is_null())
        .map(|data| format!(" ({data})"))
        .unwrap_or_default();
    Err(format!("{provider} returned an error: {message}{data}"))
}

fn parse_codex_page(result: &Value) -> Result<(Vec<ModelOption>, Option<String>), String> {
    let data = result["data"]
        .as_array()
        .or_else(|| result["models"].as_array())
        .ok_or("Codex returned an invalid model catalog.")?;
    let mut models = Vec::new();
    let mut seen = HashSet::new();
    for model in data {
        if model["hidden"].as_bool() == Some(true) {
            continue;
        }
        let id = model["id"]
            .as_str()
            .or_else(|| model["model"].as_str())
            .unwrap_or_default();
        let name = model["displayName"].as_str().unwrap_or_default();
        push_model(&mut models, &mut seen, id, name);
    }
    let next = result["nextCursor"]
        .as_str()
        .map(str::trim)
        .filter(|cursor| !cursor.is_empty())
        .map(str::to_owned);
    Ok((models, next))
}

async fn claude(executable: &Path, folder: Option<&Path>) -> Result<Vec<ModelOption>, String> {
    let status = output(
        "Claude Code",
        base_command(executable, folder),
        &["auth", "status"],
        AUTH_TIMEOUT,
    )
    .await?;
    if !status.status.success() || parse_claude_logged_in(&status.stdout) == Some(false) {
        let detail = output_text(&status);
        return Err(if detail.is_empty() {
            "Claude Code is not signed in. Run `claude auth login` and try again.".into()
        } else {
            format!(
                "Claude Code is not signed in ({detail}). Run `claude auth login` and try again."
            )
        });
    }
    claude_models(executable, folder).await
}

fn parse_claude_logged_in(stdout: &[u8]) -> Option<bool> {
    let status: Value = serde_json::from_slice(stdout).ok()?;
    status.get("loggedIn")?.as_bool()
}

async fn claude_models(
    executable: &Path,
    folder: Option<&Path>,
) -> Result<Vec<ModelOption>, String> {
    let mut command = base_command(executable, folder);
    command
        .args([
            "--print",
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--verbose",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = command
        .spawn()
        .map_err(|error| format!("Couldn't start Claude Code: {error}"))?;
    let mut stdin = child
        .stdin
        .take()
        .ok_or("Claude Code stdin is unavailable.")?;
    let mut stdout = BufReader::new(
        child
            .stdout
            .take()
            .ok_or("Claude Code stdout is unavailable.")?,
    );
    let stderr = child
        .stderr
        .take()
        .ok_or("Claude Code stderr is unavailable.")?;

    let exchange = async {
        const REQUEST_ID: &str = "tnia-initialize";
        send_json(
            &mut stdin,
            &json!({
                "type": "control_request",
                "request_id": REQUEST_ID,
                "request": { "subtype": "initialize" },
            }),
        )
        .await?;
        let response = read_control_response(&mut stdout, REQUEST_ID).await?;
        let models = parse_claude_models(&response)?;
        if models.is_empty() {
            Err("Claude Code returned no models. Run `claude auth login` and try again.".into())
        } else {
            Ok(models)
        }
    };

    let result = match timeout(CATALOG_TIMEOUT, exchange).await {
        Ok(result) => result,
        Err(_) => Err(format!(
            "Claude Code did not return its model catalog within {} seconds.",
            CATALOG_TIMEOUT.as_secs()
        )),
    };
    finish_catalog(child, stderr, result).await
}

async fn read_control_response(
    stdout: &mut BufReader<ChildStdout>,
    request_id: &str,
) -> Result<Value, String> {
    let mut line = Vec::new();
    loop {
        line.clear();
        let read = stdout
            .read_until(b'\n', &mut line)
            .await
            .map_err(|error| format!("Couldn't read Claude Code output: {error}"))?;
        if read == 0 {
            return Err("Claude Code closed before answering the model catalog request.".into());
        }
        let Ok(value) = serde_json::from_slice::<Value>(&line) else {
            continue;
        };
        if value["type"] == "control_response"
            && value
                .pointer("/response/request_id")
                .and_then(Value::as_str)
                == Some(request_id)
        {
            return Ok(value);
        }
    }
}

fn parse_claude_models(message: &Value) -> Result<Vec<ModelOption>, String> {
    let wrapper = message
        .get("response")
        .ok_or("Claude Code returned an unexpected control response.")?;
    if wrapper["subtype"] != "success" {
        let detail = wrapper["error"]
            .as_str()
            .or_else(|| wrapper["message"].as_str())
            .unwrap_or("initialize failed");
        return Err(format!(
            "Claude Code could not report its model catalog: {detail}"
        ));
    }
    let payload = wrapper.get("response").unwrap_or(wrapper);
    let data = payload["models"]
        .as_array()
        .ok_or("Claude Code did not return a model catalog.")?;
    let mut models = Vec::new();
    let mut seen = HashSet::new();
    for model in data {
        let id = model["value"].as_str().unwrap_or_default();
        let name = model["displayName"].as_str().unwrap_or_default();
        push_model(&mut models, &mut seen, id, name);
    }
    Ok(models)
}

async fn antigravity(executable: &Path, folder: Option<&Path>) -> Result<Vec<ModelOption>, String> {
    let output = output(
        "Antigravity",
        base_command(executable, folder),
        &["models"],
        CATALOG_TIMEOUT,
    )
    .await?;
    if !output.status.success() {
        let detail = output_text(&output);
        return Err(if detail.is_empty() {
            "Antigravity could not list models. Sign in with `agy` and try again.".into()
        } else {
            format!("Antigravity could not list models: {detail}")
        });
    }
    let models = parse_agy_models(&String::from_utf8_lossy(&output.stdout));
    if models.is_empty() {
        let detail = output_text(&output);
        return Err(if detail.is_empty() {
            "Antigravity returned no models. Sign in with `agy` and try again.".into()
        } else {
            format!("Antigravity returned no models: {detail}")
        });
    }
    Ok(models)
}

fn parse_agy_models(stdout: &str) -> Vec<ModelOption> {
    let mut models = Vec::new();
    let mut seen = HashSet::new();
    for line in stdout.lines() {
        let line = line.trim();
        let Some((id, name)) = line.split_once('\t') else {
            continue;
        };
        push_model(&mut models, &mut seen, id, name);
    }
    models
}

async fn opencode(
    executable: &Path,
    folder: Option<&Path>,
    config_root: &Path,
) -> Result<Vec<ModelOption>, String> {
    let mut command = base_command(executable, folder);
    crate::providers::isolate_opencode(&mut command, config_root);
    let output = output(
        "OpenCode",
        command,
        &["--standalone", "models"],
        CATALOG_TIMEOUT,
    )
    .await?;
    if !output.status.success() {
        let detail = output_text(&output);
        return Err(if detail.is_empty() {
            "OpenCode could not list models. Configure a provider and try again.".into()
        } else {
            format!("OpenCode could not list models: {detail}")
        });
    }
    let models = parse_opencode_models(&String::from_utf8_lossy(&output.stdout));
    if models.is_empty() {
        let detail = output_text(&output);
        return Err(if detail.is_empty() {
            "OpenCode returned no models. Configure a provider and try again.".into()
        } else {
            format!("OpenCode returned no models: {detail}")
        });
    }
    Ok(models)
}

fn parse_opencode_models(stdout: &str) -> Vec<ModelOption> {
    let mut models = Vec::new();
    let mut seen = HashSet::new();
    for line in stdout.lines() {
        let id = line.trim();
        if id.is_empty() || id.split_whitespace().count() != 1 {
            continue;
        }
        push_model(&mut models, &mut seen, id, id);
    }
    models
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{
        ModelOption, parse_agy_models, parse_claude_logged_in, parse_claude_models,
        parse_codex_page, parse_opencode_models,
    };

    fn option(id: &str, name: &str) -> ModelOption {
        ModelOption {
            id: id.into(),
            name: name.into(),
        }
    }

    #[test]
    fn codex_pages_keep_display_names_and_hide_internal_models() {
        let (models, next) = parse_codex_page(&json!({
            "data": [
                {"id": "gpt-6.2-sol", "displayName": "GPT-6.2-Sol", "hidden": false},
                {"id": "gpt-5.6-luna", "displayName": "", "hidden": false},
                {"id": "internal", "displayName": "Internal", "hidden": true}
            ],
            "nextCursor": "page-2"
        }))
        .unwrap();

        assert_eq!(
            models,
            vec![
                option("gpt-6.2-sol", "GPT-6.2-Sol"),
                option("gpt-5.6-luna", "gpt-5.6-luna"),
            ]
        );
        assert_eq!(next.as_deref(), Some("page-2"));
    }

    #[test]
    fn codex_pages_accept_the_older_models_field() {
        let (models, next) = parse_codex_page(&json!({
            "models": [{"model": "gpt-6.2-astra", "displayName": "GPT-6.2-Astra"}],
            "nextCursor": null
        }))
        .unwrap();

        assert_eq!(models, vec![option("gpt-6.2-astra", "GPT-6.2-Astra")]);
        assert!(next.is_none());
    }

    #[test]
    fn claude_auth_status_distinguishes_signed_in_from_signed_out() {
        assert_eq!(
            parse_claude_logged_in(br#"{"loggedIn":true,"authMethod":"claude.ai"}"#),
            Some(true)
        );
        assert_eq!(
            parse_claude_logged_in(br#"{"loggedIn":false,"authMethod":"none"}"#),
            Some(false)
        );
        assert_eq!(parse_claude_logged_in(b"not json"), None);
    }

    #[test]
    fn claude_initialize_control_response_supplies_the_live_models() {
        let response = json!({
            "type": "control_response",
            "response": {
                "subtype": "success",
                "request_id": "tnia-initialize",
                "response": {
                    "commands": [],
                    "models": [
                        {"value": "default", "displayName": "Default (recommended)"},
                        {"value": "opus[1m]", "displayName": "Opus (1M context)"},
                        {"value": "haiku"}
                    ],
                    "account": {"tokenSource": "none"}
                }
            }
        });

        assert_eq!(
            parse_claude_models(&response).unwrap(),
            vec![
                option("default", "Default (recommended)"),
                option("opus[1m]", "Opus (1M context)"),
                option("haiku", "haiku"),
            ]
        );
    }

    #[test]
    fn claude_initialize_errors_are_reported() {
        let response = json!({
            "type": "control_response",
            "response": {
                "subtype": "error",
                "request_id": "tnia-initialize",
                "error": "Authentication required"
            }
        });

        assert_eq!(
            parse_claude_models(&response).unwrap_err(),
            "Claude Code could not report its model catalog: Authentication required"
        );
    }

    #[test]
    fn antigravity_models_use_the_native_tab_separated_catalog() {
        let models = parse_agy_models(
            "Fetching available models...\n\
             gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\n\
             gemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)\n\
             gemini-4-hydrogen-high\tDuplicate\n\
             \n",
        );

        assert_eq!(
            models,
            vec![
                option("gemini-4-hydrogen-high", "Gemini 4 Hydrogen (High)"),
                option("gemini-4-hydrogen-xhigh", "Gemini 4 Hydrogen (XHigh)"),
            ]
        );
    }

    #[test]
    fn opencode_models_keep_the_provider_qualified_ids() {
        let models = parse_opencode_models(
            "openai/gpt-6-luna\n\n  opencode-go/claude-haiku-5-5  \n\
             opencode-go/deepseek-v4.1-flash\nopenai/gpt-6-luna\n",
        );

        assert_eq!(
            models,
            vec![
                option("openai/gpt-6-luna", "openai/gpt-6-luna"),
                option(
                    "opencode-go/claude-haiku-5-5",
                    "opencode-go/claude-haiku-5-5"
                ),
                option(
                    "opencode-go/deepseek-v4.1-flash",
                    "opencode-go/deepseek-v4.1-flash"
                ),
            ]
        );
    }
}
