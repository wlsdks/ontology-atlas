//! The one judge every writer passes: the app's canvas, an agent, a hand edit and a file that
//! arrives through Git. It answers the automation, or every refusal it found.

use std::collections::{BTreeMap, HashMap, HashSet};

use serde::Serialize;

use crate::blocks::{
    AiStep, BRANCH_CHOICES, Block, BranchChoice, BranchTest, CONNECT_CHOICES, Connect,
    ConnectChoice, DAYS, DayOfWeek, KINDS, MAKE_CHOICES, MOST_DAYS_AHEAD, MOST_ITEMS, MOST_TRIES,
    MakeChoice, MakeWhat, READ_CHOICES, ReadChoice, ReadWhat, ResultShape, START_CHOICES, Schedule,
    StartChoice, StartWhen, Step, StepKind, TimeOfDay,
};
use crate::fetch_address::is_public_https;
use crate::file_names::{FileName, FolderRefusal, WritableFolder, is_branch_name};
use crate::file_read::{RawBlock, RawSection, RawValue, read_file};
use crate::refusal::{Exit, Field, Refusal};
use crate::structure::{Edge, Graph};
use crate::values::{
    BlockId, FolderKind, FolderPath, OfferedIn, PICK_OPEN, Text, TextPart, is_word,
};

/// The most blocks a file holds.
pub const MOST_BLOCKS: usize = 200;
/// The longest name of another automation's file, without `.md`.
const AUTOMATION_NAME_MAX: usize = 64;

/// A line from one block to the next, by the exit it leaves by.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub from: BlockId,
    pub exit: Exit,
    pub to: BlockId,
}

/// An automation the judge accepted. Only [`judge`] makes one, so every value of this type has
/// one Start, lines that reach every block and never loop, and picks of earlier blocks only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Automation {
    title: String,
    /// What the body says before its first section: the person's own note, kept as written.
    notes: String,
    blocks: Vec<Block>,
    lines: Vec<Line>,
}

impl Automation {
    pub fn title(&self) -> &str {
        &self.title
    }

    pub fn notes(&self) -> &str {
        &self.notes
    }

    pub fn blocks(&self) -> &[Block] {
        &self.blocks
    }

    pub fn lines(&self) -> &[Line] {
        &self.lines
    }

    /// The lines as a graph over block positions, and the Start's position.
    pub(crate) fn graph(&self) -> (Graph, usize) {
        let position: HashMap<&BlockId, usize> = self
            .blocks
            .iter()
            .enumerate()
            .map(|(at, block)| (&block.id, at))
            .collect();
        let edges: Vec<Edge> = self
            .lines
            .iter()
            .enumerate()
            .filter_map(|(index, line)| {
                Some(Edge {
                    from: *position.get(&line.from)?,
                    exit: line.exit,
                    to: *position.get(&line.to)?,
                    index,
                })
            })
            .collect();
        let start = self
            .blocks
            .iter()
            .position(|block| block.step.kind() == StepKind::Start)
            .unwrap_or_default();
        let asks = self
            .blocks
            .iter()
            .enumerate()
            .filter(|(_, block)| block.step.kind() == StepKind::AskMe)
            .map(|(at, _)| at);
        (Graph::new(self.blocks.len(), &edges).asking(asks), start)
    }
}

/// Judges an automation file's bytes for a folder of `kind`.
pub fn judge(bytes: impl Into<Vec<u8>>, kind: FolderKind) -> Result<Automation, Vec<Refusal>> {
    let mut refusals = Vec::new();
    let Some(raw) = read_file(bytes.into(), &mut refusals) else {
        return Err(refusals);
    };
    let title = match &raw.title {
        Some(RawValue::Text(title)) if is_name(title) => Some(title.clone()),
        _ => {
            refusals.push(Refusal::MissingTitle);
            None
        }
    };
    if raw.blocks.len() > MOST_BLOCKS {
        refusals.push(Refusal::TooManyBlocks { most: MOST_BLOCKS });
        return Err(refusals);
    }
    let mut entries = read_blocks(&raw.blocks, kind, &mut refusals);
    attach_instructions(&mut entries, &raw.sections, &mut refusals);
    let lines = read_lines(&raw.lines, &entries, &mut refusals);
    judge_structure(&entries, &lines, &mut refusals);
    let blocks: Vec<Block> = entries
        .into_iter()
        .filter_map(|entry| {
            Some(Block {
                id: entry.id,
                step: entry.step?,
            })
        })
        .collect();
    match title {
        Some(title) if refusals.is_empty() => Ok(Automation {
            title,
            notes: raw.notes,
            blocks,
            lines,
        }),
        _ => Err(refusals),
    }
}

