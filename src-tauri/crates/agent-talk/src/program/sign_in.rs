use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "is", rename_all = "camelCase")]
pub enum SignIn {
    /// Not every program names an address, nor for every way to sign in.
    SignedIn {
        address: Option<String>,
    },
    /// The tool uses this setting before any sign-in. Its value is never read. None where the tool
    /// does not say which one.
    Key {
        name: Option<String>,
    },
    SignedOut,
    /// A version whose question can lose a sign-in, or one that could not be read.
    NotAsked,
    /// What opens names the folder of an account itself, so whose account a terminal opens is not
    /// Atlas's to say. `address` is who the tool then said is signed in, where it was asked.
    ShellDecides {
        address: Option<String>,
    },
    /// The tool ended without an answer Atlas can read.
    Unclear,
}

/// Writes the part of a line that tells one step, by its name and what the shell makes of its value.
pub type Tells<'a> = &'a dyn Fn(&str, &str) -> String;

/// What a line needs to put the question.
///
/// `asks` tells `told` as the status, a colon and what was printed. Beside it may stand `folder`, the folder of
/// the account it asked in; `key`, the name of a setting that comes before a sign-in; and `whose`, which is
/// [`OF_THE_SHELL`] where the shell decides. Where it tells no `told`, the program was not asked.
pub struct AsksWho {
    /// Prints where the program is, or nothing.
    pub finds: String,
    /// Runs once its version stands in `$atlas_version`.
    pub asks: String,
}

pub const OF_THE_SHELL: &str = "shell";

pub struct SignInSaid<'a> {
    pub status: &'a str,
    pub told: &'a str,
    pub key: Option<&'a str>,
    pub asked_in: Option<AskedIn<'a>>,
}

/// The folder the shell had for the tool.
#[derive(Clone, Copy)]
pub struct AskedIn<'a> {
    pub folder: &'a str,
    /// For an account of the list nothing is taken for its answer that does not name its folder.
    pub on: super::OnAccount,
}
