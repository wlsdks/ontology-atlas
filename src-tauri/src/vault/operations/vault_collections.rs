use atlas_contract::Operation;
use vault_records::collections::CollectionsFile;

use crate::vault::record_reads::RecordOf;

pub(crate) type VaultCollections = RecordOf<CollectionsFile>;

impl Operation for VaultCollections {
    const NAME: &'static str = "vault_collections";
    const SUMMARY: &'static str = "The concept sets and Library folders a person saved in a vault.";
}
