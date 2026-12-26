use super::{Kept, Language, Phrase, at_closing};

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

#[test]
fn a_closing_says_what_goes_on_each_time_and_that_atlas_stays_once() {
    let at = |is_first, terminals, chats, language| {
        let kept = Kept {
            terminals,
            chats,
            words: false,
        };
        at_closing(is_first, kept, language)
    };
    assert_eq!(at(false, 0, 0, Language::English), None);
    let said = [
        (
            (1, 0),
            "1 terminal keeps running.",
            "터미널 1개가 계속 돌고 있어요.",
        ),
        (
            (0, 2),
            "2 chats keep running.",
            "대화 2개가 계속 돌고 있어요.",
        ),
        (
            (2, 1),
            "2 terminals and 1 chat keep running.",
            "터미널 2개와 대화 1개가 계속 돌고 있어요.",
        ),
    ];
    for ((terminals, chats), english, korean) in said {
        assert_eq!(
            at(false, terminals, chats, Language::English).as_deref(),
            Some(english)
        );
        assert_eq!(
            at(false, terminals, chats, Language::Korean).as_deref(),
            Some(korean)
        );
    }
    let first = at(true, 0, 0, Language::Korean).expect("the first closing says that Atlas stays");
    let both = at(true, 1, 0, Language::Korean).expect("both");
    assert!(both.starts_with("터미널 1개") && both.ends_with(&first));
}

#[test]
fn a_closing_says_that_unsent_words_wait() {
    let kept = |chats| Kept {
        terminals: 0,
        chats,
        words: true,
    };
    let alone = at_closing(false, kept(0), Language::Korean);
    let waits = "저장하거나 보내지 않은 글은 종료할 때까지 남아 있어요.";
    assert_eq!(alone.as_deref(), Some(waits));
    let with_a_chat = at_closing(false, kept(1), Language::Korean);
    let both = format!("대화 1개가 계속 돌고 있어요.\n{waits}");
    assert_eq!(with_a_chat, Some(both));
}
