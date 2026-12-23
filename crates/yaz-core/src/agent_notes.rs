//! Notes for the agent, kept beside the paper ([ADR-0042]).
//!
//! `.yaz/agent-notes.json` in the project: never in the source, never in the
//! PDF, kept out of Git by the caller. A note is anchored by the exact source
//! text it is about and a little context, the way a web annotation is, and
//! found again by that text; the line is only a hint.
//!
//! [ADR-0042]: https://github.com/texyaz/yaz/blob/main/docs/adr/0042-notes-for-the-agent-beside-the-paper.md

use std::sync::{Mutex, PoisonError};

use camino::{Utf8Path, Utf8PathBuf};
use serde::{Deserialize, Serialize};

use crate::{Error, Result};

/// Where the notes are kept, relative to the project root.
pub const FILE: &str = ".yaz/agent-notes.json";

/// How notes reach the agent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Delivery {
    /// Each note as soon as it is written.
    Direct,
    /// Notes wait until the author sends them together.
    #[default]
    Collected,
}

/// Where a note is in its life.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Written, not yet sent.
    #[default]
    Waiting,
    /// Sent to the agent.
    Sent,
    /// The agent answered.
    Answered,
    /// Finished: by the agent or the author.
    Done,
}

/// One note.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Note {
    /// Stable, for the agent to answer by.
    pub id: String,
    /// The file it is about, relative to the root; none for a note about the
    /// paper as a whole.
    pub file: Option<String>,
    /// The exact source text it is about.
    pub quote: String,
    /// Up to 32 characters before the quote, to tell repeats apart.
    pub prefix: String,
    /// Up to 32 characters after it.
    pub suffix: String,
    /// One-based line the quote started on when written. A hint only.
    pub line: Option<u32>,
    /// What the author wants.
    pub text: String,
    /// Who wrote it, when the server knows.
    pub author: Option<String>,
    /// Seconds since the epoch.
    pub created: u64,
    /// Where it is.
    pub status: Status,
    /// What the agent said.
    pub answer: Option<String>,
}

/// The file's whole content.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AgentNotes {
    /// Directly or collected.
    pub delivery: Delivery,
    /// Oldest first.
    pub notes: Vec<Note>,
}

/// What the author writes; the rest is filled in.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct NewNote {
    /// See [`Note::file`].
    pub file: Option<String>,
    /// See [`Note::quote`].
    pub quote: String,
    /// See [`Note::prefix`].
    pub prefix: String,
    /// See [`Note::suffix`].
    pub suffix: String,
    /// See [`Note::line`].
    pub line: Option<u32>,
    /// See [`Note::text`].
    pub text: String,
    /// See [`Note::author`].
    pub author: Option<String>,
}

impl AgentNotes {
    /// Read the notes of a project; none when there is no file yet.
    pub fn load(root: &Utf8Path) -> Result<Self> {
        let path = root.join(FILE);
        match std::fs::read_to_string(&path) {
            Ok(text) if text.trim().is_empty() => Ok(Self::default()),
            Ok(text) => serde_json::from_str(&text).map_err(|error| Error::Io {
                path: path.clone(),
                source: std::io::Error::new(std::io::ErrorKind::InvalidData, error.to_string()),
            }),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(source) => Err(Error::Io { path, source }),
        }
    }

