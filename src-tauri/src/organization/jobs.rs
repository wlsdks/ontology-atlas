//! The jobs a person taught the AI (`docs/specs/2026-12-24-teach-the-ai-a-job.md`): what the
//! operations that read them share, and the command that keeps an answer. The rules are
//! `organization_documents::rules_file`; the answer is undone as every hand write is, by
//! `organization_undo_hand_write`.

use atlas_contract::{
    Definite, FailureClass, FailureCode, PageType, Text, WireInput, lists_codes, wire,
};
use confined_files::VaultRoot;
use organization_documents::{
    CASES_MAX, HandReceipt, JobCase, KeepRefusal, RulesDocument, RulesFolder, SaidWords, Signature,
    ToKeep, keep_answer,
};
use serde::{Deserialize, Serialize};

use super::hand::{prepare_files, taken, write_all};
use super::{day_of, open};
use crate::coded_error::coded;
use crate::open_vault::pool::{Pool, run_on};
use crate::vault::asked_vault::{AskedVault, VaultRefused};

/// The path of a job's file, `organization/rules/<name>.md`, as an answer named it.
pub(crate) type JobPath = Text<1_024>;
/// The longest sentence, answer or name a person types here: some pages of text.
pub(crate) type Typed = Text<20_000>;

/// The job that is asked about.
#[wire(input)]
#[derive(Debug, Clone)]
pub(crate) enum AskedJob {
    /// One that has a file.
    Kept { job_path: JobPath },
    /// One nothing is kept of yet.
    New {
        name: Typed,
        /// The person's own sentence, which becomes its first rule.
        sentence: Typed,
    },
}

/// Why nothing is told of a job.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum JobFailure {
    Vault(VaultRefused),
    /// The folder of the jobs cannot be listed.
    JobsUnreadable,
    /// No file is at the job's path.
    JobMissing,
    /// The job's file cannot be read as one.
    JobUnreadable,
}

#[lists_codes]
impl FailureCode for JobFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::JobsUnreadable => "jobs-unreadable",
            Self::JobMissing => "job-missing",
            Self::JobUnreadable => "job-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::JobsUnreadable | Self::JobUnreadable => FailureClass::Outside,
            Self::JobMissing => FailureClass::Changed,
        }
    }
}

/// The file of the job at `path`, of those of `folder`.
pub(super) fn job_at<'a>(
    folder: &'a RulesFolder,
    path: &JobPath,
) -> Result<&'a RulesDocument, JobFailure> {
    folder
        .document(path.as_str())
        .map_err(|refusal| match refusal {
            KeepRefusal::NoJob => JobFailure::JobMissing,
            _ => JobFailure::JobUnreadable,
        })
}

/// Every job of the vault `asked`.
pub(super) fn jobs_of(asked: &AskedVault) -> Result<RulesFolder, JobFailure> {
    let vault = asked.granted().map_err(JobFailure::Vault)?;
    let root = VaultRoot::open(vault.folder()).map_err(|_| JobFailure::JobsUnreadable)?;
    RulesFolder::read(&root).map_err(|_| JobFailure::JobsUnreadable)
}

/// A case to do again.
#[wire(input)]
#[derive(Debug, Clone)]
pub(crate) struct CaseAgain {
    /// The number it has on the page, which its result comes back with.
    number: u32,
    text: Text<200_000>,
    /// What the person asks of the result of this case alone; nothing of it is kept.
    note: Option<Typed>,
}

/// Cases to do again, each number once, and no more than one request takes.
#[derive(Debug, Deserialize, PageType)]
#[serde(try_from = "Vec<CaseAgain>")]
#[ts(crate = "::atlas_contract::for_the_macro::ts_rs")]
pub(crate) struct CasesAgain(Vec<CaseAgain>);

impl CasesAgain {
    pub(super) fn cases(&self) -> Vec<JobCase> {
        self.0
            .iter()
            .filter_map(|case| {
                JobCase::again(
                    case.number,
                    case.text.as_str(),
                    case.note.as_ref().map(Text::as_str),
                )
            })
            .collect()
    }
}

