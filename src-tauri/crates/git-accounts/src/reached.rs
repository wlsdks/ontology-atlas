//! Where Git goes for an address once its rules (`url.<base>.insteadOf` and `pushInsteadOf`) had their
//! say. What comes out may hold a token, so it is judged and never shown or logged.

use crate::identity::settings::Settings;

struct Rule<'a> {
    base: &'a str,
    /// The start of an address that `base` stands in for.
    prefix: &'a str,
}

fn rules<'a>(settings: &'a Settings<'_>, last: &str) -> Vec<Rule<'a>> {
    let of_url = settings.of_section("url");
    let rules = of_url.filter_map(|entry| {
        let base = entry.key.strip_prefix("url.")?.strip_suffix(last)?;
        let prefix = std::str::from_utf8(entry.value.as_deref()?).ok()?;
        Some(Rule { base, prefix })
    });
    rules.collect()
}

/// As `alias_url` in Git's `remote.c`: the longest start wins, and of two alike the first.
fn rewritten(url: &str, rules: &[Rule<'_>]) -> Option<String> {
    let mut longest: Option<&Rule<'_>> = None;
    for rule in rules.iter().filter(|rule| url.starts_with(rule.prefix)) {
        if longest.is_none_or(|longest| longest.prefix.len() < rule.prefix.len()) {
            longest = Some(rule);
        }
    }
    let rule = longest?;
    Some(format!("{}{}", rule.base, &url[rule.prefix.len()..]))
}

/// The address a Fetch goes to, and the one a Push goes to where no `pushurl` is set.
pub(crate) fn fetched_and_pushed(settings: &Settings<'_>, url: &str) -> [String; 2] {
    let fetched = rewritten(url, &rules(settings, ".insteadof"));
    let fetched = fetched.unwrap_or_else(|| url.to_string());
    let pushed = rewritten(url, &rules(settings, ".pushinsteadof"));
    [fetched.clone(), pushed.unwrap_or(fetched)]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::identity::test_support::Planted;

    #[test]
    fn an_address_comes_to_what_git_itself_answers() {
        let planted = Planted::new("reached");
        planted.git(&["remote", "add", "origin", "unset"]);
        let rules = [
            ("url.https://github.com/.insteadOf", "gh:"),
            ("url.git@github.com:.insteadOf", "https://github.com/"),
            (
                "url.git@github-work:acme/.insteadOf",
                "https://github.com/acme/",
            ),
            (
                "url.ssh://git@host.example/.pushInsteadOf",
                "https://host.example/",
            ),
            (
                "url.https://kim:tok@host.example/.pushInsteadOf",
                "git://host.example/",
            ),
            ("url.first:.insteadOf", "twice:"),
            ("url.second:.insteadOf", "twice:"),
            ("url.both-fetch:.insteadOf", "both:"),
            ("url.both-push:.pushInsteadOf", "both:"),
            ("url.a.b=c/.insteadOf", "dots:"),
        ];
        for (rule, prefix) in rules {
            let scope = if rule.contains("first") {
                "--global"
            } else {
                "--local"
            };
            planted.git(&["config", "--add", scope, rule, prefix]);
        }
        let surroundings = planted.surroundings();
        for url in [
            "gh:acme/app",
            "https://github.com/acme/app.git",
            "https://github.com/other/app.git",
            "https://host.example/app.git",
            "git://host.example/app.git",
            "twice:app",
            "both:app",
            "dots:app",
            "../app.git",
        ] {
            planted.git(&["config", "remote.origin.url", url]);
            let settings = Settings::read(&planted.work, &surroundings).unwrap();
            let told = |way: &[&str]| {
                let asked = [&["remote", "get-url"], way, &["origin"]].concat();
                planted.git_in(&planted.work, &asked)
            };
            let git = [told(&[]), told(&["--push"])].map(|url| url.trim().to_string());
            assert_eq!(fetched_and_pushed(&settings, url), git, "{url}");
        }
    }
}
