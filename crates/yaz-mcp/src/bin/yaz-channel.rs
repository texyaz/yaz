//! `yaz-channel`: lets yaz speak into a Claude Code session ([ADR-0042]).
//!
//! Claude Code starts this as an MCP server over stdio, from the paper's
//! `.mcp.json`. It declares itself a **channel**, asks yaz's MCP server for
//! notes waiting for the agent, and hands each one to the session as a
//! `notifications/claude/channel` message. It has no tools: the agent answers
//! through yaz's own MCP server, which it reaches as the `yaz` entry.
//!
//! Where yaz is comes from the environment yaz wrote into `.mcp.json`:
//! `YAZ_MCP_URL` (`http://127.0.0.1:PORT/`) and `YAZ_MCP_TOKEN`.
//!
//! [ADR-0042]: https://github.com/texyaz/yaz/blob/main/docs/adr/0042-notes-for-the-agent-beside-the-paper.md

use std::io::{BufRead, Read, Write};
use std::net::TcpStream;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

/// The protocol revision answered with. The channel listener is registered
/// for servers on the earlier handshake, so this is not the newest one.
const PROTOCOL: &str = "2025-06-18";

const INSTRUCTIONS: &str = "Messages from this channel are notes the author wrote for you in yaz, \
the LaTeX editor, while reading the paper. Each names a note id, the file and line, the exact \
source text it is about, and what the author wants. Work through them with the `yaz` MCP server: \
`list_agent_notes` for the details, `suggest_change` to propose an edit (the author accepts or \
rejects it in yaz; never edit the .tex files directly for a note), and `answer_note` to say what \
you did or why not. Never write \\proofed.";

fn main() {
    let url = std::env::var("YAZ_MCP_URL").unwrap_or_default();
    let token = std::env::var("YAZ_MCP_TOKEN").unwrap_or_default();
    let out = Arc::new(Mutex::new(std::io::stdout()));

    let listening = Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let out = Arc::clone(&out);
        let listening = Arc::clone(&listening);
        std::thread::spawn(move || poll(&url, &token, &out, &listening));
    }

    let stdin = std::io::stdin();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let Ok(request) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let Some(id) = request.get("id").cloned() else {
            // A notification. `initialized` is the one that matters: only
            // after it may messages be sent.
            if request.get("method").and_then(Value::as_str) == Some("notifications/initialized") {
                listening.store(true, std::sync::atomic::Ordering::SeqCst);
            }
            continue;
        };
        let method = request.get("method").and_then(Value::as_str).unwrap_or("");
        let result = match method {
            "initialize" => Some(json!({
                "protocolVersion": PROTOCOL,
                "capabilities": { "experimental": { "claude/channel": {} } },
                "serverInfo": { "name": "yaz-channel", "version": env!("CARGO_PKG_VERSION") },
                "instructions": INSTRUCTIONS,
            })),
            "ping" => Some(json!({})),
            "tools/list" => Some(json!({ "tools": [] })),
            "resources/list" => Some(json!({ "resources": [] })),
            "prompts/list" => Some(json!({ "prompts": [] })),
            _ => None,
        };
        let reply = match result {
            Some(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            None => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32601, "message": format!("yaz-channel does not answer {method}") },
            }),
        };
        send(&out, &reply);
    }
}

fn send(out: &Mutex<std::io::Stdout>, message: &Value) {
    if let Ok(mut out) = out.lock() {
        let _ = writeln!(out, "{message}");
        let _ = out.flush();
    }
}

/// Ask yaz for waiting messages, forever, and pass each on.
fn poll(
    url: &str,
    token: &str,
    out: &Mutex<std::io::Stdout>,
    listening: &std::sync::atomic::AtomicBool,
) {
    let Some(address) = url
        .strip_prefix("http://")
        .map(|rest| rest.trim_end_matches('/').to_owned())
    else {
        return;
    };
    loop {
        if !listening.load(std::sync::atomic::Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(200));
            continue;
        }
        match ask(&address, token) {
            Ok(messages) => {
                for message in messages {
                    let content = message.get("content").and_then(Value::as_str).unwrap_or("");
                    if content.is_empty() {
                        continue;
                    }
                    let meta = message.get("meta").cloned().unwrap_or_else(|| json!({}));
                    send(
                        out,
                        &json!({
                            "jsonrpc": "2.0",
                            "method": "notifications/claude/channel",
                            "params": { "content": content, "meta": meta },
                        }),
                    );
                }
            }
            // yaz closed, restarted or not yet connected: try again shortly.
            Err(_) => std::thread::sleep(Duration::from_secs(5)),
        }
    }
}

/// One long poll: a JSON-RPC request over a fresh connection.
fn ask(address: &str, token: &str) -> std::io::Result<Vec<Value>> {
    let mut stream = TcpStream::connect(address)?;
    stream.set_read_timeout(Some(Duration::from_secs(40)))?;
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "yaz/next_messages" }).to_string();
    write!(
        stream,
        "POST / HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )?;
    let mut answer = Vec::new();
    stream.read_to_end(&mut answer)?;
    let text = String::from_utf8_lossy(&answer);
    let Some((head, body)) = text.split_once("\r\n\r\n") else {
        return Err(std::io::Error::other("no answer"));
    };
    if !head.starts_with("HTTP/1.1 200") {
        return Err(std::io::Error::other(
            head.lines().next().unwrap_or("").to_owned(),
        ));
    }
    let value: Value = serde_json::from_str(body).map_err(std::io::Error::other)?;
    Ok(value
        .pointer("/result/messages")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default())
}
