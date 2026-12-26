//! What opens as the word of a program: the one on the person's search path, or what their shell makes of the
//! word after its startup files.

use agent_talk::program::{OF_THE_SHELL, on_the_path};

pub(crate) struct ShellWord {
    /// Of letters alone. Each of the three also prints it for the program itself.
    pub(crate) command: &'static str,
    /// Which folder the program keeps an account in.
    pub(crate) folder_variable: &'static str,
    /// The pattern of a `case` for an alias, a function or a script that has it read other settings.
    pub(crate) other_settings: &'static str,
}

impl ShellWord {
    /// Leaves the program's path in `atlas_file` where it is a script, and nothing where it is the program
    /// itself. A program is a script where its first line says so, save one for Node.js, which is how it may be
    /// installed. Each pattern of a `case` has both its brackets: bash 3.2 ends `$(` at a lone one.
    fn finds_a_script(&self) -> String {
        let on_the_path = on_the_path(self.command);
        format!(
            r#"atlas_file=$({on_the_path}); case $(/usr/bin/head -c 200 "$atlas_file" | /usr/bin/head -n 1 | LC_ALL=C /usr/bin/tr -d '\000') in ('#!'*node*) atlas_file= ;; ('#!'*) ;; (*) atlas_file= ;; esac"#
        )
    }

    /// The word where the program on the search path is the program itself, else `theirs`.
    pub(crate) fn what_is_on_the_path(&self) -> String {
        let (finds_a_script, command) = (self.finds_a_script(), self.command);
        format!(
            r#"$(exec 2>/dev/null; {finds_a_script}; [ -z "$atlas_file" ] && echo {command} || echo theirs)"#
        )
    }

    /// Prints one word about what the person's shell opens. `shell`: a variable, an alias, a function or a
    /// script of the person's names the folder of an account, so the account is the shell's to decide, perhaps
    /// by the folder it is in. `theirs`: it starts another program, brings settings, or is more than Atlas can
    /// read. The word: the program itself, perhaps with options. It is a guess from the text and decides only
    /// which words and figures stand beside that account, never what opens.
    ///
    /// A new line becomes a `;`, or what follows it would look like an option.
    pub(crate) fn whose(&self) -> String {
        format!(
            r#"$(exec 2>/dev/null; [ -z "${{{}-}}" ] || {{ echo {OF_THE_SHELL}; exit; }}; {}"#,
            self.folder_variable,
            self.is_read()
        )
    }

    /// The same of a run that is started past every alias and function: an exported folder holds there too, so
    /// it is no reason against it.
    pub(crate) fn what_it_runs(&self) -> String {
        format!("$(exec 2>/dev/null; {}", self.is_read())
    }

    fn is_read(&self) -> String {
        let Self {
            command,
            folder_variable,
            other_settings,
        } = self;
        let finds_a_script = self.finds_a_script();
        format!(
            r#"{finds_a_script}; atlas_alias=$(alias {command} | /usr/bin/tr '\n' ';'); atlas_function=$(typeset -f {command} | /usr/bin/tr '\n' ';'); case "$atlas_alias$atlas_function$([ -z "$atlas_file" ] || /usr/bin/grep -a -m 1 {folder_variable} "$atlas_file")" in (*{folder_variable}*) echo {OF_THE_SHELL}; exit ;; ({other_settings}) echo theirs; exit ;; esac; [ -z "$atlas_file" ] && {{ [ -z "$atlas_alias" ] || printf '%s' "$atlas_alias" | /usr/bin/grep -Eqx "(alias )?{command}='?(command )?{command}( [-A-Za-z0-9_=.,:/@+]+)*'?;"; }} && {{ [ -z "$atlas_function" ] || printf '%s' "$atlas_function" | /usr/bin/grep -Eqx '{command} \(\) ;?\{{ ?;[[:space:]]*command {command}( [-A-Za-z0-9_=.,:/@+]+)* "?\$@"?;\}}\;'; }} && echo {command} || echo theirs)"#
        )
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "shell_word_tests.rs"]
mod tests;
