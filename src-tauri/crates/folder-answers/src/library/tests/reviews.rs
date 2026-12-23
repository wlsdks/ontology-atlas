//! When a saved answer asks to be looked at again, on folders of the documents a small shop keeps.

#![expect(
    clippy::disallowed_methods,
    reason = "the repository's own fixtures and samples, not a person's folder"
)]

use std::path::Path;

use serde_json::Value;

use super::*;

const HOUR_MS: i64 = 3_600_000;
/// What the answers below record as the time they were written.
const ASKED: &str = "2026-10-21T09:00:00Z";

fn asked_ms() -> i64 {
    answer_format::iso_time::parse_iso(ASKED).unwrap()
}

/// A saved answer to `question` that cites `cited` as they are in `files` and knew every source of
/// `files`. `linked` are the wiki pages it names.
pub(super) fn saved(
    question: &str,
    files: &[(&str, &str)],
    cited: &[&str],
    linked: &[&str],
) -> String {
    let known = files
        .iter()
        .filter(|(path, _)| path.starts_with("sources/"));
    let scope: String = known.map(|(path, _)| format!("  - {path}\n")).collect();
    let sources: String = cited.iter().map(|path| format!("  - {path}\n")).collect();
    let observed: String = cited
        .iter()
        .map(|path| {
            let (_, text) = files.iter().find(|(held, _)| held == path).unwrap();
            format!("  {path}: {}\n", sha256_hex(text.as_bytes()))
        })
        .collect();
    let links: String = linked.iter().map(|slug| format!(" [[{slug}]]")).collect();
    format!(
        "---\ntitle: \"{question}\"\ncompiled_at: {ASKED}\nsources:\n{sources}answer_question: \"{question}\"\nanswer_observed_at: \"{ASKED}\"\nanswer_scope_sources:\n{scope}answer_source_observations:\n{observed}---\n\n## Summary\n\nAn answer.{links}\n"
    )
}

/// The folder an hour after its answers were saved, with what was written `later`.
pub(super) struct Shop {
    files: BTreeMap<String, (i64, String)>,
}

impl Shop {
    pub(super) fn of(files: &[(&str, &str)], answers: &[(&str, String)]) -> Self {
        let answers = answers.iter().map(|(slug, text)| (*slug, text.as_str()));
        let files = files.iter().copied().chain(answers);
        Self {
            files: files
                .map(|(path, text)| (path.to_string(), (asked_ms(), text.to_string())))
                .collect(),
        }
    }

    pub(super) fn later(self, path: &str, text: &str) -> Self {
        self.written(path, text, HOUR_MS)
    }

    /// `path` as it stands so long after the answers were saved.
    fn written(mut self, path: &str, text: &str, after_ms: i64) -> Self {
        self.files
            .insert(path.to_string(), (asked_ms() + after_ms, text.to_string()));
        self
    }

    fn without(mut self, path: &str) -> Self {
        self.files.remove(path);
        self
    }

    /// Every file with one new time, as a clone or a copy of the folder leaves them.
    fn copied(mut self) -> Self {
        for (modified, _) in self.files.values_mut() {
            *modified = asked_ms() + 1000 * HOUR_MS;
        }
        self
    }

    fn open(self) -> Opened {
        let (folder, memory) = open(&self.files);
        Opened {
            libraries: Libraries::new(),
            files: self.files,
            folder,
            _files: memory,
        }
    }

    pub(super) fn reviews(self) -> Vec<AnswerReview> {
        let folder = self.open();
        folder.settled();
        loop {
            match folder.ask(LibraryQuestion::AnswerReviews {}) {
                LibraryReply::AnswerReviews(answer) if answer.is_reading => {}
                LibraryReply::AnswerReviews(answer) => return answer.reviews,
                other => panic!("reviews, not {other:?}"),
            }
        }
    }
}

