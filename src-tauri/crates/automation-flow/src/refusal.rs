//! Why a file is not an automation, each reason naming the block and the field in a form a screen
//! puts into words in any locale. No reason carries prose.

use serde::Serialize;

use crate::blocks::ResultShape;
use crate::values::BlockId;

/// A field a block or the file holds, by its key in the file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Field {
    Id,
    Kind,
    When,
    Every,
    On,
    At,
    Days,
    Branch,
    Path,
    Automation,
    What,
    Process,
    Goal,
    Concept,
    File,
    From,
    Test,
    Subject,
    Count,
    Word,
    Over,
    Cap,
    Title,
    Bot,
    Result,
    Content,
    Folder,
    Name,
    Question,
    Action,
    Service,
    To,
    Text,
    Connection,
    Tries,
}

impl Field {
    /// The key as written in the file.
    pub fn key(self) -> &'static str {
        match self {
            Self::Id => "id",
            Self::Kind => "kind",
            Self::When => "when",
            Self::Every => "every",
            Self::On => "on",
            Self::At => "at",
            Self::Days => "days",
            Self::Branch => "branch",
            Self::Path => "path",
            Self::Automation => "automation",
            Self::What => "what",
            Self::Process => "process",
            Self::Goal => "goal",
            Self::Concept => "concept",
            Self::File => "file",
            Self::From => "from",
            Self::Test => "test",
            Self::Subject => "subject",
            Self::Count => "count",
            Self::Word => "word",
            Self::Over => "over",
            Self::Cap => "cap",
            Self::Title => "title",
            Self::Bot => "bot",
            Self::Result => "result",
            Self::Content => "content",
            Self::Folder => "folder",
            Self::Name => "name",
            Self::Question => "question",
            Self::Action => "action",
            Self::Service => "service",
            Self::To => "to",
            Self::Text => "text",
            Self::Connection => "connection",
            Self::Tries => "tries",
        }
    }
}

/// Why a file could not be read as Markdown with a YAML frontmatter.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Unreadable {
    NotUtf8,
    NoFrontmatter,
    NeverCloses,
    NotYaml,
    NotAMap,
    TooLarge,
    /// An anchor or an alias, which can make one short text stand for a very large value.
    AnchorOrAlias,
    TooDeep,
    /// More than one YAML document between the fences (a `---` or `...` inside them).
    SeveralDocuments,
}