/// A block as far as it could be read: its id, its kind when known, its step when every field was
/// right, and the picks its fields hold.
struct Entry {
    id: BlockId,
    kind: Option<StepKind>,
    step: Option<Step>,
    picks: Vec<(Field, BlockId)>,
}

fn read_blocks(raw: &[RawBlock], kind: FolderKind, refusals: &mut Vec<Refusal>) -> Vec<Entry> {
    let mut entries: Vec<Entry> = Vec::with_capacity(raw.len());
    let mut seen: HashSet<BlockId> = HashSet::new();
    for (index, block) in raw.iter().enumerate() {
        let Some(fields) = &block.fields else {
            refusals.push(Refusal::BlockNotAMap { index });
            continue;
        };
        let id = match field_text(fields, Field::Id) {
            None => {
                refusals.push(Refusal::MissingId { index });
                continue;
            }
            Some(text) => {
                if let Some(id) = BlockId::parse(text) {
                    id
                } else {
                    refusals.push(Refusal::MalformedId {
                        index,
                        id: text.to_string(),
                    });
                    continue;
                }
            }
        };
        if !seen.insert(id.clone()) {
            refusals.push(Refusal::RepeatedId { block: id });
            continue;
        }
        let kind_word = field_text(fields, Field::Kind);
        let step_kind = kind_word.and_then(|word| {
            KINDS
                .iter()
                .find(|(held, _)| *held == word)
                .map(|(_, kind)| *kind)
        });
        let Some(step_kind) = step_kind else {
            refusals.push(Refusal::UnknownKind {
                block: id.clone(),
                kind: kind_word.map(str::to_string),
            });
            entries.push(Entry {
                id,
                kind: None,
                step: None,
                picks: Vec::new(),
            });
            continue;
        };
        let mut reader = Fields::new(&id, fields, kind, refusals);
        let step = read_step(step_kind, &mut reader);
        let (failed, picks) = reader.finish();
        entries.push(Entry {
            id,
            kind: Some(step_kind),
            step: if failed { None } else { step },
            picks,
        });
    }
    entries
}

fn field_text(fields: &[(String, RawValue)], field: Field) -> Option<&str> {
    fields
        .iter()
        .find(|(key, _)| key == field.key())
        .and_then(|(_, value)| match value {
            RawValue::Text(text) => Some(text.as_str()),
            RawValue::NotText => None,
        })
}

/// Whether a destination the person typed is an address rather than a name: a scheme, a `www.`
/// or `mailto:` start, or a host with a path (`hooks.example.com/in`).
fn looks_like_an_address(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    let host_with_path = lower
        .split_once('/')
        .is_some_and(|(host, _)| host.contains('.') && !host.contains(char::is_whitespace));
    lower.contains("://")
        || lower.starts_with("www.")
        || lower.starts_with("mailto:")
        || host_with_path
}

/// A name a person typed on one line: not empty, no surrounding spaces, no control character.
fn is_name(text: &str) -> bool {
    !text.is_empty() && text.trim() == text && !text.chars().any(char::is_control)
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// Reads one block's fields, noting each refusal and every pick.
struct Fields<'a> {
    block: &'a BlockId,
    fields: &'a [(String, RawValue)],
    used: Vec<bool>,
    kind: FolderKind,
    refusals: &'a mut Vec<Refusal>,
    picks: Vec<(Field, BlockId)>,
    failed: bool,
}

impl<'a> Fields<'a> {
    fn new(
        block: &'a BlockId,
        fields: &'a [(String, RawValue)],
        kind: FolderKind,
        refusals: &'a mut Vec<Refusal>,
    ) -> Self {
        let used = fields
            .iter()
            .map(|(key, _)| key == Field::Id.key() || key == Field::Kind.key())
            .collect();
        Self {
            block,
            fields,
            used,
            kind,
            refusals,
            picks: Vec::new(),
            failed: false,
        }
    }

    fn refuse(&mut self, refusal: Refusal) {
        self.failed = true;
        self.refusals.push(refusal);
    }

    /// The field's text when it is there and not empty, marking every copy of it read.
    fn optional(&mut self, field: Field) -> Option<String> {
        let fields: &'a [(String, RawValue)] = self.fields;
        let mut found: Option<&'a RawValue> = None;
        for ((key, value), used) in fields.iter().zip(self.used.iter_mut()) {
            if key == field.key() {
                *used = true;
                found = found.or(Some(value));
            }
        }
        match found? {
            RawValue::Text(text) if text.is_empty() => None,
            RawValue::Text(text) => Some(text.clone()),
            RawValue::NotText => {
                self.refuse(Refusal::FieldNotText {
                    block: self.block.clone(),
                    field,
                });
                None
            }
        }
    }

