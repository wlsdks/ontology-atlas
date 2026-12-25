//! Checked reads inside the one code folder connected to a vault. The page names a vault and a path
//! below the folder; the folder itself comes from the vault's own record and the person's grant.
//!
//! - [`harness_source`]: the files an agent's harness is made of, and the records of experiments.
//! - [`code_reader`]: a window of one code file, and why a path is not shown.
#![deny(unsafe_code)]

#[cfg(test)]
use ::test_folder;

pub mod code_reader;
pub mod harness_source;