/// One reason a file is not an automation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(
    tag = "refusal",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Refusal {
    Unreadable {
        reason: Unreadable,
    },
    /// A top-level key other than `title`, `blocks` and `lines`.
    UnknownKey {
        key: String,
    },
    /// `title` is absent, empty or not text.
    MissingTitle,
    /// `blocks` or `lines` is there but not a list.
    NotAList {
        key: String,
    },
    TooManyBlocks {
        most: usize,
    },
    /// The block at `index` (from 0, in file order) is not a map of fields.
    BlockNotAMap {
        index: usize,
    },
    /// The block at `index` has no `id`.
    MissingId {
        index: usize,
    },
    /// The block at `index` has an `id` that is not a short word.
    MalformedId {
        index: usize,
        id: String,
    },
    RepeatedId {
        block: BlockId,
    },
    /// The block's `kind` is absent or names no block of the set.
    UnknownKind {
        block: BlockId,
        kind: Option<String>,
    },
    UnknownField {
        block: BlockId,
        field: String,
    },
    MissingField {
        block: BlockId,
        field: Field,
    },
    /// A field holds a list or a map, or nothing, where text is read.
    FieldNotText {
        block: BlockId,
        field: Field,
    },
    /// The field's word is none of the choices of the block.
    UnknownChoice {
        block: BlockId,
        field: Field,
        choice: String,
    },
    /// The choice exists, for the other kind of folder.
    ChoiceForOtherFolder {
        block: BlockId,
        field: Field,
        choice: String,
    },
    /// A number out of its range, a time that is not `HH:MM`, a path that leaves the folder, an
    /// name that is not a word.
    InvalidValue {
        block: BlockId,
        field: Field,
    },
    /// `${` in a field that holds a name or a path the person types: nothing a run read or wrote
    /// may stand in it.
    PickNotAllowed {
        block: BlockId,
        field: Field,
    },
    /// A Connect's service, channel or connection holds an address (`://`, `www.`, `mailto:`): an
    /// address that sends is a credential, kept on this computer and named in the file.
    AddressInFile {
        block: BlockId,
        field: Field,
    },
    /// A fetch's address is not a public `https` address: another scheme, credentials in it, or a
    /// host on this computer or its network.
    AddressNotPublic {
        block: BlockId,
        field: Field,
    },
    /// A pick of a block that leaves no result (a Start, a Branch, an Ask me, a send), or of a text
    /// where a list is needed (a For each's `over`, a list test's `subject`).
    PickWrongShape {
        block: BlockId,
        field: Field,
        pick: BlockId,
        /// `None`: any result; otherwise the shape the field needs.
        needs: Option<ResultShape>,
    },
    /// A Markdown-file Make names a folder outside `deliverables/`.
    FolderNotWritable {
        block: BlockId,
        field: Field,
    },
    /// `${` that does not close on a block id with `}`.
    MalformedPick {
        block: BlockId,
        field: Field,
    },
    /// A field that holds one block's result is not exactly one pick.
    NotOnePick {
        block: BlockId,
        field: Field,
    },
    /// The line at `index` is not written `from -> to` or `from.exit -> to`.
    MalformedLine {
        index: usize,
    },
    /// A line names a block the file does not hold.
    LineToUnknownBlock {
        index: usize,
        id: String,
    },
    /// The line leaves `block` by an exit it does not have (`yes` from a Read, a plain line from a
    /// Branch).
    ExitNotOnBlock {
        block: BlockId,
        exit: Exit,
    },
    RepeatedLine {
        index: usize,
    },
    /// A branch exit carries more than one line.
    ExitUsedTwice {
        block: BlockId,
        exit: Exit,
    },
    NoStart,
    MoreThanOneStart {
        blocks: Vec<BlockId>,
    },
    LineIntoStart {
        block: BlockId,
    },
    /// No line from the Start reaches the block.
    Unreached {
        block: BlockId,
    },
    /// The block is on a loop of lines. A For each repeats its body by itself.
    Cycle {
        block: BlockId,
    },
    /// A line from outside a For each's body reaches into it.
    EntersForEachBody {
        block: BlockId,
        for_each: BlockId,
    },
    /// A Make or a Connect send continues to `next`. A Make or a send ends its path; only an Ask me
    /// may follow one, and that Ask me leads only to Makes and sends.
    NotAnEnd {
        block: BlockId,
        next: BlockId,
    },
    /// A Connect's service, channel or connection holds a pick: a destination is typed by the
    /// person.
    DestinationIsPick {
        block: BlockId,
        field: Field,
    },
    /// A pick names a block the file does not hold.
    PickNamesUnknownBlock {
        block: BlockId,
        field: Field,
        pick: String,
    },
    /// A pick names a block that does not run before the picking block in every run that reaches
    /// it: no line leads from it to the picking block, or it lies on a way the run may not take.
    PickNotBefore {
        block: BlockId,
        field: Field,
        pick: BlockId,
    },
    /// A Read of what was fetched picks a block that is not a Connect fetch.
    NotAFetch {
        block: BlockId,
        pick: BlockId,
    },
    /// An AI step without a `## <id>` section, or with an empty one.
    MissingInstruction {
        block: BlockId,
    },
    /// A `## ` section whose heading is no AI step's id.
    SectionNoBlockOwns {
        heading: String,
    },
    RepeatedSection {
        heading: String,
    },
    /// A section ends inside a code fence it opened, so a writer that put another section after it
    /// would hide that section in the fence.
    UnclosedFence {
        heading: String,
    },
}

/// How a line leaves its block.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Exit {
    /// The one way out of a block that is not a Branch or a For each.
    Next,
    Yes,
    No,
    /// Into a For each's body, run once per item.
    Body,
    /// On from a For each once every item has run.
    After,
}

impl Exit {
    pub(crate) fn word(self) -> Option<&'static str> {
        match self {
            Self::Next => None,
            Self::Yes => Some("yes"),
            Self::No => Some("no"),
            Self::Body => Some("body"),
            Self::After => Some("after"),
        }
    }

    pub(crate) fn parse(word: &str) -> Option<Self> {
        [Self::Yes, Self::No, Self::Body, Self::After]
            .into_iter()
            .find(|exit| exit.word() == Some(word))
    }

    /// Whether the exit decides if what follows runs: a branch's ways, and a For each's body,
    /// which an empty list never enters.
    pub(crate) fn decides(self) -> bool {
        matches!(self, Self::Yes | Self::No | Self::Body)
    }

    /// Yes and body are drawn above no and after.
    pub(crate) fn rank(self) -> u8 {
        match self {
            Self::Next | Self::Yes | Self::Body => 0,
            Self::No | Self::After => 1,
        }
    }
}