    /// Write them back, whole, by renaming a finished file over the old one.
    pub fn save(&self, root: &Utf8Path) -> Result<()> {
        let path = root.join(FILE);
        let io = |path: &Utf8PathBuf, source| Error::Io {
            path: path.clone(),
            source,
        };
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder).map_err(|source| io(&path, source))?;
        }
        let text = serde_json::to_string_pretty(self).map_err(|error| {
            io(
                &path,
                std::io::Error::new(std::io::ErrorKind::InvalidData, error.to_string()),
            )
        })?;
        let partial = root.join(format!("{FILE}.{}.partial", std::process::id()));
        std::fs::write(&partial, text).map_err(|source| io(&path, source))?;
        std::fs::rename(&partial, &path).map_err(|source| {
            let _ = std::fs::remove_file(&partial);
            io(&path, source)
        })
    }

    /// Read, change and write back with no other change in between. The
    /// author and the agent both change notes, from different threads.
    pub fn update<T>(root: &Utf8Path, change: impl FnOnce(&mut Self) -> T) -> Result<T> {
        static WRITING: Mutex<()> = Mutex::new(());
        let _held = WRITING.lock().unwrap_or_else(PoisonError::into_inner);
        let mut notes = Self::load(root)?;
        let answer = change(&mut notes);
        notes.save(root)?;
        Ok(answer)
    }

    /// Add a note, sent at once when delivery is direct. Returns it.
    pub fn add(&mut self, new: NewNote, now: u64) -> Note {
        let mut number = self.notes.len() + 1;
        let mut id = format!("n{now:x}-{number}");
        while self.notes.iter().any(|note| note.id == id) {
            number += 1;
            id = format!("n{now:x}-{number}");
        }
        let note = Note {
            id,
            file: new.file.filter(|file| !file.is_empty()),
            quote: new.quote,
            prefix: new.prefix,
            suffix: new.suffix,
            line: new.line,
            text: new.text.trim().to_owned(),
            author: new.author,
            created: now,
            status: match self.delivery {
                Delivery::Direct => Status::Sent,
                Delivery::Collected => Status::Waiting,
            },
            answer: None,
        };
        self.notes.push(note.clone());
        note
    }

    /// Mark every waiting note sent, and return them.
    pub fn send_waiting(&mut self) -> Vec<Note> {
        let mut sent = Vec::new();
        for note in &mut self.notes {
            if note.status == Status::Waiting {
                note.status = Status::Sent;
                sent.push(note.clone());
            }
        }
        sent
    }

    /// The note with this id.
    pub fn get_mut(&mut self, id: &str) -> Option<&mut Note> {
        self.notes.iter_mut().find(|note| note.id == id)
    }

    /// Notes the agent still has to deal with.
    pub fn open(&self) -> Vec<Note> {
        self.notes
            .iter()
            .filter(|note| matches!(note.status, Status::Sent | Status::Answered))
            .cloned()
            .collect()
    }
}

/// Notes as the agent reads them in a channel message: one task.
pub fn as_task(notes: &[Note]) -> String {
    let mut text = String::new();
    if notes.len() == 1 {
        text.push_str("A note from the author in yaz:\n");
    } else {
        text.push_str(&format!(
            "{} notes from the author in yaz, to work through together:\n",
            notes.len()
        ));
    }
    for note in notes {
        text.push_str(&format!("\n[{}] ", note.id));
        match (&note.file, note.line) {
            (Some(file), Some(line)) => text.push_str(&format!("{file}, line {line}")),
            (Some(file), None) => text.push_str(file),
            _ => text.push_str("the paper as a whole"),
        }
        if !note.quote.is_empty() {
            text.push_str(&format!("\n  about: «{}»", note.quote));
        }
        text.push_str(&format!("\n  wants: {}\n", note.text));
    }
    text.push_str(
        "\nFor each, propose the edit with suggest_change (from the yaz MCP server) and close it \
         with answer_note.",
    );
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new(text: &str) -> NewNote {
        NewNote {
            file: Some("intro.tex".into()),
            quote: "the plan".into(),
            line: Some(3),
            text: text.into(),
            ..NewNote::default()
        }
    }

    #[test]
    fn collected_notes_wait_and_direct_ones_go_at_once() {
        let mut notes = AgentNotes::default();
        assert_eq!(notes.add(new("shorter"), 1).status, Status::Waiting);
        notes.delivery = Delivery::Direct;
        assert_eq!(notes.add(new("cite"), 2).status, Status::Sent);
        let sent = notes.send_waiting();
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0].text, "shorter");
        assert_eq!(notes.open().len(), 2);
    }

    #[test]
    fn they_survive_a_round_trip_through_the_file() {
        let dir = std::env::temp_dir().join(format!("yaz-notes-{}", std::process::id()));
        let root = Utf8PathBuf::from_path_buf(dir).expect("utf-8");
        std::fs::create_dir_all(&root).expect("dir");
        let id = AgentNotes::update(&root, |notes| notes.add(new("shorter"), 7).id).expect("saved");
        let read = AgentNotes::load(&root).expect("read");
        assert_eq!(read.notes[0].id, id);
        assert_eq!(read.notes[0].quote, "the plan");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_task_names_place_quote_and_wish() {
        let mut notes = AgentNotes::default();
        let note = notes.add(new("make it shorter"), 1);
        let task = as_task(&[note]);
        assert!(task.contains("intro.tex, line 3"));
        assert!(task.contains("«the plan»"));
        assert!(task.contains("make it shorter"));
    }
}
