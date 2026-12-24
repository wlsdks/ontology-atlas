use std::time::Duration;

use atlas_contract::{
    Budget, FailureClass, FailureCode, Fetch, Fetches, Halt, Operation, Subject, lists_codes, wire,
};
use confined_files::SidecarError;
use vault_records::log::Pass;
use vault_records::sent::{LastLine, ROWS_SHOWN, SENT_LOG, SentLog};

use crate::vault::asked_vault::{AskedVault, VaultRefused};
use crate::vault::reads::Reads;

pub(crate) struct VaultSentLog;

#[wire(input)]
pub(crate) struct VaultSentLogInput {
    vault_path: AskedVault,
}

/// Why nobody can say what was sent, which is not a log with nothing in it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SentLogFailure {
    Vault(VaultRefused),
    /// It was cut under both reads.
    Changed,
    Unreadable,
}

#[lists_codes]
impl FailureCode for SentLogFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::Vault(refused) => refused.code(),
            Self::Changed => "sent-log-changed",
            Self::Unreadable => "sent-log-unreadable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::Vault(refused) => refused.class(),
            Self::Changed => FailureClass::Changed,
            Self::Unreadable => FailureClass::Outside,
        }
    }
}

impl Operation for VaultSentLog {
    const NAME: &'static str = "vault_sent_log";
    const SUMMARY: &'static str = "What left the computer for a model, from a vault's sent log.";
}

impl Fetch for VaultSentLog {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultSentLogInput;
    type Output = SentLog;
    type Failure = SentLogFailure;

    fn subject(input: &VaultSentLogInput) -> Option<Subject> {
        Some(input.vault_path.subject())
    }
}

impl Fetches<VaultSentLog> for Reads {
    fn fetch(
        &self,
        input: VaultSentLogInput,
        budget: &Budget,
    ) -> Result<SentLog, Halt<SentLogFailure>> {
        let vault = input
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(SentLogFailure::Vault(refused)))?;
        let read = settled(|| {
            vault.read_record(SENT_LOG, |log| {
                SentLog::read(log, ROWS_SHOWN, || budget.left().is_err())
            })
        });
        match read {
            Ok(None) => Ok(SentLog::default()),
            Ok(Some(Pass::ToTheEnd((log, _)))) => Ok(log),
            Ok(Some(Pass::OutOfTime)) => Err(Halt::Late),
            Err(error) => {
                log::debug!("the sent log was not read: {error}");
                Err(Halt::Refused(match error {
                    SidecarError::Changed(_) => SentLogFailure::Changed,
                    _ => SentLogFailure::Unreadable,
                }))
            }
        }
    }
}

type Read = Result<Option<Pass<(SentLog, LastLine)>>, SidecarError>;

/// The app writes a request's line again when it ends, so a last line met half written is whole a
/// moment later. One still cut then stays counted as damaged.
fn settled(mut read: impl FnMut() -> Read) -> Read {
    match read() {
        Ok(Some(Pass::ToTheEnd((_, LastLine::Cut)))) => read(),
        told => told,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_log_met_half_written_is_read_once_more_and_no_oftener() {
        for (first, reads) in [(LastLine::Whole, 1), (LastLine::Cut, 2)] {
            let mut asked = 0;
            let told = settled(|| {
                asked += 1;
                Ok(Some(Pass::ToTheEnd((SentLog::default(), first))))
            });
            assert!(told.is_ok());
            assert_eq!(asked, reads, "{first:?}");
        }
    }
}
