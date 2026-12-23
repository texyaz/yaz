//! Messages waiting for the agent ([ADR-0042]).
//!
//! MCP lets an agent ask; it gives the editor no way to speak first. Claude
//! Code's channels do, through a small stdio program (`yaz-channel`) the agent
//! starts, which asks this server for what is waiting and holds the question
//! open until there is something — a long poll, so nothing has to be pushed
//! through a connection this hand-written server never keeps.
//!
//! [ADR-0042]: https://github.com/texyaz/yaz/blob/main/docs/adr/0042-notes-for-the-agent-beside-the-paper.md

use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::Value;
use tokio::sync::Notify;

/// How many messages are kept for an agent that is not listening. The oldest
/// go first; an agent that comes back reads the notes themselves anyway.
const KEEP: usize = 50;

/// How recently the channel must have asked to count as listening.
const LISTENING: Duration = Duration::from_secs(45);

/// What waits for the agent.
#[derive(Debug, Default)]
pub struct Outbox {
    waiting: Mutex<VecDeque<Value>>,
    arrived: Notify,
    asked: Mutex<Option<Instant>>,
}

impl Outbox {
    /// Leave a message for the agent.
    pub fn put(&self, message: Value) {
        if let Ok(mut waiting) = self.waiting.lock() {
            waiting.push_back(message);
            while waiting.len() > KEEP {
                waiting.pop_front();
            }
        }
        self.arrived.notify_waiters();
    }

    /// Everything waiting, or — if nothing is — whatever arrives within
    /// `patience`. Empty when nothing came.
    pub async fn take(&self, patience: Duration) -> Vec<Value> {
        self.mark_asked();
        let deadline = tokio::time::Instant::now() + patience;
        loop {
            // Registered before looking, so a message put between the look
            // and the wait still wakes it.
            let arrived = self.arrived.notified();
            let taken: Vec<Value> = self
                .waiting
                .lock()
                .map(|mut waiting| waiting.drain(..).collect())
                .unwrap_or_default();
            if !taken.is_empty() {
                return taken;
            }
            if tokio::time::timeout_at(deadline, arrived).await.is_err() {
                self.mark_asked();
                return Vec::new();
            }
        }
    }

    /// Whether a channel has asked recently: somebody is listening.
    pub fn listening(&self) -> bool {
        self.asked
            .lock()
            .ok()
            .and_then(|asked| *asked)
            .is_some_and(|at| at.elapsed() < LISTENING)
    }

    fn mark_asked(&self) {
        if let Ok(mut asked) = self.asked.lock() {
            *asked = Some(Instant::now());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Arc;

    #[tokio::test]
    async fn a_waiting_question_is_answered_when_a_message_arrives() {
        let outbox = Arc::new(Outbox::default());
        let asking = Arc::clone(&outbox);
        let answer = tokio::spawn(async move { asking.take(Duration::from_secs(5)).await });
        tokio::time::sleep(Duration::from_millis(50)).await;
        assert!(outbox.listening());
        outbox.put(json!({ "content": "shorter" }));
        let got = answer.await.expect("it answers");
        assert_eq!(got, vec![json!({ "content": "shorter" })]);
    }

    #[tokio::test]
    async fn nothing_waiting_is_an_empty_answer_in_time() {
        let outbox = Outbox::default();
        assert!(!outbox.listening());
        assert!(outbox.take(Duration::from_millis(30)).await.is_empty());
    }
}
