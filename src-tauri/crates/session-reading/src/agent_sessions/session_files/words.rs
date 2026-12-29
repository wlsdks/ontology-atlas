//! The person's latest request and the agent's closing words after it, out of the end of one session's
//! file. Read back from its end until the request is found, then onward from there, so only the first
//! read of a long session takes long.
//!
//! A line counts only by its own top-level marks: what a tool, a subagent or another session put into a
//! line stands inside its values and marks nothing.

#[cfg(test)]
mod tests;

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use memchr::{memchr, memmem, memrchr};
use serde::Deserialize;

use super::tail::{identity, open_regular};
use crate::last_words::{ANSWER_MAX_CHARS, LastWords, REQUEST_MAX_CHARS, Said};

/// How far back a request is looked for. Of 19 sessions measured on 2026-12-29 the farthest lay 44 MiB
/// before the end of its file, and 7 lay more than 8 MiB before it.
pub(crate) const LOOK_BACK_BYTES: u64 = 64 * 1024 * 1024;
const STRETCH_BYTES: usize = 1024 * 1024;

/// One session's file and what its end said.
pub(crate) struct WordsFile {
    path: PathBuf,
    identity: Option<(u64, u64)>,
    /// The start of the first line not read yet.
    read_to: u64,
    /// The file's length when it was last read whole: at the same length nothing is new.
    length: Option<u64>,
    request: Option<Said>,
    answer: Option<Said>,
}

impl WordsFile {
    pub(crate) fn of(path: &Path) -> Self {
        Self {
            path: path.to_path_buf(),
            identity: None,
            read_to: 0,
            length: None,
            request: None,
            answer: None,
        }
    }

    pub(crate) fn is_of(&self, path: &Path) -> bool {
        self.path == path
    }

    /// What the file says now; `NotRead` where it cannot be read. O(bytes since the last read).
    pub(crate) fn read(&mut self) -> LastWords {
        if self.read_on().is_none() {
            return LastWords::NotRead;
        }
        LastWords::Read {
            request: self.request.clone(),
            answer: self.answer.clone(),
        }
    }

    fn read_on(&mut self) -> Option<()> {
        let (file, meta) = open_regular(&self.path)?;
        let identity = Some(identity(&meta));
        if self.identity != identity || meta.len() < self.read_to {
            *self = Self {
                identity,
                ..Self::of(&self.path)
            };
        }
        if self.length == Some(meta.len()) {
            return Some(());
        }
        let looked_from = meta.len().saturating_sub(LOOK_BACK_BYTES);
        let mut lines = LinesBack {
            file,
            start: meta.len(),
            floor: self.read_to.max(looked_from),
            floor_is_line_start: self.read_to >= looked_from,
            held: vec![],
            lines_end: None,
        };
        let mut found = Found::default();
        while !found.is_at_request && lines.take(&mut |line| found.take(line))? {}
        if found.is_at_request || !lines.floor_is_line_start {
            // An answer before this request answered another one.
            self.request = found.request;
            self.answer = found.answer;
        } else if found.answer.is_some() {
            self.answer = found.answer;
        }
        self.read_to = lines.lines_end.unwrap_or(self.read_to);
        self.length = Some(meta.len());
        Some(())
    }
}

/// What lines taken from the newest back have said so far.
#[derive(Default)]
struct Found {
    /// The latest message of the person's was met. One with no words to show still ends the search, so no
    /// older one is ever taken for it.
    is_at_request: bool,
    request: Option<Said>,
    answer: Option<Said>,
}

impl Found {
    /// Whether the line before it is still wanted.
    fn take(&mut self, line: &[u8]) -> bool {
        match spoken(line) {
            Some((Speaker::Person, text)) => {
                self.is_at_request = true;
                self.request = Said::of(&text, REQUEST_MAX_CHARS);
            }
            Some((Speaker::Agent, text)) if self.answer.is_none() => {
                self.answer = Said::of(&text, ANSWER_MAX_CHARS);
            }
            _ => {}
        }
        !self.is_at_request
    }
}

/// The whole lines between `floor` and the end of a file, the last first.
struct LinesBack {
    file: File,
    /// Everything from here on was read.
    start: u64,
    floor: u64,
    floor_is_line_start: bool,
    /// The bytes from `start` on whose first line may begin before it.
    held: Vec<u8>,
    /// Where the last whole line ends, once one is found.
    lines_end: Option<u64>,
}

