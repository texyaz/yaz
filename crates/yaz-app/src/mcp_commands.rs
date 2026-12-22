//! The MCP server's command surface, and the tools yaz provides itself.
//!
//! The tools here are chosen rather than accumulated. An agent driving an
//! editor needs to know what is open, read what is in it, and find out whether
//! it builds — so that is what there is. Anything that *writes* is deliberately
//! absent: an agent that can edit the document is a much larger decision than
//! one that can read it, and it should be taken on purpose rather than by
//! adding one more tool that seemed handy at the time.
//!
//! That decision has since been taken, in [ADR-0038]: plugins may declare a
//! tool that writes, it is refused until the author allows writing, and no
//! agent may ever send `\proofed`. The core tools here still only read.
//!
//! [ADR-0038]: https://github.com/texyaz/yaz/blob/main/docs/adr/0038-an-agent-writes-only-marked-text.md

use std::sync::Arc;

use serde_json::{Value, json};
use tauri::{Emitter, Manager};
use yaz_mcp::Tool;

use crate::commands::{self, CommandError, Result};
use crate::mcp::{McpState, McpStatus, OpenProject, PluginTool};

/// Start the server and report where it landed.
///
/// Off until asked, always. An editor that can be driven by anything on the
/// machine is not a default anybody chose
/// ([ADR-0022](https://github.com/texyaz/yaz/blob/main/docs/adr/0022-mcp-and-tool-declaration.md)).
#[tauri::command]
pub async fn mcp_start<R: tauri::Runtime>(
    port: Option<u16>,
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, McpState>,
) -> Result<McpStatus> {
    install_core_tools(&state, &app).await;
    state
        .start(port.unwrap_or(0), env!("CARGO_PKG_VERSION").to_owned())
        .await
}

/// Stop answering.
#[tauri::command]
pub async fn mcp_stop(state: tauri::State<'_, McpState>) -> Result<McpStatus> {
    Ok(state.stop().await)
}

/// Whether it is running, where, and with what token.
#[tauri::command]
pub async fn mcp_status(state: tauri::State<'_, McpState>) -> Result<McpStatus> {
    Ok(state.status().await)
}

/// Allow or forbid an agent to call tools that change the document.
///
/// Only the window calls this, from a button the author presses (ADR-0038);
/// there is no tool for it, so an agent cannot grant itself the permission.
#[tauri::command]
pub async fn mcp_set_write_allowed(
    allowed: bool,
    state: tauri::State<'_, McpState>,
) -> Result<McpStatus> {
    state.set_write_allowed(allowed);
    Ok(state.status().await)
}

/// Write the open project's `.mcp.json`, so an agent started in the paper's
/// folder finds this yaz by itself (ADR-0038).
///
/// The file carries the token, so it is written owner-only, kept out of git
/// through `.git/info/exclude`, and removed again by
/// [`mcp_forget_client_config`]. An existing `.mcp.json` keeps its other
/// servers; only the `yaz` entry is ours. Takes no path: the project is the
/// one the window has open, as for every MCP command.
#[tauri::command]
pub async fn mcp_write_client_config(
    state: tauri::State<'_, McpState>,
    project: tauri::State<'_, OpenProject>,
) -> Result<String> {
    let root = project
        .root()
        .ok_or_else(|| CommandError::new("error-mcp-no-project", "no project is open"))?;
    let status = state.status().await;
    let (Some(address), Some(token)) = (status.address, status.token) else {
        return Err(CommandError::new(
            "error-mcp-not-running",
            "the server is not running",
        ));
    };
    let root = std::path::PathBuf::from(root);
    let file = root.join(".mcp.json");
    let mut config: Value = std::fs::read_to_string(&file)
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .filter(Value::is_object)
        .unwrap_or_else(|| json!({}));
    let servers = config
        .as_object_mut()
        .expect("checked to be an object")
        .entry("mcpServers")
        .or_insert_with(|| json!({}));
    if !servers.is_object() {
        *servers = json!({});
    }
    servers["yaz"] = json!({
        "type": "http",
        "url": format!("http://{address}/"),
        "headers": { "Authorization": format!("Bearer {token}") },
    });
    // The channel that brings the author's notes into the session
    // (ADR-0042), when the program is there to start.
    if let Some(channel) = channel_command() {
        servers["yaz-notes"] = json!({
            "type": "stdio",
            "command": channel,
            "args": [],
            "env": {
                "YAZ_MCP_URL": format!("http://{address}/"),
                "YAZ_MCP_TOKEN": token,
            },
        });
    }
    let text = serde_json::to_string_pretty(&config).map_err(io_error)?;
    write_private(&file, &text).map_err(io_error)?;
    exclude_from_git(&root, ".mcp.json");
    Ok(file.to_string_lossy().into_owned())
}

