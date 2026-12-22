//! Notes for the agent and the agent's answers ([ADR-0042]).
//!
//! The notes are kept by `yaz_core::agent_notes`; this is the wiring: the
//! window's commands, the message for the agent's channel, and the three core
//! MCP tools the agent answers with.
//!
//! [ADR-0042]: https://github.com/texyaz/yaz/blob/main/docs/adr/0042-notes-for-the-agent-beside-the-paper.md

use std::sync::Arc;

use camino::Utf8PathBuf;
use serde_json::{Value, json};
use tauri::{Emitter, Manager};
use yaz_core::agent_notes::{self, AgentNotes, Delivery, NewNote, Note, Status};
use yaz_mcp::Tool;

use crate::commands::Result;
use crate::mcp::McpState;
use crate::mcp_commands::{exclude_from_git, open_root};

/// How long the window has to put an agent's suggestion into the buffer.
const SUGGEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

fn now() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default()
}

/// Hand notes to the agent's channel as one task.
fn deliver(state: &McpState, notes: &[Note]) {
    if notes.is_empty() {
        return;
    }
    let ids: Vec<&str> = notes.iter().map(|note| note.id.as_str()).collect();
    state.tell_agent(json!({
        "content": agent_notes::as_task(notes),
        "meta": { "notes": ids.join(",") },
    }));
}

fn keep_out_of_git(root: &Utf8PathBuf) {
    exclude_from_git(root.as_std_path(), agent_notes::FILE);
}

/// The project's notes and how they are delivered.
#[tauri::command]
pub fn agent_notes(root: String) -> Result<AgentNotes> {
    Ok(AgentNotes::load(&Utf8PathBuf::from(root))?)
}

/// Write a note; sent at once when delivery is direct.
#[tauri::command]
pub fn agent_note_add(
    root: String,
    note: NewNote,
    state: tauri::State<'_, McpState>,
) -> Result<AgentNotes> {
    let root = Utf8PathBuf::from(root);
    keep_out_of_git(&root);
    let (added, notes) = AgentNotes::update(&root, |notes| {
        let added = notes.add(note, now());
        (added, notes.clone())
    })?;
    if added.status == Status::Sent {
        deliver(&state, &[added]);
    }
    Ok(notes)
}

/// Send every waiting note, together.
#[tauri::command]
pub fn agent_notes_send(root: String, state: tauri::State<'_, McpState>) -> Result<AgentNotes> {
    let root = Utf8PathBuf::from(root);
    let (sent, notes) = AgentNotes::update(&root, |notes| (notes.send_waiting(), notes.clone()))?;
    deliver(&state, &sent);
    Ok(notes)
}

/// Directly or collected. Switching to direct sends what was waiting.
#[tauri::command]
pub fn agent_notes_delivery(
    root: String,
    delivery: Delivery,
    state: tauri::State<'_, McpState>,
) -> Result<AgentNotes> {
    let root = Utf8PathBuf::from(root);
    let (sent, notes) = AgentNotes::update(&root, |notes| {
        notes.delivery = delivery;
        let sent = if delivery == Delivery::Direct {
            notes.send_waiting()
        } else {
            Vec::new()
        };
        (sent, notes.clone())
    })?;
    deliver(&state, &sent);
    Ok(notes)
}

/// Mark a note done, or open it again, or change what it asks.
#[tauri::command]
pub fn agent_note_set(
    root: String,
    id: String,
    status: Option<Status>,
    text: Option<String>,
) -> Result<AgentNotes> {
    let root = Utf8PathBuf::from(root);
    Ok(AgentNotes::update(&root, |notes| {
        if let Some(note) = notes.get_mut(&id) {
            if let Some(status) = status {
                note.status = status;
            }
            if let Some(text) = text {
                note.text = text;
            }
        }
        notes.clone()
    })?)
}

/// Take a note away.
#[tauri::command]
pub fn agent_note_remove(root: String, id: String) -> Result<AgentNotes> {
    let root = Utf8PathBuf::from(root);
    Ok(AgentNotes::update(&root, |notes| {
        notes.notes.retain(|note| note.id != id);
        notes.clone()
    })?)
}

