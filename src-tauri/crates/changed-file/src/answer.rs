use std::fmt;

use atlas_contract::{ByteSize, Count, Moment, wire};
use task_changes::{How, NotRead};

#[wire(output)]
#[derive(Debug)]
pub enum FileRead {
    Read {
        file: FileText,
    },
    /// Git says that it is as it was, or knows no such file.
    NoLongerChanged,
    /// It was written again during each look at it. The next ask may answer.
    KeepsChanging,
    /// The task's own reasons; `gone` when its folder is.
    NotRead {
        why: NotRead,
    },
}

#[wire(output)]
#[derive(Debug)]
pub struct FileText {
    /// The commit it is compared with, as in the list.
    pub since: String,
    pub how: How,
    /// When it last changed on disk; null for one that is gone.
    pub changed_at: Option<Moment>,
    pub shows: Shows,
}

#[wire(output)]
#[derive(Debug)]
pub enum Shows {
    /// Every row of a file of at most 3,000, in the order Git prints a change. Of a longer one, the
    /// changed rows with 3 unchanged ones around each, and gaps between them.
    Rows {
        rows: Vec<Row>,
        added: Count,
        removed: Count,
        encoding: Encoding,
    },
    /// It has no line and had none.
    Empty,
    /// It was moved and nothing in it differs.
    OnlyName,
    /// Whether it may be run changed, and nothing in it.
    OnlyMode,
    /// A binary file whose name is a picture's.
    Image,
    Binary,
    /// More of its lines changed than are shown.
    TooManyLines {
        changed: Count,
        limit: Count,
    },
    /// One of its two sides is larger.
    TooLarge {
        limit_bytes: ByteSize,
    },
    Withheld {
        why: Withheld,
    },
}

/// Why no text of the file is sent.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Withheld {
    /// Its name, or the one it had, says that it holds a secret.
    SecretName,
    /// A settings file with a place for a login, as `.mcp.json`.
    LoginFile,
    /// Nobody can judge the name: a backslash, a colon, or bytes that are no text.
    UnclearName,
    /// It is a link or was one, or a link leads to it.
    Link,
    /// A folder, a device or another repository stands there or stood there.
    NotAFile,
    /// It holds what a file with a secret name held.
    FromSecret,
    /// Git could not say where its text came from.
    UnknownOrigin,
    /// Git passes it through a program, which is not started.
    Filter,
    /// Git keeps it in another form than the disk: `ident` or `working-tree-encoding`.
    Converted,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Encoding {
    Utf8,
    /// Some bytes are no UTF-8; U+FFFD stands for them.
    NotUtf8,
}

#[wire(output)]
#[derive(Debug)]
pub enum Row {
    Line {
        line: Line,
    },
    /// Unchanged rows that are left out.
    Gap {
        rows: Count,
    },
}

#[wire(output)]
#[derive(Debug)]
pub struct Line {
    /// Its number in the file as it was, from 1; null for an added one.
    pub before: Option<u32>,
    /// Its number in the file as it is; null for a removed one.
    pub after: Option<u32>,
    pub change: Change,
    /// Its first 2,000 characters.
    pub text: LineText,
    /// How many more characters it has; null for a line that is here whole.
    pub cut: Option<Count>,
    pub end: LineEnd,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    Same,
    Added,
    Removed,
}

/// How the line ends in the file it is shown from.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineEnd {
    Lf,
    Crlf,
    /// The last line, without a newline.
    NoNewline,
}

/// One line without its end.
#[wire(output)]
pub struct LineText(pub String);

impl fmt::Debug for LineText {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} bytes", self.0.len())
    }
}
