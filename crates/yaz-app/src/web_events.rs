//! What Rust emits, carried to a page (ADR-0041).
//!
//! `GET /api/events`, a stream of server-sent events. On the desktop an event
//! reaches the window through Tauri; the mock runtime has no window, so this
//! listens for the events yaz emits and writes each one down the stream as
//! one `data:` line of JSON, `{"event": <name>, "payload": <payload>}`.
//!
//! The route is behind the same checks as `/api/invoke`: a known `Host`, the
//! session when sign-in is on, and the marker header — the page reads it with
//! `fetch`, not `EventSource`, precisely so that it can send that header.
//!
//! # One page, not every page
//!
//! The one event yaz emits is a request: an agent calling a plugin's tool,
//! which one window answers. With several pages open, sending it to all of
//! them would run the tool once per page, so an event goes to **the page that
//! connected last** and is still there — the one somebody opened most
//! recently, which is what "the window" means when there are several.

use std::convert::Infallible;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use axum::body::Body;
use axum::extract::State;
use axum::http::{HeaderMap, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use tauri::Listener;
use tokio::sync::mpsc;

use super::Shared;

/// The events forwarded to a page. Everything yaz emits.
pub const FORWARDED: &[&str] = &["mcp://invoke", "agent://suggest", "agent-notes://changed"];

/// How often an idle stream says it is still there, so that a proxy between
/// the page and this server does not close it for silence.
const KEEP_ALIVE: Duration = Duration::from_secs(20);

/// The pages listening, oldest first.
#[derive(Clone, Default)]
pub struct Events {
    pages: Arc<Mutex<Vec<mpsc::UnboundedSender<String>>>>,
}

impl Events {
    /// Listen for every forwarded event the application emits.
    pub fn forward<R: tauri::Runtime>(&self, app: &tauri::App<R>) {
        for &name in FORWARDED {
            let events = self.clone();
            app.listen_any(name, move |event| {
                let payload: Value = serde_json::from_str(event.payload()).unwrap_or(Value::Null);
                events.send(name, payload);
            });
        }
    }

    /// Hand one event to the newest page still listening. Whether one was.
    pub fn send(&self, name: &str, payload: Value) -> bool {
        let frame = format!("data: {}\n\n", json!({ "event": name, "payload": payload }));
        let mut pages = self.pages.lock().unwrap_or_else(PoisonError::into_inner);
        while let Some(page) = pages.last() {
            if page.send(frame.clone()).is_ok() {
                return true;
            }
            // Gone: its stream was dropped when the page went away.
            pages.pop();
        }
        tracing::warn!(event = name, "an event was emitted with no page to take it");
        false
    }

    /// A new page, which from now on is the one that gets events.
    fn join(&self) -> mpsc::UnboundedReceiver<String> {
        let (sender, receiver) = mpsc::unbounded_channel();
        let mut pages = self.pages.lock().unwrap_or_else(PoisonError::into_inner);
        pages.retain(|page| !page.is_closed());
        pages.push(sender);
        receiver
    }
}

/// Open a stream of events.
pub async fn stream(State(shared): State<Arc<Shared>>, headers: HeaderMap) -> Response {
    let receiver = shared.events.join();
    // With sign-in, the request got here because its session was good. It is
    // asked again at every keep-alive, so that signing out ends the stream.
    let session = shared
        .sign_in
        .as_ref()
        .and_then(|_| super::sign_in::session_in(&headers));
    let still = move || match (&shared.sign_in, &session) {
        (Some(sign_in), Some(id)) => sign_in.still_signed_in(id),
        (Some(_), None) => false,
        (None, _) => true,
    };

    // The first frame is a comment, so that the page knows it is connected
    // before anything happens.
    let state = (receiver, true, still);
    let frames = futures_util::stream::unfold(state, |(mut receiver, first, still)| async move {
        if first {
            return Some((
                Ok::<_, Infallible>(": connected\n\n".to_owned()),
                (receiver, false, still),
            ));
        }
        tokio::select! {
            frame = receiver.recv() => frame.map(|frame| (Ok(frame), (receiver, false, still))),
            () = tokio::time::sleep(KEEP_ALIVE) => {
                if still() {
                    Some((Ok(": still here\n\n".to_owned()), (receiver, false, still)))
                } else {
                    None
                }
            }
        }
    });

    (
        [
            (header::CONTENT_TYPE, "text/event-stream"),
            (header::CACHE_CONTROL, "no-cache"),
        ],
        Body::from_stream(frames),
    )
        .into_response()
}