/// Take the `yaz` entry out of the project's `.mcp.json` again, and the file
/// with it when nothing else was in it.
#[tauri::command]
pub async fn mcp_forget_client_config(project: tauri::State<'_, OpenProject>) -> Result<()> {
    let Some(root) = project.root() else {
        return Ok(());
    };
    let file = std::path::PathBuf::from(root).join(".mcp.json");
    let Some(mut config) = std::fs::read_to_string(&file)
        .ok()
        .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    else {
        return Ok(());
    };
    let emptied = match config.get_mut("mcpServers").and_then(Value::as_object_mut) {
        Some(servers) => {
            servers.remove("yaz");
            servers.remove("yaz-notes");
            servers.is_empty()
        }
        None => return Ok(()),
    };
    if emptied && config.as_object().is_some_and(|object| object.len() == 1) {
        std::fs::remove_file(&file).map_err(io_error)?;
    } else {
        let text = serde_json::to_string_pretty(&config).map_err(io_error)?;
        write_private(&file, &text).map_err(io_error)?;
    }
    Ok(())
}

fn write_private(file: &std::path::Path, text: &str) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut handle = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(file)?;
        handle.write_all(text.as_bytes())?;
        // An existing file keeps its old mode through `open`; narrow it too.
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o600))
    }
    #[cfg(not(unix))]
    {
        std::fs::write(file, text)
    }
}

/// Add `entry` to the repository's local ignore list, if it is a repository.
///
/// `.git/info/exclude` rather than `.gitignore`: it is never committed, so
/// the paper's history does not learn that yaz exists, and a token can never
/// be committed by accident.
/// Where `yaz-channel` is, as the agent's machine sees it.
///
/// `YAZ_CHANNEL_COMMAND` first: a sandboxed server sees its own binary at a
/// path the agent outside does not. Otherwise beside this executable.
fn channel_command() -> Option<String> {
    if let Ok(command) = std::env::var("YAZ_CHANNEL_COMMAND") {
        if !command.is_empty() {
            return Some(command);
        }
    }
    let name = if cfg!(windows) {
        "yaz-channel.exe"
    } else {
        "yaz-channel"
    };
    let beside = std::env::current_exe().ok()?.parent()?.join(name);
    beside
        .is_file()
        .then(|| beside.to_string_lossy().into_owned())
}

pub(crate) fn exclude_from_git(root: &std::path::Path, entry: &str) {
    let info = root.join(".git").join("info");
    if !info.is_dir() {
        return;
    }
    let exclude = info.join("exclude");
    let current = std::fs::read_to_string(&exclude).unwrap_or_default();
    if current.lines().any(|line| line.trim() == entry) {
        return;
    }
    let separator = if current.is_empty() || current.ends_with('\n') {
        ""
    } else {
        "\n"
    };
    let _ = std::fs::write(&exclude, format!("{current}{separator}{entry}\n"));
}

fn io_error(error: impl std::fmt::Display) -> CommandError {
    CommandError::new("error-mcp-client-config", error.to_string())
}

/// Tell the server which project the window has open.
///
/// The frontend owns that fact, so it is told rather than guessed at. Without
/// it every core tool would have to take a root as an argument, which would
/// mean an agent could point them anywhere on the disk.
#[tauri::command]
pub async fn mcp_set_project(
    root: Option<String>,
    state: tauri::State<'_, OpenProject>,
) -> Result<()> {
    state.set(root);
    Ok(())
}

/// Replace the tools a plugin provides.
///
/// Called by the frontend once a plugin has loaded and registered them.
///
/// **Anything the manifest did not declare is dropped here.** The runtime
/// refuses it too, at the call site where a plugin author will see it, but
/// that copy is a courtesy: the webview is not the boundary (ADR-0006) and the
/// manifest is on this side. Without this check `provides.tools` would be a
/// comment, and a registry reading manifests could not answer "what does this
/// plugin add to yaz?" without running it (ADR-0022).
#[tauri::command]
pub async fn mcp_set_plugin_tools<R: tauri::Runtime>(
    plugin_id: String,
    tools: Vec<PluginTool>,
    app: tauri::AppHandle<R>,
    state: tauri::State<'_, McpState>,
    host: tauri::State<'_, crate::plugin_host::PluginHost>,
) -> Result<McpStatus> {
    let handle = app.clone();

    let mut declared = Vec::new();
    for mut tool in tools {
        if host.declares_tool(&plugin_id, &tool.name).await {
            // From the manifest, never from the webview's own report.
            tool.writes = host.tool_writes(&plugin_id, &tool.name).await;
            declared.push(tool);
        } else {
            tracing::warn!(
                plugin = %plugin_id,
                tool = %tool.name,
                "refused a tool the manifest does not declare"
            );
        }
    }
    let tools = declared;

    state
        .set_plugin_tools(&plugin_id, tools, move |owner, name, arguments| {
            let handle = handle.clone();
            let (sender, receiver) = tokio::sync::oneshot::channel();

            // The state is looked up inside the task rather than captured, so
            // this closure borrows nothing that has to outlive the command.
            tauri::async_runtime::spawn(async move {
                let state = handle.state::<McpState>();
                let (id, reply) = state.expect_reply().await;

                let crossed = handle.emit(
                    "mcp://invoke",
                    json!({
                        "id": id,
                        "pluginId": owner,
                        "tool": name,
                        "arguments": arguments,
                    }),
                );

                if crossed.is_err() {
                    state.forget(&id).await;
                    let _ = sender.send(Err("the window is not there".to_owned()));
                    return;
                }

                let _ = sender.send(match reply.await {
                    Ok(result) => result,
                    Err(_) => Err("the plugin went away mid-call".to_owned()),
                });
            });

            receiver
        })
        .await;

    Ok(state.status().await)
}