pub(super) const KO: &[(&str, &str)] = &[
    (
        "sources/환불-규정-2026-09.md",
        "# 온라인 주문 환불 규정 (2026년 9월 개정)\n\n승인일: 2026-09-15\n\n- 환불 신청은 상품을 받은 날부터 14일 안에 받는다.\n- 개봉한 원두는 볶은 날부터 10일 안에만 교환한다.\n- 환불 신청을 확인한 날부터 영업일 3일 안에 돌려준다.\n- 문의: 환불 담당 오지안\n",
    ),
    (
        "sources/고객지원-회의록-2026-10-06.md",
        "# 고객지원 주간 회의 2026-10-06\n\n참석: 오지안, 윤하람, 배도윤\n\n- 9월 환불 41건 가운데 9건이 영업일 3일을 넘겼다.\n- 그중 7건은 창고 확인을 기다리느라 늦었다.\n- 윤하람: 20만 원이 넘는 환불은 창고 확인 전에 먼저 돌려주면 안 되나? 오지안이 재무와 이야기해 보기로 했다.\n",
    ),
    (
        "sources/창고-인터뷰.txt",
        "창고 담당 배도윤 인터뷰 (2026-10-20)\n\n반품 상자는 하루에 열 개쯤 온다.\n오전에는 출고가 많아서 상자를 오후에 연다.\n저울이 하나라서 상자가 몰리면 다음 날로 넘어간다.\n",
    ),
    (
        "sources/원두-보관-안내.md",
        "# 원두 보관 안내\n\n- 볶은 원두는 18도에서 22도 사이에서 둔다.\n- 볶은 지 30일이 지난 원두는 팔지 않는다.\n- 봉투에는 볶은 날과 담당자 이름을 적는다.\n",
    ),
];
const KO_DECISION: &str = "# 환불 결정 2026-11-03\n\n승인: 대표 한서윤\n협의: 재무 임도현\n\n20만 원이 넘는 환불도 창고 확인 뒤에 돌려준다. 먼저 돌려주지 않는다.\n대신 창고는 11월 10일부터 20만 원이 넘는 상자를 온 날 먼저 확인한다.\n";
const KO_PHONES: &str =
    "# 직원 연락 순서\n\n1. 매장: 정유나 010-0000-1101\n2. 환불 담당: 오지안 010-0000-1103\n";
const KO_DINNER: &str = "# 연말 회식\n\n12월 18일 저녁 7시, 매장 건너편 식당.\n못 오는 사람은 정유나에게 먼저 말해 주세요.\n";
const KO_QUESTION: &str = "환불은 며칠 안에 끝나나요?";

pub(super) const EN: &[(&str, &str)] = &[
    (
        "sources/refund-policy-2026-09.md",
        "# Online refund policy (September 2026)\n\nApproved: 2026-09-15.\n\n- A refund can be asked for within 14 days of delivery.\n- Opened beans are exchanged only within 10 days of roasting.\n- Refunds are paid within 3 working days of the request being confirmed.\n- Contact: Jian Oh, refunds\n",
    ),
    (
        "sources/support-meeting-2026-10-06.md",
        "# Customer support weekly meeting, 2026-10-06\n\n- 9 of the 41 refunds in September took more than 3 working days.\n- 7 of those waited for the warehouse to check the box.\n- Haram: could we pay refunds over $150 before the warehouse check? Jian will talk to finance.\n",
    ),
    (
        "sources/warehouse-interview.txt",
        "Interview with Doyun Bae, warehouse (2026-10-20)\n\nAbout ten returned boxes come in a day.\nMornings are for sending orders, so boxes are opened in the afternoon.\nThere is one scale, so a busy day runs over to the next.\n",
    ),
    (
        "sources/bean-storage.md",
        "# Keeping roasted beans\n\n- Keep roasted beans between 18 and 22 degrees.\n- Do not sell beans more than 30 days after roasting.\n- Write the roasting date and your name on the bag.\n",
    ),
];
const EN_DECISION: &str = "# Refund decision 2026-11-03\n\nApproved by Hana Seo. Finance: Dohyun Lim.\n\nRefunds over $150 are also paid only after the warehouse check. We do not pay them first.\nFrom November 10 the warehouse checks boxes over $150 on the day they arrive.\n";
const EN_DINNER: &str = "# Year-end dinner\n\nDecember 18, 7 pm, the place across the street.\nTell Yuna if you cannot come.\n";
const EN_QUESTION: &str = "How long does a refund take?";