    fn required(&mut self, field: Field) -> Option<String> {
        let refused_before = self.refusals.len();
        let value = self.optional(field);
        if value.is_none() && self.refusals.len() == refused_before {
            self.refuse(Refusal::MissingField {
                block: self.block.clone(),
                field,
            });
        }
        value
    }

    /// Every field counts as read: once a choice is refused, the fields it would have read are
    /// not called unknown.
    fn give_up(&mut self) {
        self.used.iter_mut().for_each(|used| *used = true);
    }

    fn choice<T: Copy>(&mut self, field: Field, table: &[(&str, T, OfferedIn)]) -> Option<T> {
        let Some(word) = self.required(field) else {
            self.give_up();
            return None;
        };
        let Some((_, choice, offered)) = table.iter().find(|(held, _, _)| *held == word) else {
            self.refuse(Refusal::UnknownChoice {
                block: self.block.clone(),
                field,
                choice: word,
            });
            self.give_up();
            return None;
        };
        if !offered.offers(self.kind) {
            self.refuse(Refusal::ChoiceForOtherFolder {
                block: self.block.clone(),
                field,
                choice: word,
            });
            self.give_up();
            return None;
        }
        Some(*choice)
    }

    fn text(&mut self, field: Field) -> Option<Text> {
        let written = self.required(field)?;
        if let Ok(text) = Text::parse(&written) {
            self.picks
                .extend(text.picks().map(|pick| (field, pick.clone())));
            Some(text)
        } else {
            self.refuse(Refusal::MalformedPick {
                block: self.block.clone(),
                field,
            });
            None
        }
    }

    /// A field that holds exactly one earlier block's result.
    fn one_pick(&mut self, field: Field) -> Option<BlockId> {
        let text = self.text(field)?;
        if let [TextPart::Pick(id)] = text.parts() {
            Some(id.clone())
        } else {
            self.refuse(Refusal::NotOnePick {
                block: self.block.clone(),
                field,
            });
            None
        }
    }

    /// A name the person typed: one line, and never a pick, so nothing a run read or wrote can
    /// stand in it.
    fn typed(&mut self, field: Field) -> Option<String> {
        let written = self.required(field)?;
        if Text::parse(&written).map_or(true, |text| text.picks().next().is_some()) {
            self.refuse(Refusal::DestinationIsPick {
                block: self.block.clone(),
                field,
            });
            return None;
        }
        if looks_like_an_address(&written) {
            self.refuse(Refusal::AddressInFile {
                block: self.block.clone(),
                field,
            });
            return None;
        }
        self.checked(field, &written, |text| {
            is_name(text).then(|| text.to_string())
        })
    }

    fn name(&mut self, field: Field) -> Option<String> {
        self.parsed(field, |text| is_name(text).then(|| text.to_string()))
    }

    /// A field the person types whole: a name, a path, a word. A pick there is refused rather than
    /// kept as literal text, so `${` never silently means two things.
    fn parsed<T>(&mut self, field: Field, parse: impl Fn(&str) -> Option<T>) -> Option<T> {
        let written = self.required(field)?;
        if !self.no_pick(field, &written) {
            return None;
        }
        self.checked(field, &written, parse)
    }

    fn no_pick(&mut self, field: Field, written: &str) -> bool {
        let clean = !written.contains(PICK_OPEN);
        if !clean {
            self.refuse(Refusal::PickNotAllowed {
                block: self.block.clone(),
                field,
            });
        }
        clean
    }

    fn checked<T>(
        &mut self,
        field: Field,
        written: &str,
        parse: impl Fn(&str) -> Option<T>,
    ) -> Option<T> {
        let value = parse(written);
        if value.is_none() {
            self.refuse(Refusal::InvalidValue {
                block: self.block.clone(),
                field,
            });
        }
        value
    }

    fn number<N: TryFrom<u64>>(&mut self, field: Field, least: u64, most: u64) -> Option<N> {
        self.parsed(field, |text| in_range(text, least, most))
    }

    /// A count that may be left out, `default` then.
    fn optional_number<N: TryFrom<u64>>(
        &mut self,
        field: Field,
        most: u64,
        default: N,
    ) -> Option<N> {
        let refused_before = self.refusals.len();
        match self.optional(field) {
            None if self.refusals.len() > refused_before => None,
            None => Some(default),
            Some(written) => self.checked(field, &written, |text| in_range(text, 0, most)),
        }
    }

    /// Every field nobody read is refused by name.
    fn finish(mut self) -> (bool, Vec<(Field, BlockId)>) {
        let unread: Vec<String> = self
            .fields
            .iter()
            .zip(&self.used)
            .filter(|(_, used)| !**used)
            .map(|((key, _), _)| key.clone())
            .collect();
        for field in unread {
            self.refuse(Refusal::UnknownField {
                block: self.block.clone(),
                field,
            });
        }
        (self.failed, self.picks)
    }
}

