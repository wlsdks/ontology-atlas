//! Which coding agent a `Co-Authored-By` trailer names.

use atlas_contract::wire;

/// An agent program by its product, never a version of its model.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum NamedAgent {
    Claude,
    Codex,
    Cursor,
    Copilot,
    Gemini,
}

impl NamedAgent {
    pub(super) const ALL: [Self; 5] = [
        Self::Claude,
        Self::Codex,
        Self::Cursor,
        Self::Copilot,
        Self::Gemini,
    ];
}

/// Whose addresses only an agent signs with.
fn agent_of_domain(domain: &str) -> Option<NamedAgent> {
    match domain {
        "anthropic.com" => Some(NamedAgent::Claude),
        "openai.com" => Some(NamedAgent::Codex),
        "cursor.com" | "cursor.sh" => Some(NamedAgent::Cursor),
        _ => None,
    }
}

/// A name with one of these words is a tool's.
fn agent_of_word(word: &str) -> Option<NamedAgent> {
    match word {
        "codex" | "openai" => Some(NamedAgent::Codex),
        "cursor" => Some(NamedAgent::Cursor),
        "copilot" => Some(NamedAgent::Copilot),
        _ => None,
    }
}

/// These are also people's names, so one counts alone or before a word of the product.
fn agent_or_person(word: &str) -> Option<NamedAgent> {
    match word {
        "claude" => Some(NamedAgent::Claude),
        "gemini" => Some(NamedAgent::Gemini),
        _ => None,
    }
}

const PRODUCT_WORDS: [&str; 12] = [
    "agent",
    "ai",
    "assist",
    "assistant",
    "bot",
    "cli",
    "code",
    "fable",
    "flash",
    "haiku",
    "opus",
    "sonnet",
];

/// `trailer` is `Name <address>`; the name or the address decides, and nothing else of the message.
pub(super) fn agent_named(trailer: &str) -> Option<NamedAgent> {
    let trailer = trailer.to_ascii_lowercase();
    let (name, address) = trailer.split_once('<').unwrap_or((&trailer, ""));
    let address = address.split('>').next().unwrap_or_default().trim();
    let (account, domain) = address.rsplit_once('@').unwrap_or((address, ""));
    // GitHub's own address of an account: `198982749+Copilot@users.noreply.github.com`.
    let login = account.split_once('+').map_or(account, |(_, login)| login);
    let is_login = domain == "users.noreply.github.com";
    agent_of_domain(domain)
        .or_else(|| agent_of_name(name))
        .or_else(|| is_login.then(|| agent_of_name(login)).flatten())
}

fn agent_of_name(name: &str) -> Option<NamedAgent> {
    let words: Vec<&str> = name
        .split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    if let Some(agent) = words.iter().find_map(|word| agent_of_word(word)) {
        return Some(agent);
    }
    let (at, agent) = words
        .iter()
        .enumerate()
        .find_map(|(at, word)| Some((at, agent_or_person(word)?)))?;
    let is_product = words.get(at + 1).map_or(at == 0, |next| {
        PRODUCT_WORDS.contains(next) || next.starts_with(|letter: char| letter.is_ascii_digit())
    });
    is_product.then_some(agent)
}

#[cfg(test)]
mod tests {
    use super::{NamedAgent, agent_named};

    #[test]
    fn an_agent_is_told_by_its_name_or_address_and_a_person_of_that_name_is_not() {
        for (trailer, agent) in [
            (
                "Claude Opus 5.5 (1M context) <noreply@anthropic.com>",
                NamedAgent::Claude,
            ),
            ("Claude <claude@example.invalid>", NamedAgent::Claude),
            ("Codex <codex@openai.com>", NamedAgent::Codex),
            ("Cursor <cursoragent@cursor.com>", NamedAgent::Cursor),
            ("GitHub Copilot <copilot@github.com>", NamedAgent::Copilot),
            (
                "swe-agent[bot] <198982749+Copilot@users.noreply.github.com>",
                NamedAgent::Copilot,
            ),
            (
                "gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>",
                NamedAgent::Gemini,
            ),
            ("Gemini 2.5 Pro", NamedAgent::Gemini),
        ] {
            assert_eq!(agent_named(trailer), Some(agent), "{trailer}");
        }
        for person in [
            "Claude Martin <claude.martin@example.invalid>",
            "Jean Claude <jean@example.invalid>",
            "Kim <kim@example.invalid>",
            "Kim <kim@notopenai.com>",
            "",
        ] {
            assert_eq!(agent_named(person), None, "{person}");
        }
    }
}
