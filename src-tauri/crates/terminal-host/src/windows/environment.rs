//! The environment a program in a terminal starts with: that of the person's login, and which terminal it is in.

use std::ffi::{OsStr, OsString};
use std::io;
use std::os::windows::ffi::OsStrExt as _;
use std::path::{Path, PathBuf};

use super::account::{Account, value_of, variables_of_the_login};

/// Where an agent's own installer puts it, which only advises to add the folder to the search path.
const OF_THE_INSTALLER: &str = r".local\bin";

/// Read by programs to know which terminal they run in.
const OF_THE_TERMINAL: [(&str, &str); 3] = [
    ("TERM", "xterm-256color"),
    ("COLORTERM", "truecolor"),
    ("TERM_PROGRAM", "Ontology_Atlas"),
];

#[derive(Clone)]
pub(crate) struct Environment(Vec<(OsString, OsString)>);

impl Environment {
    pub(crate) fn of(account: &Account) -> io::Result<Self> {
        let mut environment = Self(variables_of_the_login()?);
        if environment.get("USERPROFILE") != Some(account.home.as_os_str()) {
            environment.moves_to(account);
        }
        for (name, value) in OF_THE_TERMINAL {
            environment.set(name, value);
        }
        Ok(environment)
    }

    /// For a home that is not the login's, whose folders are not to be read then.
    fn moves_to(&mut self, account: &Account) {
        self.set("USERPROFILE", &account.home);
        self.set("USERNAME", &account.name);
        self.set("APPDATA", account.home.join(r"AppData\Roaming"));
        self.set("LOCALAPPDATA", account.home.join(r"AppData\Local"));
        self.0.retain(|(name, _)| {
            !name.eq_ignore_ascii_case("HOMEDRIVE") && !name.eq_ignore_ascii_case("HOMEPATH")
        });
    }

    #[cfg(test)]
    pub(crate) const fn none() -> Self {
        Self(Vec::new())
    }

    pub(crate) fn get(&self, name: &str) -> Option<&OsStr> {
        value_of(&self.0, name)
    }

    pub(crate) fn set(&mut self, name: &str, value: impl AsRef<OsStr>) {
        self.0.retain(|(one, _)| !one.eq_ignore_ascii_case(name));
        self.0.push((name.into(), value.as_ref().to_owned()));
    }

    /// The folders a program is looked for in, that of the installer last. One that is not named whole would
    /// be found from the folder of the work, so it is left out.
    pub(crate) fn folders_of_programs(&self, account: &Account) -> Vec<PathBuf> {
        let named = self.get("PATH").unwrap_or_default();
        let folders = std::env::split_paths(named).filter(|folder| folder.is_absolute());
        folders
            .chain([account.home.join(OF_THE_INSTALLER)])
            .collect()
    }

    /// As a start of a program reads it: sorted by name whatever the case, each ended by a zero.
    pub(crate) fn block(&self) -> Vec<u16> {
        let mut sorted: Vec<_> = self.0.iter().collect();
        sorted.sort_by_key(|(name, _)| name.to_ascii_uppercase());
        let mut block: Vec<u16> = Vec::new();
        for (name, value) in sorted {
            block.extend(name.encode_wide());
            block.push(u16::from(b'='));
            block.extend(value.encode_wide());
            block.push(0);
        }
        block.push(0);
        block
    }
}

/// Where the system keeps its own programs, whatever a search path says.
pub(crate) fn of_the_system(environment: &Environment, program: &str) -> PathBuf {
    let root = environment.get("SystemRoot");
    let root = root.unwrap_or_else(|| OsStr::new(r"C:\Windows"));
    Path::new(root).join("System32").join(program)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn account() -> Account {
        Account {
            name: "sam".into(),
            home: r"C:\a home\한".into(),
            shell: "powershell.exe".into(),
        }
    }

    #[test]
    fn another_home_names_none_of_the_login_s_folders() {
        let own = std::env::var("USERPROFILE").unwrap();
        let environment = Environment::of(&account()).unwrap();
        for name in ["USERPROFILE", "APPDATA", "LOCALAPPDATA"] {
            let value = environment.get(name).unwrap().to_string_lossy();
            assert!(value.starts_with(r"C:\a home\한"), "{name}={value}");
            assert!(!value.contains(&own));
        }
        assert_eq!(environment.get("term").unwrap(), "xterm-256color");
        assert!(environment.get("SystemRoot").is_some());
    }

    #[test]
    fn a_program_is_looked_for_in_whole_folders_and_last_where_the_installer_puts_it() {
        let mut environment = Environment::none();
        environment.set("Path", r"C:\one;.;tools;D:\two");
        let folders = environment.folders_of_programs(&account());
        let expected = [r"C:\one", r"D:\two", r"C:\a home\한\.local\bin"];
        assert_eq!(folders, expected.map(PathBuf::from));
    }

    #[test]
    fn a_block_is_sorted_and_ends_with_two_zeros() {
        let mut environment = Environment::none();
        environment.set("b", "2");
        environment.set("A", "1");
        environment.set("B", "3");
        let block = String::from_utf16(&environment.block()).unwrap();
        assert_eq!(block, "A=1\0B=3\0\0");
    }
}
