use super::super::drawing::width;
use super::super::words::ROWS;
use super::*;

const LANGUAGES: [Language; 4] = [
    Language::English,
    Language::Korean,
    Language::Japanese,
    Language::Chinese,
];
const ALL: [Says; 6] = [
    Says::Add,
    Says::SwitchOn,
    Says::OnlyChosenApps,
    Says::Allowed(Then::GoesOn),
    Says::Allowed(Then::PersonGoesOn),
    Says::Allowed(Then::Nothing),
];
const HIGH: f64 = 900.0;

fn laid_out(says: Says, language: Language, room: f64) -> Layout {
    let setting = Setting {
        language,
        width: &width,
        room,
    };
    layout(says, &setting)
}

fn spoken(says: Says) -> Vec<String> {
    let parts = laid_out(says, Language::Korean, HIGH).parts;
    parts.into_iter().map(|part| part.spoken).collect()
}

fn drawn_words(layout: &Layout) -> Vec<&str> {
    let drawn = layout.parts.iter().flat_map(|part| &part.draws);
    let words = drawn.filter_map(|drawn| match drawn {
        Drawn::Words { words, .. } => Some(words.as_str()),
        _ => None,
    });
    words.collect()
}

fn holds(one: NSRect, other: NSRect) -> bool {
    let right = |frame: NSRect| frame.origin.x + frame.size.width;
    let foot = |frame: NSRect| frame.origin.y + frame.size.height;
    one.origin.x <= other.origin.x
        && one.origin.y <= other.origin.y
        && right(one) >= right(other)
        && foot(one) >= foot(other)
}

#[test]
fn a_first_permission_shows_three_steps_and_that_the_open_page_is_not_the_end() {
    let says = spoken(Says::Add);
    assert_eq!(
        says,
        [
            "Ontology Atlas",
            "닫기",
            "여기서 세 단계만 하면 돼요",
            "시스템 설정이 열린 것만으로는 아직 허락되지 않아요. 처음 한 번만 하면 돼요.",
            "1. 추가(+)를 누르고 Atlas Hand를 고르세요",
            "2. ‘시스템 보호 기능 오버라이드’를 누르세요. ‘앱 선택’을 누르면 앱이 늘 때마다 다시 와야 해요",
            "3. 확인 다섯 개를 모두 누르고, 왼쪽 아래 허용. 다섯 개를 다 눌러야 허용이 켜지고, 허용까지 눌러야 끝나요",
            "",
            "왜 이렇게 많이 묻나요?",
            "macOS 27.3부터 새로 허락하는 앱은 모두 이렇게 물어봐요. 허락한 뒤에도 Atlas는 새 앱을 쓰기 전에 먼저 물어봐요.",
        ]
    );
    let layout = laid_out(Says::Add, Language::Korean, HIGH);
    let words = drawn_words(&layout);
    assert_eq!(words.iter().filter(|word| **word == "확인").count(), ROWS);
    assert!(words.contains(&"‘시스템 및 앱 보호 기능 오버라이드’ 허용"));
}

#[test]
fn an_older_macos_has_a_switch_and_no_pictures() {
    let says = spoken(Says::SwitchOn);
    assert_eq!(
        says.get(2..).expect("more than its head"),
        [
            "한 번만 허락하면 돼요",
            "목록에서 Atlas Hand를 켜세요",
            "암호나 지문으로 확인하세요",
            "",
            "허락되면 이 창은 저절로 닫혀요",
        ]
    );
}

#[test]
fn chosen_apps_alone_lead_to_taking_it_off_and_adding_it_again() {
    let says = spoken(Says::OnlyChosenApps);
    assert_eq!(
        says.get(2..).expect("more than its head"),
        [
            "지금은 고른 앱만 돼요",
            "모든 앱에 쓰려면 뺐다가 다시 추가하세요.",
            "Atlas Hand를 고르고 제거(−)를 누르세요",
            "추가(+)를 누르세요",
            "‘최근 요청’에서 Atlas Hand를 고르세요",
            "‘시스템 보호 기능 오버라이드’를 누르세요. ‘앱 선택’은 고른 앱만 허락해요",
            "암호나 지문으로 확인하세요",
            "",
            "고른 앱만 쓰기",
        ]
    );
}

#[test]
fn allowed_says_what_goes_on_only_where_something_does() {
    let ends = |then| spoken(Says::Allowed(then)).split_off(2);
    let atlas_asks = "새 앱을 쓸 때는 Atlas가 먼저 물어봐요.";
    assert_eq!(
        ends(Then::GoesOn),
        ["허락됐어요", "하던 일을 이어서 해요.", atlas_asks]
    );
    assert_eq!(
        ends(Then::PersonGoesOn),
        [
            "허락됐어요",
            "대화로 돌아가 ‘이어서 하기’를 눌러 주세요.",
            atlas_asks
        ]
    );
    assert_eq!(ends(Then::Nothing), ["허락됐어요"]);
}

#[test]
fn nothing_is_cut_in_any_language() {
    for language in LANGUAGES {
        for says in ALL {
            let layout = laid_out(says, language, HIGH);
            let whole = NSRect::new(NSPoint::ZERO, layout.size);
            for part in &layout.parts {
                assert!(holds(whole, part.frame), "{language:?} {part:?}");
                for drawn in &part.draws {
                    let Drawn::Words {
                        words,
                        frame,
                        style,
                        ..
                    } = drawn
                    else {
                        continue;
                    };
                    assert!(holds(part.frame, *frame), "{language:?} {words}");
                    let wide = width(words, *style);
                    assert!(
                        wide <= frame.size.width + 1.0,
                        "{language:?} {words}: {wide} in {}",
                        frame.size.width
                    );
                }
            }
        }
    }
}

#[test]
fn a_low_screen_leaves_the_reasons_out_first_and_the_last_picture_never() {
    for language in LANGUAGES {
        let whole = laid_out(Says::Add, language, HIGH);
        assert!(whole.size.height <= HIGH, "{language:?} {:?}", whole.size);
        let less = laid_out(Says::Add, language, whole.size.height - 1.0);
        assert!(less.size.height < whole.size.height);
        let least = laid_out(Says::Add, language, less.size.height - 1.0);
        assert!(
            least.size.height <= 560.0,
            "{language:?} {:?}: a Mac of 1024 by 640 has no more",
            least.size
        );
        let confirms = Phrase::AllowButton.in_(language);
        for layout in [&less, &least] {
            assert!(drawn_words(layout).contains(&confirms));
            assert!(!drawn_words(layout).contains(&Phrase::WhySoMuch.in_(language)));
        }
    }
}
