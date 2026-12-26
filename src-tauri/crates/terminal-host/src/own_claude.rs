//! What opens as `claude`: the program on the person's search path, or what their shell makes of the
//! word after its startup files.

/// Names the program `claude` of the search path, past every alias and function: in zsh, or in bash.
pub(crate) const ON_THE_PATH: &str = "{ whence -p claude || type -P claude; }";

/// Leaves the program's path in `atlas_file` where it is a script, and nothing where it is Claude Code
/// itself. A program is a script where its first line says so, save Claude Code's own for Node.js. Each
/// pattern of a `case` has both its brackets: bash 3.2 ends `$(` at a lone one.
fn finds_a_script() -> String {
    format!(
        r#"atlas_file=$({ON_THE_PATH}); case $(/usr/bin/head -c 200 "$atlas_file" | /usr/bin/head -n 1 | LC_ALL=C /usr/bin/tr -d '\000') in ('#!'*node*) atlas_file= ;; ('#!'*) ;; (*) atlas_file= ;; esac"#
    )
}

/// `claude` where the program on the search path is Claude Code itself, else `theirs`.
pub(crate) fn what_is_on_the_path() -> String {
    let finds_a_script = finds_a_script();
    format!(
        r#"$(exec 2>/dev/null; {finds_a_script}; [ -z "$atlas_file" ] && echo {CLAUDE_ITSELF} || echo theirs)"#
    )
}

/// Prints one word about the terminal's own `claude`, which the person's shell opens. `shell`: a variable,
/// an alias, a function or a script of the person's holds `CLAUDE_CONFIG_DIR`, so the account is the shell's to
/// decide, perhaps by the folder it is in. `theirs`: it starts another program, brings settings, or is
/// more than Atlas can read. `claude`: Claude Code itself, perhaps with options. It is a guess from the
/// text and decides only which words and figures stand beside that account, never what opens.
///
/// A new line becomes a `;`, or what follows it would look like an option.
pub(crate) fn whose() -> String {
    format!(
        r#"$(exec 2>/dev/null; [ -z "${{CLAUDE_CONFIG_DIR-}}" ] || {{ echo {OF_THE_SHELL}; exit; }}; {}"#,
        reads_the_word()
    )
}

/// The same of a run that is started past every alias and function: an exported folder holds there too, so
/// it is no reason against it.
pub(crate) fn what_the_word_runs() -> String {
    format!("$(exec 2>/dev/null; {}", reads_the_word())
}

fn reads_the_word() -> String {
    const READS: &str = r#"; atlas_alias=$(alias claude | /usr/bin/tr '\n' ';'); atlas_function=$(typeset -f claude | /usr/bin/tr '\n' ';'); case "$atlas_alias$atlas_function$([ -z "$atlas_file" ] || /usr/bin/grep -a -m 1 CLAUDE_CONFIG_DIR "$atlas_file")" in (*CLAUDE_CONFIG_DIR*) echo shell; exit ;; (*--setting*) echo theirs; exit ;; esac; [ -z "$atlas_file" ] && { [ -z "$atlas_alias" ] || printf '%s' "$atlas_alias" | /usr/bin/grep -Eqx "(alias )?claude='?(command )?claude( [-A-Za-z0-9_=.,:/@+]+)*'?;"; } && { [ -z "$atlas_function" ] || printf '%s' "$atlas_function" | /usr/bin/grep -Eqx 'claude \(\) ;?\{ ?;[[:space:]]*command claude( [-A-Za-z0-9_=.,:/@+]+)* "?\$@"?;\}\;'; } && echo claude || echo theirs)"#;
    format!("{}{READS}", finds_a_script())
}

/// What [`whose`] prints.
pub(crate) const OF_THE_SHELL: &str = "shell";
pub(crate) const CLAUDE_ITSELF: &str = "claude";

#[cfg(test)]
mod tests;
