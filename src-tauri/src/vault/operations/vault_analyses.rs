use std::time::Duration;

use analysis_archive_format::AnalysisArchive;
use atlas_contract::{Budget, Fetch, Fetches, Halt, Operation, Subject};
use vault_records::analyses::{Analyses, FILES_TOLD};
use vault_records::log::Pass;

use crate::vault::reads::Reads;
use crate::vault::record_reads::{RecordFailure, VaultRecordAsked};

pub(crate) struct VaultAnalyses;

impl Operation for VaultAnalyses {
    const NAME: &'static str = "vault_analyses";
    const SUMMARY: &'static str = "The newest answers agents gave from the map of a vault.";
}

impl Fetch for VaultAnalyses {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = VaultRecordAsked;
    type Output = Analyses;
    type Failure = RecordFailure;

    fn subject(asked: &VaultRecordAsked) -> Option<Subject> {
        Some(asked.vault_path.subject())
    }
}

impl Fetches<VaultAnalyses> for Reads {
    fn fetch(
        &self,
        asked: VaultRecordAsked,
        budget: &Budget,
    ) -> Result<Analyses, Halt<RecordFailure>> {
        let vault = asked
            .vault_path
            .granted()
            .map_err(|refused| Halt::Refused(RecordFailure::Vault(refused)))?;
        let archive = AnalysisArchive::beside(&vault.sidecar());
        let newest = archive.newest(FILES_TOLD).map_err(|error| {
            log::debug!("the analysis archive was not listed: {error}");
            Halt::Refused(RecordFailure::Unreadable)
        })?;
        let read = |name: &str| {
            archive.read_file(name).inspect_err(|fault| {
                log::debug!("an analysis record was not read: {fault}");
            })
        };
        match Analyses::of(newest, read, || budget.left().is_err()) {
            Pass::ToTheEnd(told) => Ok(told),
            Pass::OutOfTime => Err(Halt::Late),
        }
    }
}