/// The agent's side: three tools on yaz's own MCP server.
pub(crate) fn install_agent_tools<R: tauri::Runtime>(
    registry: &mut yaz_mcp::Registry,
    app: &tauri::AppHandle<R>,
) {
    let handle = app.clone();
    registry.insert(Tool::new(
        "list_agent_notes",
        "The notes the author wrote for you in yaz and has sent: id, file, line, the exact source \
         text each is about (quote, with a little text before and after), what the author wants, \
         and any answer you gave. Answer each with suggest_change and answer_note.",
        json!({ "type": "object", "properties": {} }),
        Arc::new(move |_| {
            let handle = handle.clone();
            Box::pin(async move {
                let root = open_root(&handle)?;
                let notes =
                    AgentNotes::load(&Utf8PathBuf::from(root)).map_err(|e| e.to_string())?;
                serde_json::to_value(notes.open()).map_err(|error| error.to_string())
            })
        }),
    ));

    let handle = app.clone();
    registry.insert(Tool::new(
        "answer_note",
        "Answer a note the author wrote for you: say briefly what you changed (as suggestions) or \
         why you did not. Marks the note done unless done is false.",
        json!({
            "type": "object",
            "properties": {
                "id": { "type": "string", "description": "The note's id." },
                "answer": { "type": "string" },
                "done": { "type": "boolean", "description": "Default true." }
            },
            "required": ["id", "answer"]
        }),
        Arc::new(move |arguments| {
            let handle = handle.clone();
            Box::pin(async move {
                crate::mcp::refuse_for_agents(&arguments, false, true)?;
                let id = arguments
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned();
                let answer = arguments
                    .get("answer")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned();
                let done = arguments
                    .get("done")
                    .and_then(Value::as_bool)
                    .unwrap_or(true);
                let root = Utf8PathBuf::from(open_root(&handle)?);
                let found = AgentNotes::update(&root, |notes| match notes.get_mut(&id) {
                    Some(note) => {
                        note.answer = Some(answer);
                        note.status = if done { Status::Done } else { Status::Answered };
                        true
                    }
                    None => false,
                })
                .map_err(|error| error.to_string())?;
                if !found {
                    return Err(format!("no note with id {id}"));
                }
                let _ = handle.emit("agent-notes://changed", json!({}));
                Ok(json!("answered"))
            })
        }),
    ));

    let handle = app.clone();
    registry.insert(Tool::new(
        "suggest_change",
        "Propose an edit to the paper as a tracked suggestion the author accepts or rejects in \
         yaz: `find` is exact source text that occurs once in the file (include enough words), \
         `replace` what it should become (empty to delete). yaz writes it as \
         \\replaced[id=AI]{new}{old}, \\added or \\deleted. Do not put \\ai or review marks in \
         `replace`. Needs writing allowed in yaz.",
        json!({
            "type": "object",
            "properties": {
                "find": { "type": "string" },
                "replace": { "type": "string" },
                "file": { "type": "string", "description": "Relative to the root; the note's file if omitted." },
                "note_id": { "type": "string", "description": "The note this answers, if any." }
            },
            "required": ["find", "replace"]
        }),
        Arc::new(move |arguments| {
            let handle = handle.clone();
            Box::pin(async move {
                let state = handle.state::<McpState>();
                crate::mcp::refuse_for_agents(&arguments, true, state.write_allowed())?;
                let (id, reply) = state.expect_reply().await;
                if handle
                    .emit("agent://suggest", json!({ "id": id, "arguments": arguments }))
                    .is_err()
                {
                    state.forget(&id).await;
                    return Err("the yaz window is not there".to_owned());
                }
                match tokio::time::timeout(SUGGEST_TIMEOUT, reply).await {
                    Ok(Ok(result)) => result,
                    Ok(Err(_)) => Err("the window went away mid-call".to_owned()),
                    Err(_) => Err("the yaz window did not answer in time".to_owned()),
                }
            })
        }),
    ));
}
