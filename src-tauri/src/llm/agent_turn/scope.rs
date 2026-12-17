//! The audit scope of each send, counted by Rust from what the turn actually did: the slugs read
//! from successful replies in first-seen order, the body's length, the summed length of the tool
//! results the server answered (wrapper included) and every call's name and target.

/// Lengths as every `agent` audit line on disk, the vault cap and the tool row count them:
/// UTF-16 code units.
pub(crate) fn counted_chars(text: &str) -> usize {
    text.encode_utf16().count()
}

/// The longest target an audit line keeps for one call. Every later send of the turn copies all
/// targets, so a model that names a megabyte path would otherwise grow each line by as much.
pub(crate) const TOOL_TARGET_MAX_BYTES: usize = 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ToolRef {
    pub name: String,
    pub target: String,
}

/// What one send's audit line declares.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SendScope {
    pub nodes: Vec<String>,
    pub prompt_chars: usize,
    pub vault_chars: usize,
    pub tools: Vec<ToolRef>,
}

/// The running count of a turn, from which each send's scope is taken.
#[derive(Debug, Default)]
pub(crate) struct ScopeCount {
    read_slugs: Vec<String>,
    vault_chars: usize,
    tools: Vec<ToolRef>,
}

impl ScopeCount {
    pub(crate) fn note_call(&mut self, name: &str, target: &str, read: &[String], chars: usize) {
        for slug in read {
            if !self.read_slugs.contains(slug) {
                self.read_slugs.push(slug.clone());
            }
        }
        self.vault_chars += chars;
        self.tools.push(ToolRef {
            name: name.to_string(),
            target: target[..target.floor_char_boundary(TOOL_TARGET_MAX_BYTES)].to_string(),
        });
    }

    pub(crate) fn read_slugs(&self) -> &[String] {
        &self.read_slugs
    }

    pub(crate) fn vault_chars(&self) -> usize {
        self.vault_chars
    }

    pub(crate) fn has_calls(&self) -> bool {
        !self.tools.is_empty()
    }

    pub(crate) fn for_body(&self, body: &str) -> SendScope {
        SendScope {
            nodes: self.read_slugs.clone(),
            prompt_chars: counted_chars(body),
            vault_chars: self.vault_chars,
            tools: self.tools.clone(),
        }
    }
}