impl LinesBack {
    /// Reads one stretch back and gives its whole lines to `each` until that wants no more. `false` at
    /// the floor. A line longer than a stretch doubles the next one, so each byte is moved a few times at
    /// most.
    fn take(&mut self, each: &mut impl FnMut(&[u8]) -> bool) -> Option<bool> {
        let left = usize::try_from(self.start - self.floor).ok()?;
        let size = STRETCH_BYTES.max(self.held.len()).min(left);
        if size == 0 {
            return Some(false);
        }
        self.start -= size as u64;
        let mut stretch = vec![0; size];
        self.file.seek(SeekFrom::Start(self.start)).ok()?;
        self.file.read_exact(&mut stretch).ok()?;
        stretch.append(&mut self.held);
        self.held = stretch;
        if self.lines_end.is_none() {
            // A line still being written is left for the next read.
            let Some(last) = memrchr(b'\n', &self.held) else {
                return Some(true);
            };
            self.held.truncate(last + 1);
            self.lines_end = Some(self.start + last as u64 + 1);
        }
        let first_whole = if self.start == self.floor && self.floor_is_line_start {
            0
        } else {
            match memchr(b'\n', &self.held) {
                Some(end) => end + 1,
                None => return Some(true),
            }
        };
        let lines = self.held.split_off(first_whole);
        for line in lines.rsplit(|byte| *byte == b'\n') {
            if !each(line) {
                break;
            }
        }
        Some(true)
    }
}

enum Speaker {
    Person,
    Agent,
}

/// What a line says that the person typed, or that ends the agent's turn. Of any other line no text is
/// read out.
fn spoken(line: &[u8]) -> Option<(Speaker, String)> {
    let may_be = |mark: &[u8]| memmem::find(line, mark).is_some();
    if !may_be(b"\"human\"") && !may_be(b"\"end_turn\"") {
        return None;
    }
    let line: Line =
        whole_characters::read_or_mend(line, |line| serde_json::from_slice(line)).ok()?;
    let marks = [
        line.is_meta,
        line.is_sidechain,
        line.is_compact_summary,
        line.is_api_error_message,
    ];
    if marks.contains(&Some(true)) {
        return None;
    }
    let (speaker, content) = match line.kind.as_str() {
        "user" if is_human(line.origin.as_ref()) => (Speaker::Person, line.message?.content),
        // Typed while the agent worked.
        "attachment" => {
            let queued = line.attachment?;
            let is_typed = queued.kind == "queued_command"
                && queued.command_mode == "prompt"
                && is_human(queued.origin.as_ref())
                && queued.is_meta != Some(true);
            (Speaker::Person, is_typed.then_some(queued.prompt)?)
        }
        "assistant" => {
            let message = line.message?;
            let is_closing = message.stop_reason.as_deref() == Some("end_turn");
            (Speaker::Agent, is_closing.then_some(message.content)?)
        }
        _ => return None,
    };
    let content = content?;
    let is_picture = matches!(speaker, Speaker::Person) && content.has_picture();
    let text = content.text();
    (is_picture || !text.trim().is_empty()).then_some((speaker, text))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Line {
    #[serde(rename = "type")]
    kind: String,
    is_meta: Option<bool>,
    is_sidechain: Option<bool>,
    is_compact_summary: Option<bool>,
    is_api_error_message: Option<bool>,
    origin: Option<Origin>,
    message: Option<Message>,
    attachment: Option<Queued>,
}

/// Who a message is from. One without the mark may be a program's, and is taken for nobody's.
#[derive(Deserialize)]
struct Origin {
    kind: Option<String>,
}

fn is_human(origin: Option<&Origin>) -> bool {
    origin.and_then(|origin| origin.kind.as_deref()) == Some("human")
}

#[derive(Deserialize)]
struct Message {
    stop_reason: Option<String>,
    content: Option<Content>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Queued {
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    command_mode: String,
    is_meta: Option<bool>,
    origin: Option<Origin>,
    prompt: Option<Content>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Content {
    Text(String),
    Blocks(Vec<Block>),
}

/// Only a `text` block has words of the speaker's: a tool's result, a thought and a picture have none.
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Block {
    Text {
        text: String,
    },
    Image,
    #[serde(other)]
    Other,
}

impl Content {
    fn has_picture(&self) -> bool {
        matches!(self, Self::Blocks(blocks) if blocks.iter().any(|block| matches!(block, Block::Image)))
    }

    fn text(self) -> String {
        match self {
            Self::Text(text) => text,
            Self::Blocks(blocks) => {
                let texts = blocks.into_iter().filter_map(|block| match block {
                    Block::Text { text } => Some(text),
                    Block::Image | Block::Other => None,
                });
                texts.collect::<Vec<_>>().join("\n\n")
            }
        }
    }
}
