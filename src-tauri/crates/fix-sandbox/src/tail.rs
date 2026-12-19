//! What a command printed, kept up to a limit from the end.

/// The last `limit` bytes of everything printed, and whether anything was dropped.
#[derive(Debug, Default)]
pub struct Tail {
    bytes: Vec<u8>,
    limit: usize,
    truncated: bool,
}

impl Tail {
    pub fn new(limit: usize) -> Self {
        Self {
            bytes: Vec::new(),
            limit,
            truncated: false,
        }
    }

    pub fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend_from_slice(chunk);
        if self.bytes.len() > self.limit {
            let drop = self.bytes.len() - self.limit;
            self.bytes.drain(..drop);
            self.truncated = true;
        }
    }

    /// The kept text, starting at a character boundary when the front was cut.
    pub fn text(&self) -> (String, bool) {
        let start = if self.truncated {
            self.bytes
                .iter()
                .position(|byte| byte & 0b1100_0000 != 0b1000_0000)
                .unwrap_or(self.bytes.len())
        } else {
            0
        };
        let kept = self.bytes.get(start..).unwrap_or_default();
        (String::from_utf8_lossy(kept).into_owned(), self.truncated)
    }
}