const ANSWER: &str = "wiki/answers/2026-10-21-refund.md";

/// The Korean folder with its refund answer, which cites the rule and links the page about it.
fn ko() -> Shop {
    let page = "---\ntitle: 환불\ncompiled_at: 2026-10-20T00:00:00Z\nsources:\n  - sources/환불-규정-2026-09.md\n---\n\n환불 규정.\n";
    let answer = saved(KO_QUESTION, KO, &[KO[0].0], &["wiki/refund"]);
    let mut files = KO.to_vec();
    files.push(("wiki/refund.md", page));
    Shop::of(&files, &[(ANSWER, answer)])
}

#[test]
fn a_new_source_asks_for_a_review_only_when_it_is_about_the_question() {
    let folders = [
        (
            KO,
            KO_QUESTION,
            ("sources/환불-결정-2026-11-03.md", KO_DECISION),
            ("sources/연말-회식.md", KO_DINNER),
        ),
        (
            EN,
            EN_QUESTION,
            ("sources/refund-decision-2026-11-03.md", EN_DECISION),
            ("sources/dinner.md", EN_DINNER),
        ),
    ];
    for (files, question, decision, dinner) in folders {
        let shop = || {
            let answer = saved(question, files, &[files[0].0], &[]);
            Shop::of(files, &[(ANSWER, answer)])
        };
        assert!(shop().reviews().is_empty());
        let with_dinner = shop().later(dinner.0, dinner.1);
        assert!(with_dinner.reviews().is_empty(), "{question}");
        let with_both = shop()
            .later(dinner.0, dinner.1)
            .later(decision.0, decision.1);
        let reviews = with_both.reviews();
        assert_eq!(reviews.len(), 1, "{question}");
        assert_eq!(names(&reviews[0].arrived), [decision.0]);
        assert!(reviews[0].changed.is_empty() && reviews[0].missing.is_empty());
    }
}

#[test]
fn a_changed_or_vanished_citation_and_a_page_written_again_ask_for_a_review() {
    let rule = KO[0].0;
    let changed = ko().later(rule, "# 환불 규정\n\n환불은 영업일 1일 안에 돌려준다.\n");
    assert_eq!(names(&changed.reviews()[0].changed), [rule]);
    let gone = ko().without(rule).reviews();
    assert_eq!(names(&gone[0].missing), [rule]);
    // Another run wrote the page again, or a person edited it.
    let recompiled = "---\ntitle: 환불\ncompiled_at: 2026-10-21T10:00:00Z\n---\n\n환불 규정.\n";
    let edited = "---\ntitle: 환불\n---\n\n고친 환불 규정.\n";
    for text in [recompiled, edited] {
        let reviews = ko().later("wiki/refund.md", text).reviews();
        assert_eq!(names(&reviews[0].pages), ["wiki/refund"]);
    }
}

#[test]
fn a_changed_source_it_does_not_cite_asks_only_when_it_is_about_the_question() {
    let meeting = "# 회의\n\n환불은 며칠 안에 끝나나요? 환불은 이틀 안에 끝낸다.\n";
    let reviews = ko().later(KO[1].0, meeting).reviews();
    assert_eq!(names(&reviews[0].changed), [KO[1].0]);
    let beans = ko().later(KO[3].0, "# 원두 보관 안내\n\n- 원두는 20도에서 둔다.\n");
    assert!(beans.reviews().is_empty());
}