/// A plugin's answer, on its way back to the waiting agent.
#[tauri::command]
pub async fn mcp_tool_result(
    id: String,
    result: Option<Value>,
    error: Option<String>,
    state: tauri::State<'_, McpState>,
) -> Result<()> {
    let outcome = match (result, error) {
        (_, Some(message)) => Err(message),
        (Some(value), None) => Ok(value),
        (None, None) => Ok(Value::Null),
    };
    state.deliver(&id, outcome).await;
    Ok(())
}

/// Withdraw a plugin's tools, because it has been disabled or reloaded.
#[tauri::command]
pub async fn mcp_drop_plugin_tools(
    plugin_id: String,
    state: tauri::State<'_, McpState>,
) -> Result<McpStatus> {
    state.drop_plugin_tools(&plugin_id).await;
    Ok(state.status().await)
}

/// The application's own tools.
///
/// Registered when the server starts rather than at boot, so a yaz that never
/// switches MCP on never builds them.
async fn install_core_tools<R: tauri::Runtime>(state: &McpState, app: &tauri::AppHandle<R>) {
    let registry = state.registry();
    let mut registry = registry.write().await;

    let handle = app.clone();
    registry.insert(Tool::new(
        "project_info",
        "What project is open: its root, its entry document, and its files.",
        json!({ "type": "object", "properties": {} }),
        Arc::new(move |_| {
            let handle = handle.clone();
            Box::pin(async move {
                let root = open_root(&handle)?;
                let info = commands::open_project(root).map_err(describe)?;
                serde_json::to_value(info).map_err(|error| error.to_string())
            })
        }),
    ));

    let handle = app.clone();
    registry.insert(Tool::new(
        "read_file",
        "Read a file from the open project, by its path relative to the project root.",
        json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Relative to the project root."
                }
            },
            "required": ["path"]
        }),
        Arc::new(move |arguments| {
            let handle = handle.clone();
            Box::pin(async move {
                let path = arguments
                    .get("path")
                    .and_then(Value::as_str)
                    .ok_or_else(|| "a path is required".to_owned())?
                    .to_owned();
                let root = open_root(&handle)?;
                // Scoped in `read_file` itself, which refuses anything outside
                // the root — so an agent asking for `../../.ssh/id_rsa` gets
                // the same refusal a plugin would.
                // The text as a JSON string, because a tool result is
                // content an agent reads rather than a structure it walks.
                commands::read_file(root, path)
                    .map(Value::String)
                    .map_err(describe)
            })
        }),
    ));

    crate::agent_commands::install_agent_tools(&mut registry, app);

    let handle = app.clone();
    registry.insert(Tool::new(
        "compile",
        "Compile the open project, and report whether it succeeded with any diagnostics.",
        json!({ "type": "object", "properties": {} }),
        Arc::new(move |_| {
            let handle = handle.clone();
            Box::pin(async move {
                let root = open_root(&handle)?;
                let locks = handle.state::<yaz_core::project::FolderLocks>();
                let outcome =
                    commands::compile(&locks, root, &commands::build_engine).map_err(describe)?;
                serde_json::to_value(outcome).map_err(|error| error.to_string())
            })
        }),
    ));
}

/// The open project's root, or a message saying there is none.
pub(crate) fn open_root<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> std::result::Result<String, String> {
    app.try_state::<OpenProject>()
        .and_then(|state| state.root())
        .ok_or_else(|| "no project is open in yaz".to_owned())
}

/// A command error, as a sentence an agent can act on.
fn describe(error: CommandError) -> String {
    format!("{error:?}")
}
