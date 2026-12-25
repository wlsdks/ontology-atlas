//! What the person's shell opens as `claude`, judged by that shell after its startup files.

/// Prints one word. `shell`: an alias, a function or a script of the person's holds
/// `CLAUDE_CONFIG_DIR`, so the account is the shell's to decide, perhaps by the folder it is in, and
/// Atlas guesses none. `theirs`: it starts another program, brings settings, or is more than Atlas can
/// read. `claude`: Claude Code itself, perhaps with options.
///
/// A program is a script where its first line says so, save Claude Code's own for Node.js. A new line
/// becomes a `;`, or what follows it would look like an option. Each pattern of a `case` has both its
/// brackets: bash 3.2 ends `$(` at a lone one.
pub(crate) const WHOSE: &str = r#"$(exec 2>/dev/null; atlas_file=$(whence -p claude || type -P claude); case $(/usr/bin/head -c 200 "$atlas_file" | /usr/bin/head -n 1 | LC_ALL=C /usr/bin/tr -d '\000') in ('#!'*node*) atlas_file= ;; ('#!'*) ;; (*) atlas_file= ;; esac; atlas_alias=$(alias claude | /usr/bin/tr '\n' ';'); atlas_function=$(typeset -f claude | /usr/bin/tr '\n' ';'); case "$atlas_alias$atlas_function$([ -z "$atlas_file" ] || /usr/bin/grep -a -m 1 CLAUDE_CONFIG_DIR "$atlas_file")" in (*CLAUDE_CONFIG_DIR*) echo shell; exit ;; (*--setting*) echo theirs; exit ;; esac; [ -z "$atlas_file" ] && { [ -z "$atlas_alias" ] || printf '%s' "$atlas_alias" | /usr/bin/grep -Eqx "(alias )?claude='?(command )?claude( [-A-Za-z0-9_=.,:/@+]+)*'?;"; } && { [ -z "$atlas_function" ] || printf '%s' "$atlas_function" | /usr/bin/grep -Eqx 'claude \(\) ;?\{ ?;[[:space:]]*command claude( [-A-Za-z0-9_=.,:/@+]+)* "?\$@"?;\}\;'; } && echo claude || echo theirs)"#;

/// What [`WHOSE`] prints.
pub(crate) const OF_THE_SHELL: &str = "shell";
pub(crate) const CLAUDE_ITSELF: &str = "claude";

#[cfg(test)]
mod tests;