/// One minute was once allowed for files a copy writes together, and an edit in it was lost.
#[test]
fn a_source_changed_the_moment_after_the_answer_was_saved_asks() {
    for after_ms in [1, 5_000, 59_000] {
        let changed = ko().written(KO[1].0, "# 회의\n\n환불은 이틀 안에 끝낸다.\n", after_ms);
        assert_eq!(
            names(&changed.reviews()[0].changed),
            [KO[1].0],
            "{after_ms}"
        );
    }
    let before = ko().written(KO[1].0, "# 회의\n\n환불은 이틀 안에 끝낸다.\n", -1);
    assert!(before.reviews().is_empty());
}

#[test]
fn a_copied_folder_asks_for_nothing() {
    assert!(ko().copied().reviews().is_empty());
}

/// Words cannot say what these are about, so the person is asked.
#[test]
fn a_source_words_cannot_judge_asks_for_a_review() {
    for (path, text) in [
        ("sources/scan.pdf", "%PDF-1.7"),
        ("sources/refund.md", EN_DECISION),
        ("sources/numbers.csv", "2026-10,934\n2026-11,951\n"),
    ] {
        let reviews = ko().later(path, text).reviews();
        assert_eq!(reviews.len(), 1, "{path}");
        assert_eq!(names(&reviews[0].arrived), [path]);
    }
    assert!(ko().later("sources/empty.md", "").reviews().is_empty());
    // Japanese is written without spaces, so its words are not told apart.
    let answer = saved("返金は何日で終わりますか", KO, &[KO[0].0], &[]);
    let shop = Shop::of(KO, &[(ANSWER, answer)]);
    assert_eq!(shop.later("sources/new.md", KO_PHONES).reviews().len(), 1);
}

/// An answer another one replaced asks for nothing, whatever moved.
#[test]
fn only_a_current_answer_asks() {
    let old = saved(KO_QUESTION, KO, &[KO[0].0], &[]);
    let new = old.replacen(
        "answer_question",
        "answer_thread: wiki/answers/a\nanswer_previous: wiki/answers/a\nanswer_question",
        1,
    );
    let answers = [("wiki/answers/a.md", old), ("wiki/answers/b.md", new)];
    let shop = Shop::of(KO, &answers).later("sources/new.md", KO_DECISION);
    let reviews = shop.reviews();
    let asking: Vec<&str> = reviews.iter().map(|review| &*review.slug).collect();
    assert_eq!(asking, ["wiki/answers/b"]);
}

/// One question and the sources of its folder a person would call about it.
struct Judged {
    question: String,
    about: Vec<String>,
}

fn judged(question: &str, about: &[&str]) -> Judged {
    Judged {
        question: question.to_string(),
        about: about
            .iter()
            .map(|name| format!("sources/{name}.md"))
            .collect(),
    }
}

/// How many sources are named, as `(named, all)`: of those about the question, of the others in its
/// writing, and of the others in another. Every source counts as new to every question.
fn measure(files: &[(String, String)], asked: &[Judged]) -> [(usize, usize); 3] {
    let is_korean = |text: &str| {
        let hangul = text.chars().filter(|it| ('가'..='힣').contains(it));
        hangul.count() > text.chars().filter(char::is_ascii_alphabetic).count()
    };
    let files: Vec<(&str, &str)> = files
        .iter()
        .map(|(path, text)| (path.as_str(), text.as_str()))
        .collect();
    let slugs: Vec<String> = (0..asked.len())
        .map(|at| format!("wiki/answers/{at:03}.md"))
        .collect();
    let answers: Vec<(&str, String)> = slugs
        .iter()
        .zip(asked)
        .map(|(slug, judged)| (slug.as_str(), saved(&judged.question, &[], &[], &[])))
        .collect();
    let reviews = Shop::of(&files, &answers).reviews();
    let mut counts = [(0, 0); 3];
    for (slug, judged) in slugs.iter().zip(asked) {
        let review = reviews
            .iter()
            .find(|review| slug.strip_suffix(".md") == Some(&*review.slug));
        for (path, text) in &files {
            let is_about = judged.about.iter().any(|about| about == path);
            let is_named =
                review.is_some_and(|review| review.arrived.iter().any(|named| **named == **path));
            let group = match is_about {
                true => 0,
                false if is_korean(text) == is_korean(&judged.question) => 1,
                false => 2,
            };
            let count = &mut counts[group];
            count.0 += usize::from(is_named);
            count.1 += 1;
        }
    }
    counts
}