fn in_range<N: TryFrom<u64>>(text: &str, least: u64, most: u64) -> Option<N> {
    if text.is_empty() || !text.bytes().all(|byte| byte.is_ascii_digit()) || text.len() > 6 {
        return None;
    }
    let number: u64 = text.parse().ok()?;
    (least..=most)
        .contains(&number)
        .then(|| N::try_from(number).ok())
        .flatten()
}

const EVERY: [(&str, Every, OfferedIn); 4] = [
    ("hour", Every::Hour, OfferedIn::Both),
    ("day", Every::Day, OfferedIn::Both),
    ("weekday", Every::Weekday, OfferedIn::Both),
    ("week", Every::Week, OfferedIn::Both),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Every {
    Hour,
    Day,
    Weekday,
    Week,
}

const RESULTS: [(&str, ResultShape, OfferedIn); 2] = [
    ("text", ResultShape::Text, OfferedIn::Both),
    ("list", ResultShape::List, OfferedIn::Both),
];

fn day_of_week(word: &str) -> Option<DayOfWeek> {
    DAYS.iter()
        .find(|(held, _)| *held == word)
        .map(|(_, day)| *day)
}

fn automation_name(text: &str) -> Option<String> {
    is_word(text, AUTOMATION_NAME_MAX).then(|| text.to_string())
}

/// Every field is read before any is combined, so one wrong field never hides another.
fn read_step(kind: StepKind, fields: &mut Fields<'_>) -> Option<Step> {
    match kind {
        StepKind::Start => read_start(fields).map(|when| Step::Start { when }),
        StepKind::Read => read_read(fields).map(|what| Step::Read { what }),
        StepKind::Branch => read_branch(fields).map(|test| Step::Branch { test }),
        StepKind::ForEach => {
            let over = fields.one_pick(Field::Over);
            let cap = fields.number(Field::Cap, 1, u64::from(MOST_ITEMS));
            Some(Step::ForEach {
                over: over?,
                cap: cap?,
            })
        }
        StepKind::AiStep => {
            let title = fields.name(Field::Title);
            let bot = fields.optional(Field::Bot);
            let bot_has_no_pick = bot
                .as_deref()
                .is_none_or(|bot| fields.no_pick(Field::Bot, bot));
            let bot_is_name = bot.as_deref().is_none_or(is_name);
            if bot_has_no_pick && !bot_is_name {
                fields.refuse(Refusal::InvalidValue {
                    block: fields.block.clone(),
                    field: Field::Bot,
                });
            }
            let result = fields.choice(Field::Result, &RESULTS);
            Some(Step::AiStep(AiStep {
                title: title?,
                bot,
                result: result?,
                instruction: String::new(),
            }))
        }
        StepKind::Make => {
            let what = fields.choice(Field::What, &MAKE_CHOICES);
            let what = what.and_then(|what| read_make(what, fields));
            let content = fields.text(Field::Content);
            Some(Step::Make {
                what: what?,
                content: content?,
            })
        }
        StepKind::AskMe => fields
            .text(Field::Question)
            .map(|question| Step::AskMe { question }),
        StepKind::Connect => read_connect(fields).map(Step::Connect),
    }
}

fn read_start(fields: &mut Fields<'_>) -> Option<StartWhen> {
    Some(match fields.choice(Field::When, &START_CHOICES)? {
        StartChoice::AtSetTimes => StartWhen::AtSetTimes {
            schedule: read_schedule(fields)?,
        },
        StartChoice::SourceArrives => StartWhen::SourceArrives,
        StartChoice::PromiseNearsDue => StartWhen::PromiseNearsDue {
            days: fields.number(Field::Days, 1, u64::from(MOST_DAYS_AHEAD))?,
        },
        StartChoice::AccountsDiffer => StartWhen::AccountsDiffer,
        StartChoice::MeasureMovesAway => StartWhen::MeasureMovesAway,
        StartChoice::CommitLands => StartWhen::CommitLands {
            branch: fields.parsed(Field::Branch, |text| {
                is_branch_name(text).then(|| text.to_string())
            })?,
        },
        StartChoice::ConceptCodeChanged => StartWhen::ConceptCodeChanged,
        StartChoice::PathChanges => StartWhen::PathChanges {
            path: fields.parsed(Field::Path, FolderPath::parse)?,
        },
        StartChoice::ByHand => StartWhen::ByHand,
        StartChoice::AutomationFinished => StartWhen::AutomationFinished {
            automation: fields.parsed(Field::Automation, automation_name)?,
        },
        StartChoice::FetchFoundNew => StartWhen::FetchFoundNew {
            automation: fields.parsed(Field::Automation, automation_name)?,
        },
    })
}

fn read_schedule(fields: &mut Fields<'_>) -> Option<Schedule> {
    Some(match fields.choice(Field::Every, &EVERY)? {
        Every::Hour => Schedule::Hour,
        Every::Day => Schedule::Day {
            at: fields.parsed(Field::At, TimeOfDay::parse)?,
        },
        Every::Weekday => Schedule::Weekday {
            at: fields.parsed(Field::At, TimeOfDay::parse)?,
        },
        Every::Week => {
            let on = fields.parsed(Field::On, day_of_week);
            let at = fields.parsed(Field::At, TimeOfDay::parse);
            Schedule::Week { on: on?, at: at? }
        }
    })
}

fn read_read(fields: &mut Fields<'_>) -> Option<ReadWhat> {
    Some(match fields.choice(Field::What, &READ_CHOICES)? {
        ReadChoice::NewSources => ReadWhat::NewSources,
        ReadChoice::RecordAround => ReadWhat::RecordAround,
        ReadChoice::Process => ReadWhat::Process {
            process: fields.parsed(Field::Process, FolderPath::parse)?,
        },
        ReadChoice::GoalMeasures => ReadWhat::GoalMeasures {
            goal: fields.parsed(Field::Goal, FolderPath::parse)?,
        },
        ReadChoice::ChangedFiles => ReadWhat::ChangedFiles,
        ReadChoice::ChangedConcepts => ReadWhat::ChangedConcepts,
        ReadChoice::ConceptAndNeighbours => ReadWhat::ConceptAndNeighbours {
            concept: fields.parsed(Field::Concept, FolderPath::parse)?,
        },
        ReadChoice::WikiDocuments => ReadWhat::WikiDocuments,
        ReadChoice::NamedFile => ReadWhat::NamedFile {
            file: fields.parsed(Field::File, FolderPath::parse)?,
        },
        ReadChoice::Fetched => ReadWhat::Fetched {
            from: fields.one_pick(Field::From)?,
        },
    })
}

fn read_branch(fields: &mut Fields<'_>) -> Option<BranchTest> {
    let choice = fields.choice(Field::Test, &BRANCH_CHOICES);
    let subject = fields.one_pick(Field::Subject);
    let choice = choice?;
    let count =
        (choice == BranchChoice::ListLongerThan).then(|| fields.number(Field::Count, 0, 1_000_000));
    let word = (choice == BranchChoice::TextHolds).then(|| fields.name(Field::Word));
    let subject = subject?;
    Some(match choice {
        BranchChoice::ListEmpty => BranchTest::ListEmpty { subject },
        BranchChoice::ListLongerThan => BranchTest::ListLongerThan {
            subject,
            count: count.flatten()?,
        },
        BranchChoice::DiffersFromRecord => BranchTest::DiffersFromRecord { subject },
        BranchChoice::PastDue => BranchTest::PastDue { subject },
        BranchChoice::TextHolds => BranchTest::TextHolds {
            subject,
            word: word.flatten()?,
        },
        BranchChoice::ConceptStale => BranchTest::ConceptStale { subject },
        BranchChoice::CheckFailed => BranchTest::CheckFailed { subject },
    })
}

fn read_make(choice: MakeChoice, fields: &mut Fields<'_>) -> Option<MakeWhat> {
    Some(match choice {
        MakeChoice::DeliverableDraft => MakeWhat::DeliverableDraft {
            title: fields.text(Field::Title)?,
        },
        MakeChoice::RecordProposals => MakeWhat::RecordProposals,
        MakeChoice::TodayLine => MakeWhat::TodayLine,
        MakeChoice::ReviewProposal => MakeWhat::ReviewProposal,
        MakeChoice::AccurateStamp => MakeWhat::AccurateStamp,
        MakeChoice::WikiDraft => MakeWhat::WikiDraft {
            title: fields.text(Field::Title)?,
        },
        MakeChoice::MarkdownFile => {
            let folder = read_writable_folder(fields);
            let name = fields.text(Field::Name).and_then(|name| {
                let checked = FileName::new(name);
                if checked.is_none() {
                    fields.refuse(Refusal::InvalidValue {
                        block: fields.block.clone(),
                        field: Field::Name,
                    });
                }
                checked
            });
            MakeWhat::MarkdownFile {
                folder: folder?,
                name: name?,
            }
        }
    })
}

/// Where a fetch reads from: a name the person typed, or a public `https` address. A fetch's
/// address may stay in the file, because reading it sends nothing of the folder; it is still never
/// a pick, and never this computer or its network.
fn read_fetch_source(fields: &mut Fields<'_>) -> Option<String> {
    let written = fields.required(Field::From)?;
    if Text::parse(&written).map_or(true, |text| text.picks().next().is_some()) {
        fields.refuse(Refusal::DestinationIsPick {
            block: fields.block.clone(),
            field: Field::From,
        });
        return None;
    }
    if looks_like_an_address(&written) {
        if is_public_https(&written) {
            return Some(written);
        }
        fields.refuse(Refusal::AddressNotPublic {
            block: fields.block.clone(),
            field: Field::From,
        });
        return None;
    }
    fields.checked(Field::From, &written, |text| {
        is_name(text).then(|| text.to_string())
    })
}

/// The folder a Markdown-file Make writes into: a path of segments under `deliverables/`.
fn read_writable_folder(fields: &mut Fields<'_>) -> Option<WritableFolder> {
    let written = fields.required(Field::Folder)?;
    if !fields.no_pick(Field::Folder, &written) {
        return None;
    }
    match WritableFolder::parse(&written) {
        Ok(folder) => Some(folder),
        Err(reason) => {
            let block = fields.block.clone();
            fields.refuse(match reason {
                FolderRefusal::NotAPath => Refusal::InvalidValue {
                    block,
                    field: Field::Folder,
                },
                FolderRefusal::NotWritable => Refusal::FolderNotWritable {
                    block,
                    field: Field::Folder,
                },
            });
            None
        }
    }
}

fn read_connect(fields: &mut Fields<'_>) -> Option<Connect> {
    let tries =
        |fields: &mut Fields<'_>| fields.optional_number(Field::Tries, u64::from(MOST_TRIES), 0u8);
    Some(match fields.choice(Field::Action, &CONNECT_CHOICES)? {
        ConnectChoice::Fetch => {
            let service = fields.typed(Field::Service);
            let from = read_fetch_source(fields);
            Connect::Fetch {
                service: service?,
                from: from?,
            }
        }
        ConnectChoice::Send => {
            let service = fields.typed(Field::Service);
            let to = fields.typed(Field::To);
            let text = fields.text(Field::Text);
            let tries = tries(fields);
            Connect::Send {
                service: service?,
                to: to?,
                text: text?,
                tries: tries?,
            }
        }
        ConnectChoice::SendToAddress => {
            let connection = fields.typed(Field::Connection);
            let text = fields.text(Field::Text);
            let tries = tries(fields);
            Connect::SendToAddress {
                connection: connection?,
                text: text?,
                tries: tries?,
            }
        }
    })
}

/// Gives each AI step the section headed with its id.
fn attach_instructions(
    entries: &mut [Entry],
    sections: &[RawSection],
    refusals: &mut Vec<Refusal>,
) {
    let mut text_of_step: BTreeMap<&str, &str> = BTreeMap::new();
    for section in sections {
        let owner = entries.iter().find(|entry| {
            entry.id.as_str() == section.heading && entry.kind == Some(StepKind::AiStep)
        });
        if owner.is_none() {
            refusals.push(Refusal::SectionNoBlockOwns {
                heading: section.heading.clone(),
            });
        } else if text_of_step
            .insert(&section.heading, &section.text)
            .is_some()
        {
            refusals.push(Refusal::RepeatedSection {
                heading: section.heading.clone(),
            });
        }
        if section.fence_left_open {
            refusals.push(Refusal::UnclosedFence {
                heading: section.heading.clone(),
            });
        }
    }
    for entry in entries
        .iter_mut()
        .filter(|entry| entry.kind == Some(StepKind::AiStep))
    {
        match text_of_step
            .get(entry.id.as_str())
            .filter(|text| !text.is_empty())
        {
            Some(text) => {
                if let Some(Step::AiStep(step)) = &mut entry.step {
                    step.instruction = (*text).to_string();
                }
            }
            None => refusals.push(Refusal::MissingInstruction {
                block: entry.id.clone(),
            }),
        }
    }
}

/// Reads `from -> to` and `from.exit -> to`.
fn parse_line(written: &str) -> Option<(&str, Option<&str>, &str)> {
    let (from, to) = written.split_once("->")?;
    let (from, to) = (from.trim(), to.trim());
    let (from, exit) = match from.split_once('.') {
        Some((from, exit)) => (from, Some(exit)),
        None => (from, None),
    };
    Some((from, exit, to))
}

fn read_lines(raw: &[RawValue], entries: &[Entry], refusals: &mut Vec<Refusal>) -> Vec<Line> {
    let kinds: HashMap<&BlockId, Option<StepKind>> = entries
        .iter()
        .map(|entry| (&entry.id, entry.kind))
        .collect();
    let mut lines: Vec<Line> = Vec::new();
    let mut seen_lines: HashSet<Line> = HashSet::new();
    let mut exits_used: HashSet<(BlockId, Exit)> = HashSet::new();
    for (index, value) in raw.iter().enumerate() {
        let parsed = match value {
            RawValue::Text(written) => parse_line(written),
            RawValue::NotText => None,
        };
        let Some((from, exit_word, to)) = parsed else {
            refusals.push(Refusal::MalformedLine { index });
            continue;
        };
        let exit = match exit_word {
            None => Some(Exit::Next),
            Some(word) => Exit::parse(word),
        };
        let (Some(from_id), Some(to_id), Some(exit)) =
            (BlockId::parse(from), BlockId::parse(to), exit)
        else {
            refusals.push(Refusal::MalformedLine { index });
            continue;
        };
        let mut known = true;
        for id in [&from_id, &to_id] {
            if !kinds.contains_key(id) {
                refusals.push(Refusal::LineToUnknownBlock {
                    index,
                    id: id.to_string(),
                });
                known = false;
            }
        }
        if !known {
            continue;
        }
        let exits_of_kind: &[Exit] = match kinds.get(&from_id).copied().flatten() {
            Some(StepKind::Branch) => &[Exit::Yes, Exit::No],
            Some(StepKind::ForEach) => &[Exit::Body, Exit::After],
            Some(_) => &[Exit::Next],
            None => &[Exit::Next, Exit::Yes, Exit::No, Exit::Body, Exit::After],
        };
        if !exits_of_kind.contains(&exit) {
            refusals.push(Refusal::ExitNotOnBlock {
                block: from_id,
                exit,
            });
            continue;
        }
        let line = Line {
            from: from_id,
            exit,
            to: to_id,
        };
        if !seen_lines.insert(line.clone()) {
            refusals.push(Refusal::RepeatedLine { index });
            continue;
        }
        let is_branch_exit = matches!(exit, Exit::Yes | Exit::No);
        if is_branch_exit && !exits_used.insert((line.from.clone(), exit)) {
            refusals.push(Refusal::ExitUsedTwice {
                block: line.from.clone(),
                exit,
            });
        }
        lines.push(line);
    }
    lines
}

/// The rules on the whole shape: one Start, every block reached, no loop, a For each's body
/// entered only through it, ends that end, and picks of what comes before.
fn judge_structure(entries: &[Entry], lines: &[Line], refusals: &mut Vec<Refusal>) {
    let position: HashMap<&BlockId, usize> = entries
        .iter()
        .enumerate()
        .map(|(at, entry)| (&entry.id, at))
        .collect();
    let edges: Vec<Edge> = lines
        .iter()
        .enumerate()
        .filter_map(|(index, line)| {
            Some(Edge {
                from: *position.get(&line.from)?,
                exit: line.exit,
                to: *position.get(&line.to)?,
                index,
            })
        })
        .collect();
    let kind_at = |at: usize| entries.get(at).and_then(|entry| entry.kind);
    let graph = Graph::new(entries.len(), &edges)
        .asking((0..entries.len()).filter(|at| kind_at(*at) == Some(StepKind::AskMe)));
    let id_at = |at: usize| entries.get(at).map(|entry| entry.id.clone());

    let starts: Vec<usize> = (0..entries.len())
        .filter(|at| kind_at(*at) == Some(StepKind::Start))
        .collect();
    match starts.as_slice() {
        [] => refusals.push(Refusal::NoStart),
        [_] => {}
        many => refusals.push(Refusal::MoreThanOneStart {
            blocks: many.iter().filter_map(|at| id_at(*at)).collect(),
        }),
    }
    for edge in &edges {
        if kind_at(edge.to) == Some(StepKind::Start) {
            refusals.extend(id_at(edge.to).map(|block| Refusal::LineIntoStart { block }));
        }
    }
    let on_loop = graph.on_loop();
    for (at, looped) in on_loop.iter().enumerate() {
        if *looped {
            refusals.extend(id_at(at).map(|block| Refusal::Cycle { block }));
        }
    }
    let start = match starts.as_slice() {
        [start] => Some(*start),
        _ => None,
    };
    let reached = start.map(|start| graph.reach([start]));
    if let Some(reached) = &reached {
        for (at, reached) in reached.iter().enumerate() {
            if !reached {
                refusals.extend(id_at(at).map(|block| Refusal::Unreached { block }));
            }
        }
    }
    judge_bodies(&graph, entries, refusals);
    judge_ends(&graph, entries, refusals);
    judge_picks(&graph, start, entries, refusals);
}

fn judge_bodies(graph: &Graph, entries: &[Entry], refusals: &mut Vec<Refusal>) {
    for (for_each, entry) in entries.iter().enumerate() {
        if entry.kind != Some(StepKind::ForEach) {
            continue;
        }
        let body = graph.body_of(for_each);
        for (at, inside) in body.iter().enumerate() {
            if !inside {
                continue;
            }
            let entered_from_outside = graph.reaching(at).iter().any(|edge| {
                let through_body_exit = edge.from == for_each && edge.exit == Exit::Body;
                !through_body_exit && !body.get(edge.from).copied().unwrap_or(false)
            });
            if entered_from_outside && let Some(block) = entries.get(at) {
                refusals.push(Refusal::EntersForEachBody {
                    block: block.id.clone(),
                    for_each: entry.id.clone(),
                });
            }
        }
    }
}

/// A Make or a Connect send ends its path. Only an Ask me may follow one, and that Ask me leads
/// only to Makes and sends: a draft, a look, then the send.
fn judge_ends(graph: &Graph, entries: &[Entry], refusals: &mut Vec<Refusal>) {
    let is_end = |at: usize| {
        entries
            .get(at)
            .is_some_and(|entry| match (&entry.step, entry.kind) {
                (Some(step), _) => step.is_end(),
                (None, Some(StepKind::Make)) => true,
                _ => false,
            })
    };
    let is_ask = |at: usize| {
        entries
            .get(at)
            .is_some_and(|entry| entry.kind == Some(StepKind::AskMe))
    };
    for (at, entry) in entries.iter().enumerate() {
        let follows_end = is_ask(at) && graph.reaching(at).iter().any(|edge| is_end(edge.from));
        for edge in graph.out(at) {
            let allowed = if is_end(at) {
                is_ask(edge.to)
            } else if follows_end {
                is_end(edge.to)
            } else {
                true
            };
            if !allowed && let Some(next) = entries.get(edge.to) {
                refusals.push(Refusal::NotAnEnd {
                    block: entry.id.clone(),
                    next: next.id.clone(),
                });
            }
        }
    }
}

fn judge_picks(
    graph: &Graph,
    start: Option<usize>,
    entries: &[Entry],
    refusals: &mut Vec<Refusal>,
) {
    let position: HashMap<&BlockId, usize> = entries
        .iter()
        .enumerate()
        .map(|(at, entry)| (&entry.id, at))
        .collect();
    let deciding =
        start.and_then(|start| Some((start, graph.deciding_exits(start, &graph.forward_order()?))));
    // Per picked block, once: what its lines lead to, and what the Start reaches without it.
    let mut walks: HashMap<usize, (Vec<bool>, Vec<bool>)> = HashMap::new();
    for (at, entry) in entries.iter().enumerate() {
        for (field, pick) in &entry.picks {
            let Some(&picked) = position.get(pick) else {
                refusals.push(Refusal::PickNamesUnknownBlock {
                    block: entry.id.clone(),
                    field: *field,
                    pick: pick.to_string(),
                });
                continue;
            };
            if let (Some(step), Some(picked_step)) = (
                &entry.step,
                entries.get(picked).and_then(|picked| picked.step.as_ref()),
            ) {
                let needs = step.needs(*field);
                let fits = match (picked_step.result(), needs) {
                    (None, _) => false,
                    (Some(_), None) => true,
                    (Some(held), Some(needed)) => held == needed,
                };
                if !fits {
                    refusals.push(Refusal::PickWrongShape {
                        block: entry.id.clone(),
                        field: *field,
                        pick: pick.clone(),
                        needs,
                    });
                }
            }
            let Some((start, deciding)) = &deciding else {
                continue;
            };
            let Some(Some(chosen)) = deciding.get(at) else {
                continue;
            };
            let (after, without) = walks.entry(picked).or_insert_with(|| {
                (
                    graph.reach(graph.out(picked).iter().map(|edge| edge.to)),
                    graph.reach_avoiding(*start, picked),
                )
            });
            let leads_here = after.get(at).copied().unwrap_or(false);
            let every_way_passes_it = !without.get(at).copied().unwrap_or(true);
            let runs_whenever_this_does =
                every_way_passes_it || graph.reaches_through(*start, picked, chosen);
            if !(leads_here && runs_whenever_this_does) {
                refusals.push(Refusal::PickNotBefore {
                    block: entry.id.clone(),
                    field: *field,
                    pick: pick.clone(),
                });
            }
        }
        if let Some(Step::Read {
            what: ReadWhat::Fetched { from },
        }) = &entry.step
        {
            let is_fetch = position
                .get(from)
                .and_then(|at| entries.get(*at))
                .is_some_and(|picked| {
                    matches!(picked.step, Some(Step::Connect(Connect::Fetch { .. })))
                });
            if position.contains_key(from) && !is_fetch {
                refusals.push(Refusal::NotAFetch {
                    block: entry.id.clone(),
                    pick: from.clone(),
                });
            }
        }
    }
}
