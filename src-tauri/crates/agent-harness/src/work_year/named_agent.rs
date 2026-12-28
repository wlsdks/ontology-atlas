//! Whether a `Co-Authored-By` trailer names a coding agent.

/// Domains whose addresses only an agent signs with.
const DOMAINS: [&str; 4] = ["anthropic.com", "openai.com", "cursor.com", "cursor.sh"];
/// A name with one of these words is a tool's.
const TOOLS: [&str; 4] = ["codex", "openai", "cursor", "copilot"];
/// These are also people's names, so one counts alone or before a word of the product.
const ALSO_PEOPLE: [&str; 2] = ["claude", "gemini"];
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
pub(super) fn is_agent(trailer: &str) -> bool {
    let trailer = trailer.to_ascii_lowercase();
    let (name, address) = trailer.split_once('<').unwrap_or((&trailer, ""));
    let address = address.split('>').next().unwrap_or_default().trim();
    let (account, domain) = address.rsplit_once('@').unwrap_or((address, ""));
    if DOMAINS.contains(&domain) || is_tool(name) {
        return true;
    }
    // GitHub's own address of an account: `198982749+Copilot@users.noreply.github.com`.
    let login = account.split_once('+').map_or(account, |(_, login)| login);
    domain == "users.noreply.github.com" && is_tool(login)
}

fn is_tool(name: &str) -> bool {
    let words: Vec<&str> = name
        .split(|letter: char| !letter.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .collect();
    if words.iter().any(|word| TOOLS.contains(word)) {
        return true;
    }
    let Some(at) = words.iter().position(|word| ALSO_PEOPLE.contains(word)) else {
        return false;
    };
    words.get(at + 1).map_or(at == 0, |next| {
        PRODUCT_WORDS.contains(next) || next.starts_with(|letter: char| letter.is_ascii_digit())
    })
}

#[cfg(test)]
mod tests {
    use super::is_agent;

    #[test]
    fn an_agent_is_told_by_its_name_or_address_and_a_person_of_that_name_is_not() {
        for agent in [
            "Claude Opus 5.5 (1M context) <noreply@anthropic.com>",
            "Claude <claude@example.invalid>",
            "Codex <codex@openai.com>",
            "Cursor <cursoragent@cursor.com>",
            "GitHub Copilot <copilot@github.com>",
            "swe-agent[bot] <198982749+Copilot@users.noreply.github.com>",
            "gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>",
            "Gemini 2.5 Pro",
        ] {
            assert!(is_agent(agent), "{agent}");
        }
        for person in [
            "Claude Martin <claude.martin@example.invalid>",
            "Jean Claude <jean@example.invalid>",
            "Kim <kim@example.invalid>",
            "Kim <kim@notopenai.com>",
            "",
        ] {
            assert!(!is_agent(person), "{person}");
        }
    }
}