pub(super) fn repository(path: &str) -> std::path::PathBuf {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    root.join(path)
}

/// The rule, held to what it was chosen on: every source about a question is found, at the price of
/// some that are not.
#[test]
fn every_source_about_a_question_is_found() {
    let read = |path: &str| -> Value {
        serde_json::from_slice(&std::fs::read(repository(path)).unwrap()).unwrap()
    };
    let vault = read("tests/fixtures/meaning-search/vault.json");
    let sources: Vec<(String, String)> = vault["files"]
        .as_object()
        .unwrap()
        .iter()
        .filter(|(path, _)| path.starts_with("sources/"))
        .map(|(path, text)| (path.clone(), text.as_str().unwrap().to_string()))
        .collect();
    let questions = read("tests/fixtures/meaning-search/questions.json");
    let asked: Vec<Judged> = questions["questions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|asked| Judged {
            question: asked["question"].as_str().unwrap().to_string(),
            about: asked["gold"]
                .as_array()
                .unwrap()
                .iter()
                .map(|path| path.as_str().unwrap().to_string())
                .filter(|path| path.starts_with("sources/"))
                .collect(),
        })
        .filter(|judged| !judged.about.is_empty())
        .collect();
    let [(found, about), (marked, others), (unsure, foreign)] = measure(&sources, &asked);
    assert_eq!((found, about), (21, 21));
    assert!(marked * 10 <= others * 3, "{marked} of {others}");
    assert_eq!(unsure, foreign, "words cannot judge another writing");
    let samples = [
        (
            "samples/storefront.ko",
            [
                judged(
                    "환불은 언제 되나요?",
                    &["refund", "return-request", "payment-cancel"],
                ),
                judged(
                    "적립금은 어떻게 쌓이나요?",
                    &["points-accrual", "loyalty-point"],
                ),
                judged(
                    "재고는 언제 예약되나요?",
                    &["stock-reservation", "stock-tracking"],
                ),
                judged("주문 일부만 취소할 수 있나요?", &["order-partial-cancel"]),
            ],
        ),
        (
            "samples/storefront",
            [
                judged(
                    "When is a refund paid after a return is received?",
                    &["refund", "return-request", "payment-cancel"],
                ),
                judged(
                    "How are loyalty points earned?",
                    &["points-accrual", "loyalty-point"],
                ),
                judged(
                    "How is stock reserved at checkout?",
                    &["stock-reservation", "stock-tracking", "checkout"],
                ),
                judged(
                    "Can a customer cancel part of an order?",
                    &["order-partial-cancel"],
                ),
            ],
        ),
    ];
    for (folder, asked) in samples {
        let mut files = Vec::new();
        for entry in std::fs::read_dir(repository(folder).join("capabilities")).unwrap() {
            let entry = entry.unwrap();
            let name = entry.file_name().to_string_lossy().into_owned();
            let text = std::fs::read_to_string(entry.path()).unwrap();
            files.push((format!("sources/{name}"), text));
        }
        let [(found, about), (marked, others), _] = measure(&files, &asked);
        assert_eq!(found, about, "{folder}");
        assert!(marked * 5 <= others * 3, "{folder}: {marked} of {others}");
    }
}
