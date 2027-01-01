//! A short English name for a Korean sentence of words developers use every day, so a branch reads
//! in every tool and types on every keyboard. No model is asked: a sentence with other words keeps
//! its own.

use super::{PARTICLES, words};

const NOUNS: &[(&str, &str)] = &[
    ("로그인", "login"),
    ("로그아웃", "logout"),
    ("회원가입", "signup"),
    ("비밀번호", "password"),
    ("사용자", "user"),
    ("회원", "member"),
    ("권한", "permission"),
    ("인증", "auth"),
    ("결제", "payment"),
    ("주문", "order"),
    ("장바구니", "cart"),
    ("상품", "product"),
    ("쿠폰", "coupon"),
    ("할인", "discount"),
    ("배송", "shipping"),
    ("환불", "refund"),
    ("가격", "price"),
    ("금액", "amount"),
    ("합계", "total"),
    ("세금", "tax"),
    ("재고", "stock"),
    ("화면", "screen"),
    ("페이지", "page"),
    ("버튼", "button"),
    ("메뉴", "menu"),
    ("목록", "list"),
    ("표", "table"),
    ("제목", "title"),
    ("설명", "description"),
    ("이름", "name"),
    ("이미지", "image"),
    ("사진", "photo"),
    ("아이콘", "icon"),
    ("색상", "color"),
    ("글꼴", "font"),
    ("크기", "size"),
    ("정렬", "sort"),
    ("필터", "filter"),
    ("입력", "input"),
    ("입력창", "input"),
    ("창", "window"),
    ("팝업", "popup"),
    ("알림", "notification"),
    ("메시지", "message"),
    ("안내", "notice"),
    ("문구", "copy"),
    ("번역", "translation"),
    ("검색", "search"),
    ("결과", "result"),
    ("설정", "settings"),
    ("프로필", "profile"),
    ("댓글", "comment"),
    ("게시글", "post"),
    ("다크", "dark"),
    ("모드", "mode"),
    ("테마", "theme"),
    ("날짜", "date"),
    ("시간", "time"),
    ("달력", "calendar"),
    ("기록", "history"),
    ("파일", "file"),
    ("폴더", "folder"),
    ("업로드", "upload"),
    ("다운로드", "download"),
    ("내보내기", "export"),
    ("가져오기", "import"),
    ("서버", "server"),
    ("데이터베이스", "database"),
    ("데이터", "data"),
    ("캐시", "cache"),
    ("로그", "log"),
    ("에러", "error"),
    ("오류", "error"),
    ("버그", "bug"),
    ("경고", "warning"),
    ("예외", "exception"),
    ("실패", "failure"),
    ("테스트", "test"),
    ("코드", "code"),
    ("함수", "function"),
    ("타입", "type"),
    ("문서", "docs"),
    ("주석", "comments"),
    ("의존성", "dependency"),
    ("라이브러리", "library"),
    ("버전", "version"),
    ("배포", "deploy"),
    ("빌드", "build"),
    ("성능", "performance"),
    ("속도", "speed"),
    ("메모리", "memory"),
    ("보안", "security"),
    ("접근성", "accessibility"),
    ("요청", "request"),
    ("응답", "response"),
    ("연결", "connection"),
    ("링크", "link"),
    ("주소", "address"),
    ("이메일", "email"),
    ("메일", "mail"),
    ("작업", "task"),
    ("상태", "status"),
    ("기능", "feature"),
    ("단축키", "shortcut"),
    ("설치", "install"),
    ("방법", "guide"),
    ("예제", "example"),
    ("샘플", "sample"),
];

/// Nouns of doing, which stand alone or with an ending of "to do".
const DONE_TO: &[(&str, &str)] = &[
    ("추가", "add"),
    ("수정", "fix"),
    ("삭제", "remove"),
    ("제거", "remove"),
    ("정리", "clean-up"),
    ("변경", "change"),
    ("개선", "improve"),
    ("교체", "replace"),
    ("분리", "split"),
    ("이동", "move"),
    ("구현", "implement"),
    ("작성", "write"),
    ("검토", "review"),
    ("확인", "check"),
    ("리팩토링", "refactor"),
    ("리팩터링", "refactor"),
    ("최적화", "optimize"),
    ("업데이트", "update"),
];

