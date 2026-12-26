//! Lines of a program's output, held up to a bound: a program that never writes a newline cannot
//! grow the memory of the app, and a line that is too long never comes back as half a line.

use tokio::io::{AsyncBufRead, AsyncBufReadExt};

/// Generous because adapters may send a whole file in one line.
pub const MAX_LINE_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub enum Line {
    /// Without its line end, `\r\n` included.
    Whole(Vec<u8>),
    TooLong,
}

pub struct BoundedLine {
    max: usize,
    held: Vec<u8>,
    /// Every byte of the line so far; nothing is held once this passes `max`.
    bytes: usize,
}

impl BoundedLine {
    pub fn new(max: usize) -> Self {
        Self {
            max,
            held: Vec::new(),
            bytes: 0,
        }
    }

    /// Takes the bytes up to and with the first newline, and answers how many those are.
    fn take(&mut self, available: &[u8]) -> (usize, Option<Line>) {
        let newline = available.iter().position(|byte| *byte == b'\n');
        let content = available
            .get(..newline.unwrap_or(available.len()))
            .unwrap_or(available);
        self.bytes += content.len();
        if self.bytes <= self.max {
            self.held.extend_from_slice(content);
        } else {
            self.held = Vec::new();
        }
        let line = newline.map(|_| self.line());
        (content.len() + usize::from(newline.is_some()), line)
    }

    /// The output ended: what was written after the last newline, unless that is nothing.
    fn last(&mut self) -> Option<Line> {
        (self.bytes > 0).then(|| self.line())
    }

    fn line(&mut self) -> Line {
        let mut held = std::mem::take(&mut self.held);
        let bytes = std::mem::take(&mut self.bytes);
        if bytes > self.max {
            return Line::TooLong;
        }
        if held.last() == Some(&b'\r') {
            held.pop();
        }
        Line::Whole(held)
    }

    /// `None` once the output ended.
    pub(crate) fn read(
        &mut self,
        reader: &mut impl std::io::BufRead,
    ) -> std::io::Result<Option<Line>> {
        loop {
            let available = match reader.fill_buf() {
                Ok(available) => available,
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(error),
            };
            if available.is_empty() {
                return Ok(self.last());
            }
            let (consumed, line) = self.take(available);
            reader.consume(consumed);
            if line.is_some() {
                return Ok(line);
            }
        }
    }

    /// [`Self::read`] for a pipe no thread waits on. What it holds of a line outlives a wait that
    /// is given up.
    pub async fn read_async(
        &mut self,
        reader: &mut (impl AsyncBufRead + Unpin),
    ) -> std::io::Result<Option<Line>> {
        loop {
            let available = reader.fill_buf().await?;
            if available.is_empty() {
                return Ok(self.last());
            }
            let (consumed, line) = self.take(available);
            reader.consume(consumed);
            if line.is_some() {
                return Ok(line);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn whole(text: &str) -> Line {
        Line::Whole(text.as_bytes().to_vec())
    }

    /// Every line of `output`, read through a buffer of `capacity` bytes, both ways.
    fn lines(output: &[u8], capacity: usize, max: usize) -> Vec<Line> {
        let mut plain = std::io::BufReader::with_capacity(capacity, output);
        let mut waiting = tokio::io::BufReader::with_capacity(capacity, output);
        let (mut one, mut other) = (BoundedLine::new(max), BoundedLine::new(max));
        let mut lines = Vec::new();
        loop {
            let line = one.read(&mut plain).unwrap();
            let same = tauri::async_runtime::block_on(other.read_async(&mut waiting)).unwrap();
            assert_eq!(line, same);
            match line {
                Some(line) => lines.push(line),
                None => return lines,
            }
        }
    }

    #[test]
    fn lines_are_split_and_a_windows_line_end_goes() {
        assert_eq!(
            lines(b"{\"a\":1}\n{\"b\":2}\r\n\nlast", 4, 1024),
            ["{\"a\":1}", "{\"b\":2}", "", "last"].map(whole)
        );
    }

    #[test]
    fn a_line_without_an_end_is_never_held_whole() {
        let flood = vec![b'x'; 64 * 1024];
        let mut line = BoundedLine::new(8 * 1024);
        let (_, over) = line.take(&flood);
        assert_eq!(over, None);
        assert_eq!((line.held.capacity(), line.bytes), (0, flood.len()));
        assert_eq!(line.last(), Some(Line::TooLong));
    }

    #[test]
    fn only_the_line_that_is_too_long_is_lost_and_its_tail_is_no_line_of_its_own() {
        let output = b"{\"a\":\"0123456789\"}\n{\"ok\":1}\n";
        for capacity in [1, 8, 64] {
            assert_eq!(
                lines(output, capacity, 10),
                [Line::TooLong, whole("{\"ok\":1}")]
            );
        }
    }
}
