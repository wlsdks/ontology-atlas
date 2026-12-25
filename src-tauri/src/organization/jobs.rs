//! The jobs a person taught the AI (`docs/specs/2026-12-24-teach-the-ai-a-job.md`): what the
//! operations that read them share, and the command that keeps an answer. The rules are
//! `organization_documents::rules_file`; the answer is undone as every hand write is, by
//! `organization_undo_hand_write`.

use atlas_contract::{FailureClass, FailureCode, List, Text, lists_codes, wire};
use confined_files::VaultRoot;
use organization_documents::{
    AskedBlank, CASES_MAX, HandReceipt, JobCase, KeepRefusal, PresentResult, RulesDocument,
    RulesFolder, SaidWords, Signature, ToKeep, keep_answer,
};
use serde::{Deserialize, Serialize};

use super::hand::{prepare_files, taken, write_all};
use super::{day_of, open};
use crate::coded_error::coded;
use crate::open_vault::{Pool, run_on};
use crate::vault::{AskedVault, VaultRefused};

/// The path of a job's file, `organization/rules/<name>.md`, as an answer named it.
pub(crate) type JobPath = Text<1_024>;
/// The path of a document of the folder, without `.md`.
pub(crate) type DocumentPath = Text<1_024>;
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
    jobs_in(&root_of(asked)?)
}

/// The vault `asked`, opened.
pub(super) fn root_of(asked: &AskedVault) -> Result<VaultRoot, JobFailure> {
    let vault = asked.granted().map_err(JobFailure::Vault)?;
    vault.open().map_err(|_| JobFailure::JobsUnreadable)
}

pub(super) fn jobs_in(root: &VaultRoot) -> Result<RulesFolder, JobFailure> {
    RulesFolder::read(root).map_err(|_| JobFailure::JobsUnreadable)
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
    /// Its result on the page, which the new one starts from.
    now: Option<ResultNow>,
}

/// A result as the page holds it, its blanks as the answer wrote them.
#[wire(input)]
#[derive(Debug, Clone)]
pub(crate) struct ResultNow {
    text: Text<200_000>,
    questions: List<BlankQuestion, 1_000>,
    /// The `rules` of the answer it came with.
    rules: List<u32, 10_000>,
}

/// A blank and the question it has.
#[wire(input)]
#[derive(Debug, Clone)]
pub(crate) struct BlankQuestion {
    /// The blank's name.
    about: Typed,
    question: Typed,
}

impl BlankQuestion {
    pub(super) fn asked(&self) -> Option<AskedBlank> {
        AskedBlank::new(self.about.as_str(), self.question.as_str())
    }
}

/// No more than one request takes.
pub(crate) type CasesAgain = List<CaseAgain, CASES_MAX>;

impl CaseAgain {
    pub(super) fn case(&self) -> Option<JobCase> {
        let note = self.note.as_ref().map(Text::as_str);
        JobCase::again(self.number, self.text.as_str(), note)
    }

    pub(super) fn present(&self) -> Option<(u32, PresentResult)> {
        let now = self.now.as_ref()?;
        let questions = now.questions.as_slice().iter();
        let result = PresentResult::new(
            now.text.as_str(),
            questions.map(|asked| (asked.about.as_str(), asked.question.as_str())),
            now.rules.as_slice().iter().copied(),
        );
        Some((self.number, result))
    }
}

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
        /// The work of the folder it was begun from.
        #[serde(default)]
        work: Option<DocumentPath>,
    },
    Kept {
        job_path: JobPath,
        answer: SaidForm,
    },
    /// New words for a standing entry of a kept job, about the same thing.
    Correction {
        job_path: JobPath,
        replaces: u32,
        /// The words of that entry as the page showed them.
        replaced_words: Text<200_000>,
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
                work,
            } => ToKeep::NewJob {
                name: name.as_str(),
                sentence: sentence.as_str(),
                answer: answer.as_ref().map(SaidForm::words),
                work: work.as_ref().map(Text::as_str),
            },
            Self::Kept { job_path, answer } => ToKeep::Rule {
                path: job_path.as_str(),
                answer: answer.words(),
            },
            Self::Correction {
                job_path,
                replaces,
                replaced_words,
                words,
            } => ToKeep::Correction {
                path: job_path.as_str(),
                replaces: *replaces,
                replaced_words: replaced_words.as_str(),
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