/// The stems of a verb, whatever ending follows.
const VERBS: &[(&str, &str)] = &[
    ("고쳐", "fix"),
    ("고치", "fix"),
    ("고칠", "fix"),
    ("만들", "add"),
    ("바꿔", "change"),
    ("바꾸", "change"),
    ("바꿀", "change"),
    ("지워", "remove"),
    ("지우", "remove"),
    ("없애", "remove"),
    ("넣어", "add"),
    ("넣고", "add"),
    ("줄여", "reduce"),
    ("줄이", "reduce"),
    ("옮겨", "move"),
    ("옮기", "move"),
    ("나눠", "split"),
    ("나누", "split"),
    ("합쳐", "merge"),
    ("합치", "merge"),
    ("숨겨", "hide"),
    ("숨기", "hide"),
];

/// Behind a noun, beside [`PARTICLES`].
const ENDS_OF_A_NOUN: [&str; 9] = ["의", "도", "만", "들", "들을", "들이", "와", "과", "랑"];
/// The endings of "to do". The one that leads to "not" is left out: what follows it takes the verb back.
const ENDS_OF_DOING: [&str; 10] = [
    "해",
    "해줘",
    "해주세요",
    "해줘요",
    "하기",
    "하고",
    "하자",
    "해서",
    "할",
    "하는",
];
/// Words that ask, and name nothing.
const ASKING: [&str; 10] = [
    "줘",
    "줘요",
    "주세요",
    "봐",
    "봐줘",
    "좀",
    "한번",
    "부탁해",
    "부탁해요",
    "해줘",
];
const FEWEST_WORDS: usize = 2;

/// What one word of the sentence says.
enum Said {
    Names(Vec<String>),
    /// A word typed in Latin letters, its particle aside.
    Keeps(String),
    Asks(&'static str),
    Nothing,
}

/// The name of `sentence`: what to do first, then to what. `None` where the sentence is not Korean,
/// where no word of it was turned into English, or where fewer than two of its first words are known. A verb counts only when every word is
/// known, since an unknown one may say that it is another thing, or not to be done.
pub(super) fn in_english(sentence: &str) -> Option<Vec<String>> {
    if !sentence.chars().any(is_hangul) {
        return None;
    }
    let mut names = Vec::new();
    let mut verb = None;
    let mut is_turned = false;
    for word in words(sentence) {
        match said(&word) {
            Some(Said::Names(said)) => {
                is_turned = true;
                names.extend(said);
            }
            Some(Said::Keeps(own)) => names.push(own),
            Some(Said::Asks(what)) => verb = verb.or(Some(what)),
            Some(Said::Nothing) => {}
            None => {
                verb = None;
                break;
            }
        }
    }
    if !is_turned && verb.is_none() {
        return None;
    }
    names.dedup();
    let name: Vec<String> = verb.map(str::to_string).into_iter().chain(names).collect();
    (name.len() >= FEWEST_WORDS).then_some(name)
}

fn said(word: &str) -> Option<Said> {
    if ASKING.contains(&word) {
        return Some(Said::Nothing);
    }
    if let Some((_, verb)) = VERBS.iter().find(|(stem, _)| word.starts_with(stem)) {
        return Some(Said::Asks(verb));
    }
    let done = DONE_TO.iter().find_map(|(noun, verb)| {
        let end = word.strip_prefix(noun)?;
        (end.is_empty() || ends_a_noun(end) || ENDS_OF_DOING.contains(&end)).then_some(*verb)
    });
    if let Some(verb) = done {
        return Some(Said::Asks(verb));
    }
    let (own, names) = names_in(word)?;
    Some(match own {
        Some(own) if names.is_empty() => Said::Keeps(own),
        own => Said::Names(own.into_iter().chain(names).collect()),
    })
}

/// The Latin letters a word begins with, and the names the rest is put together from: "login button" may be written as one word.
fn names_in(word: &str) -> Option<(Option<String>, Vec<String>)> {
    let latin = word.find(is_hangul).unwrap_or(word.len());
    let (own, mut rest) = word.split_at_checked(latin)?;
    if !own.is_ascii() {
        return None;
    }
    let own = (!own.is_empty()).then(|| own.trim_end_matches('-').to_string());
    let mut names = Vec::new();
    while !rest.is_empty() && !(ends_a_noun(rest) && (own.is_some() || !names.is_empty())) {
        let known = NOUNS.iter().filter(|(noun, _)| rest.starts_with(noun));
        let (noun, name) = known.max_by_key(|(noun, _)| noun.len())?;
        names.push((*name).to_string());
        rest = rest.strip_prefix(noun)?;
    }
    Some((own, names))
}

fn ends_a_noun(end: &str) -> bool {
    ENDS_OF_A_NOUN.contains(&end) || PARTICLES.iter().any(|(particle, _)| *particle == end)
}

fn is_hangul(character: char) -> bool {
    ('가'..='힣').contains(&character)
}
