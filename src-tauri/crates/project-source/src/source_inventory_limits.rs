//! The bounds of one source probe. `SOURCE_INVENTORY_VERSION` is hashed into every fingerprint, so a
//! change to what a fingerprint covers bumps it and every stored receipt reads as changed once.

pub const SOURCE_INVENTORY_VERSION: &str = "inventory-v3";
/// Folders a walk of a folder without Git descends before it says the inventory was cut.
pub const SOURCE_INVENTORY_MAX_DEPTH: usize = 20;
/// The bytes of changed files one fingerprint reads; past it the inventory is marked cut.
pub const SOURCE_INVENTORY_MAX_HASH_BYTES: u64 = 32 * 1024 * 1024;
/// Folders a walk of a folder without Git never enters: caches and build output, not source.
pub const SOURCE_PRUNE_DIR_NAMES: [&str; 9] = [
    ".git",
    ".next",
    ".turbo",
    ".cache",
    "node_modules",
    "target",
    "dist",
    "build",
    "coverage",
];

#[cfg(test)]
mod tests {
    use super::*;

    /// A receipt minted under one rule reads as changed under another, so these hold the rule
    /// the script server's probe hashed for as long as receipts minted by either side are read.
    #[test]
    fn the_inventory_rule_is_the_one_receipts_were_minted_under() {
        assert_eq!(SOURCE_INVENTORY_VERSION, "inventory-v3");
        assert_eq!(SOURCE_INVENTORY_MAX_DEPTH, 20);
        assert_eq!(SOURCE_INVENTORY_MAX_HASH_BYTES, 32 * 1024 * 1024);
        let mut pruned = SOURCE_PRUNE_DIR_NAMES;
        pruned.sort_unstable();
        assert_eq!(
            pruned,
            [
                ".cache",
                ".git",
                ".next",
                ".turbo",
                "build",
                "coverage",
                "dist",
                "node_modules",
                "target",
            ]
        );
    }
}
