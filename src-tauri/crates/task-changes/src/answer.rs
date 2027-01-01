use atlas_contract::{Count, Moment, wire};

/// The id the task has in the list of started work.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct TaskId(pub String);

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TaskChanges {
    pub task: TaskId,
    pub read: TaskRead,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TaskRead {
    Read {
        /// The commit it is counted from: where the branch began, or the newest commit of the main
        /// branch it has taken in since.
        since: String,
        total: Total,
        /// Files that wait for a commit, as Git listed them for this answer. `null` where it did not list
        /// every one.
        uncommitted: Option<Count>,
        landed: Landed,
        /// The one last changed on disk first, those gone from it at the end. At most 2,000 of them.
        files: Vec<ChangedFile>,
        /// In order of the files.
        places: Vec<Place>,
    },
    NotRead {
        why: NotRead,
    },
}

/// Whether the commits made in the task are in the main branch, here or as last fetched. Files that wait
/// for a commit are in none.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Landed {
    /// None is, or none was made. Work that came in as another commit, as a squash or a rebase brings it,
    /// is not seen either.
    NotSeen,
    /// Some are, and the branch has others.
    Partly,
    Whole,
}

/// Why nothing is told of one task. The others stand.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotRead {
    /// Its folder is being made, or its start failed or was cut off.
    NotMade,
    /// Git lists no such worktree, or its folder is not there.
    Gone,
    /// In the middle of these three the files on disk are not the task's own alone.
    Rebasing,
    Merging,
    Bisecting,
    /// Neither Git nor Atlas knows where the branch began.
    NoStart,
    /// Git or the disk gave no answer about it.
    Unreadable,
    /// The time for one question was over; the next question asks this one first.
    Late,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Total {
    pub files: Count,
    pub added: Count,
    pub removed: Count,
    pub extent: Extent,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Extent {
    Whole,
    /// Files were left out of the count: too many, late, under a filter, in another repository inside the
    /// worktree, or landed in main in a way Git does not tell from the work of others. One whose lines are
    /// not counted is among the files and says why itself.
    AtLeast,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChangedFile {
    /// From the top of the repository, as is every path here.
    pub path: String,
    pub how: How,
    pub lines: Lines,
    pub kind: Kind,
    /// When it last changed on disk; null for one that is gone.
    pub changed_at: Option<Moment>,
    /// Its index in `places`.
    pub place: Count,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum How {
    New,
    Edited,
    Deleted,
    Renamed { before: String },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lines {
    Counted { added: Count, removed: Count },
    Binary,
    NotCounted { why: NotCounted },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotCounted {
    /// Its name says that it may hold a secret.
    SecretName,
    /// Git compares it through a program of the settings, which is not started.
    Filter,
    TooLarge,
    Late,
    Unreadable,
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Code,
    Tests,
    Docs,
}

/// A part of the product or a folder that files of the task stand in.
#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Place {
    pub of: PlaceOf,
    /// The other tasks that change it. Files of one plain folder alone are no reason to be here.
    pub shared_with: Vec<SharedWith>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum PlaceOf {
    /// The concept cites the file.
    Concept { concept: String, note: String },
    /// Nothing cites it, and it lies in a module folder where this concept alone has a file.
    ModuleOf {
        concept: String,
        note: String,
        folder: String,
    },
    /// The folder it lies in; empty for the top of the repository.
    Folder { folder: String },
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SharedWith {
    pub task: TaskId,
    pub shares: Shares,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Shares {
    /// Both change these files of the place.
    Files { paths: Vec<String> },
    /// Both change the concept, in different files.
    Part,
}
