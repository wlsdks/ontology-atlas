use super::{Language, Phrase};

const OTHERS: [Language; 3] = [Language::Korean, Language::Japanese, Language::Chinese];

#[test]
fn one_and_many_are_said_apart_in_english() {
    let say = |phrase: Phrase<'_>| phrase.say(Language::English);
    for (one, many) in [
        (
            say(Phrase::SpokenWaits { count: 1 }),
            say(Phrase::SpokenWaits { count: 3 }),
        ),
        (
            say(Phrase::IdleProjects { count: 1 }),
            say(Phrase::IdleProjects { count: 3 }),
        ),
        (
            say(Phrase::MoreProjects { count: 1 }),
            say(Phrase::MoreProjects { count: 3 }),
        ),
    ] {
        assert_ne!(one.replace('1', "3"), many);
    }
    assert_eq!(
        say(Phrase::AnswerThere { count: 1 }),
        "Answer in the terminal or app it runs in"
    );
    assert_eq!(
        say(Phrase::AnswerThere { count: 2 }),
        "Answer in the terminals or apps they run in"
    );
}

#[test]
fn a_time_and_a_count_stand_in_every_language() {
    let at = "15:12";
    for language in [Language::English].into_iter().chain(OTHERS) {
        for phrase in [
            Phrase::WaitsForLeave { since: Some(at) },
            Phrase::WaitsForAnswer { since: Some(at) },
            Phrase::LastRead { at },
            Phrase::WasWaiting { at },
            Phrase::Failed { at: Some(at) },
            Phrase::Works { since: Some(at) },
            Phrase::Since { at },
            Phrase::Idle { since: Some(at) },
        ] {
            assert!(phrase.say(language).contains(at), "{phrase:?} {language:?}");
        }
        for phrase in [
            Phrase::ManyWait { count: 7 },
            Phrase::ManyFailed { count: 7 },
            Phrase::ManyWork { count: 7 },
            Phrase::IdleProjects { count: 7 },
            Phrase::MoreProjects { count: 7 },
            Phrase::SpokenWaits { count: 7 },
            Phrase::SpokenUnclear { count: 7 },
            Phrase::SpokenFailed { count: 7 },
            Phrase::SpokenWorks { count: 7 },
        ] {
            assert!(
                phrase.say(language).contains('7'),
                "{phrase:?} {language:?}"
            );
        }
    }
}