impl TryFrom<Vec<CaseAgain>> for CasesAgain {
    type Error = &'static str;

    fn try_from(cases: Vec<CaseAgain>) -> Result<Self, Self::Error> {
        let numbers: std::collections::BTreeSet<u32> =
            cases.iter().map(|case| case.number).collect();
        if cases.len() > CASES_MAX || numbers.len() < cases.len() || numbers.contains(&0) {
            return Err("too many cases, or two with one number");
        }
        Ok(Self(cases))
    }
}

impl WireInput for CasesAgain {}
impl Definite for CasesAgain {}

/// What a person said about a job, as the page sends it.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaidForm {
    about: Typed,
    question: Option<Typed>,
    words: Typed,
}

/// The job it is kept in.
#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "kebab-case",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
enum JobForm {
    /// One nothing is kept of yet. Without an answer only its sentence is kept.
    New {
        name: Typed,
        sentence: Typed,
        answer: Option<SaidForm>,
    },
    Kept {
        job_path: JobPath,
        answer: SaidForm,
    },
    /// New words for a standing entry of a kept job, about the same thing.
    Correction {
        job_path: JobPath,
        replaces: u32,
        words: Typed,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct KeepForm {
    job: JobForm,
    decided_by: Typed,
    typed_by: Typed,
}

impl SaidForm {
    fn words(&self) -> SaidWords<'_> {
        SaidWords {
            about: self.about.as_str(),
            question: self.question.as_ref().map(Text::as_str),
            words: self.words.as_str(),
        }
    }
}

impl JobForm {
    fn to_keep(&self) -> ToKeep<'_> {
        match self {
            Self::New {
                name,
                sentence,
                answer,
            } => ToKeep::NewJob {
                name: name.as_str(),
                sentence: sentence.as_str(),
                answer: answer.as_ref().map(SaidForm::words),
            },
            Self::Kept { job_path, answer } => ToKeep::Rule {
                path: job_path.as_str(),
                answer: answer.words(),
            },
            Self::Correction {
                job_path,
                replaces,
                words,
            } => ToKeep::Correction {
                path: job_path.as_str(),
                replaces: *replaces,
                words: words.as_str(),
            },
        }
    }
}

/// What was kept, in its job's file.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct KeptJobAnswer {
    job_path: String,
    /// The job's name as its file has it.
    name: String,
    /// The number there of the answer, or of the sentence when that is all that was kept.
    number: u32,
    receipt: HandReceipt,
}

fn prepare_keep(
    vault: &VaultRoot,
    root_path: &str,
    form: &KeepForm,
    today: &organization_documents::Day,
) -> Result<(KeptJobAnswer, Vec<organization_documents::FileWrite>), String> {
    let folder = RulesFolder::read(vault).map_err(|error| error.to_string())?;
    let signature = Signature {
        decided_by: form.decided_by.as_str(),
        typed_by: form.typed_by.as_str(),
        today,
    };
    let kept = keep_answer(&folder, &form.job.to_keep(), &signature, |path| {
        taken(root_path, path)
    })
    .map_err(|refusal| coded(&format!("organization-job-{}", refusal.code()), ""))?;
    let receipt = kept.write.receipt();
    let files = prepare_files(vault, kept.write)?;
    Ok((
        KeptJobAnswer {
            job_path: kept.path,
            name: kept.name,
            number: kept.number,
            receipt,
        },
        files,
    ))
}

/// Keeps what a person said about a job in its file on `today`. A new job's file is made with the
/// job's own sentence as its first entry.
#[tauri::command]
pub(crate) async fn organization_keep_job_answer(
    root_path: String,
    keep: KeepForm,
    today: String,
) -> Result<KeptJobAnswer, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    let root = root_path.clone();
    let (kept, files) = run_on(Pool::Folder, move || {
        Ok(prepare_keep(&vault, &root, &keep, &today))
    })
    .await??;
    write_all(&root_path, files).await?;
    Ok(kept)
}
