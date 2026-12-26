/// Whose sign-in a program opens with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OnAccount {
    /// Whichever the person's shell opens.
    TheTerminals,
    /// One of the list, by its folder.
    OfTheList,
}

/// How a line starts the program.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Called {
    /// By the word, as the person would type it.
    ByTheWord,
    /// Past their aliases and functions, on an account of the list.
    OnAnAccount,
    /// Past those too, on the terminal's own account: what they make of the word says whether it would open
    /// something else than they know.
    PastTheirWord,
}

/// In a line, the folder of the chosen account.
pub const ON_THE_ACCOUNT: &str = "atlas_account";
/// In a line, the settings file of the run. Unset or empty where there is none.
pub const SETTINGS_OF_THE_LINE: &str = "atlas_settings";

/// Names the program `command` of the search path, past every alias and function: in zsh, or in bash.
pub fn on_the_path(command: &str) -> String {
    format!("{{ whence -p {command} || type -P {command}; }}")
}
