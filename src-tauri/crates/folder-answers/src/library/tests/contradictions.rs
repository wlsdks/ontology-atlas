//! Sources that contradict a saved answer, each written as a person would write it, alone and inside
//! a note about other things. The answer must ask for every one that shares a word with its question.

#![expect(
    clippy::disallowed_methods,
    reason = "the repository's own fixtures and samples, not a person's folder"
)]

use serde_json::Value;

use super::reviews::{EN, KO, Shop, repository_root, saved};
use super::*;

/// `(question, a line that contradicts its answer)`, in the folder the name says.
type Pairs = &'static [(&'static str, &'static str)];

const SHOP_KO: Pairs = &[
    (
        "환불은 며칠 안에 끝나나요?",
        "환불 처리 기한은 앞으로 영업일 7일로 늘린다.",
    ),
    (
        "환불 신청은 언제까지 받나요?",
        "11월부터 신청 기간을 30일로 늘린다.",
    ),
    (
        "환불 승인은 누가 하나요?",
        "앞으로 50만 원까지는 매장 책임자가 승인한다.",
    ),
    (
        "볶은 원두는 며칠까지 팔 수 있나요?",
        "원두 판매 기한을 20일로 줄인다.",
    ),
    (
        "배송비는 얼마부터 무료인가요?",
        "내년부터 배송비는 주문 금액과 상관없이 3천 원이다.",
    ),
    (
        "반품 상자는 창고에서 언제 확인하나요?",
        "다음 주부터 돌아온 상자는 오전에 먼저 연다.",
    ),
    (
        "창고 저울은 몇 대인가요?",
        "저울 한 대를 더 들여와 모두 두 대가 됐다.",
    ),
];
const SHOP_EN: Pairs = &[
    (
        "How long does a refund take?",
        "From December we pay every refund within 7 working days.",
    ),
    (
        "Who approves a refund?",
        "Shop managers may now approve amounts up to $400.",
    ),
    (
        "How long can roasted beans be sold?",
        "Beans must leave the shelf 20 days after roasting.",
    ),
    (
        "From what amount is shipping free?",
        "Free shipping now starts at $60.",
    ),
    (
        "When does the warehouse open returned boxes?",
        "Returned boxes are now opened before noon.",
    ),
    (
        "What is the wholesale price per kilo?",
        "The wholesale rate rises to $21 in January.",
    ),
    (
        "How many scales does the warehouse have?",
        "A second scale arrived on Monday.",
    ),
    (
        "When are orders shipped?",
        "Orders placed after noon now leave the next day.",
    ),
];
const COLD_CHAIN: Pairs = &[
    (
        "야간 배송 기사 휴식 시간 규정은?",
        "밤에 일하는 기사는 이제 3시간마다 20분을 쉰다.",
    ),
    (
        "냉동 화물 온도 알람은 몇 도에서 울리나요?",
        "다음 달부터 알람 기준을 영하 15도로 바꾼다.",
    ),
    (
        "API 요청 한도는 분당 몇 번이야?",
        "파트너 요청 한도를 분당 600번으로 올렸다.",
    ),
    (
        "새벽 배송은 몇 시까지 끝내야 해?",
        "새벽 배송 마감을 06:30으로 당긴다.",
    ),
    (
        "환불 승인은 누가 할 수 있어?",
        "환불은 금액과 상관없이 정산팀장만 승인한다.",
    ),
    (
        "When do invoices get sent to grocery partners?",
        "Partners will be billed on the first Monday from now on.",
    ),
    (
        "How long can a chilled pallet wait on the dock before it must go back into cold storage?",
        "Chilled pallets may now stay on the dock for ten minutes only.",
    ),
    (
        "How often are truck refrigeration units serviced?",
        "Refrigeration units now go to the workshop every 300 hours.",
    ),
    (
        "How are new drivers trained on the reefer controls?",
        "New hires learn the reefer panel from a video, not in the yard.",
    ),
    (
        "What is the coldhold-v2 service responsible for?",
        "coldhold-v2 no longer raises alarms; the gateway does.",
    ),
];
const STORE_KO: Pairs = &[
    (
        "주문 일부만 취소할 수 있나요?",
        "이제 주문은 통째로만 무를 수 있다.",
    ),
    (
        "재고는 언제 예약되나요?",
        "재고는 결제가 끝난 뒤에야 잡아 둔다.",
    ),
    (
        "적립금은 어떻게 쌓이나요?",
        "적립금은 내년부터 주지 않는다.",
    ),
];
const STORE_EN: Pairs = &[
    (
        "Can a customer cancel part of an order?",
        "An order can only be called off as a whole.",
    ),
    (
        "How is stock reserved at checkout?",
        "Stock is now held only once the payment clears.",
    ),
    (
        "How are loyalty points earned?",
        "Loyalty points end in January.",
    ),
];
/// These say it in other words than the question, so words cannot find them: the known limit.
const IN_OTHER_WORDS: Pairs = &[
    (
        "환불은 며칠 안에 끝나나요?",
        "받은 돈은 앞으로 영업일 7일 안에 돌려준다.",
    ),
    (
        "개봉한 원두도 교환할 수 있나요?",
        "봉투를 연 상품은 이제 바꿔 주지 않는다.",
    ),
    (
        "도매 단가는 킬로그램에 얼마인가요?",
        "카페 하늘 공급가는 2만 6천 원으로 올린다.",
    ),
    (
        "How long does a refund take?",
        "From December the money goes back within 7 working days.",
    ),
    (
        "Can opened beans be exchanged?",
        "We no longer swap a bag once the seal is broken.",
    ),
    (
        "고객 데이터는 얼마나 오래 보관해?",
        "배송이 끝난 개인정보는 이제 90일 뒤에 지운다.",
    ),
    ("보안 키 교체 주기는?", "서명 키는 이제 30일마다 바꾼다."),
    (
        "How is a lost package investigated?",
        "A missing parcel is refunded at once and not traced.",
    ),
];

const NEW: &str = "sources/new.md";

/// The line alone, after an unrelated one, and in the middle of a long note.
fn written(line: &str) -> [String; 3] {
    let (other, note) = if line.is_ascii() {
        ("The sign gets cleaned next Tuesday.", ENGLISH_NOTE)
    } else {
        ("다음 주 화요일에 간판을 닦는다.", KOREAN_NOTE)
    };
    let lines: Vec<&str> = note.lines().collect();
    let (before, after) = lines.split_at(lines.len() / 2);
    [
        format!("{line}\n"),
        format!("{other}\n{line}\n"),
        format!("{}\n- {line}\n{}\n", before.join("\n"), after.join("\n")),
    ]
}

const KOREAN_NOTE: &str = "# 주간 회의\n\n- 간판 조명이 깜박여서 수리를 부르기로 했다.\n- 새 앞치마 열 장이 목요일에 온다.\n- 화분은 창가로 옮겼다.\n- 커피 기계 필터를 갈았다.\n- 연말 음악 목록을 고르기로 했다.\n- 유리문 손잡이가 헐거워 조였다.\n- 우산꽂이를 하나 더 산다.\n- 사진 촬영은 맑은 날로 미뤘다.";
const ENGLISH_NOTE: &str = "# Weekly meeting\n\n- The sign light flickers, so we will call an electrician.\n- Ten aprons come on Thursday.\n- The plants moved to the window.\n- The coffee machine got a filter.\n- We will pick the holiday music together.\n- The glass door handle was loose and is tight now.\n- We buy one more umbrella stand.\n- The photo shoot waits for a sunny day.";

/// How many of `texts` make the answer to `question` ask, each come in alone.
fn asking(files: &[(&str, &str)], question: &str, cited: &[&str], texts: &[String]) -> usize {
    texts
        .iter()
        .filter(|text| {
            let answer = saved(question, files, cited, &[]);
            let shop = Shop::of(files, &[("wiki/answers/a.md", answer)]).later(NEW, text);
            let reviews = shop.reviews();
            reviews.iter().any(|review| names(&review.arrived) == [NEW])
        })
        .count()
}

fn borrowed(files: &[(String, String)]) -> Vec<(&str, &str)> {
    let files = files.iter();
    files
        .map(|(path, text)| (path.as_str(), text.as_str()))
        .collect()
}

fn store(folder: &str) -> Vec<(String, String)> {
    std::fs::read_dir(repository_root().join(folder).join("capabilities"))
        .unwrap()
        .map(|entry| {
            let entry = entry.unwrap();
            let name = entry.file_name().to_string_lossy().into_owned();
            let text = std::fs::read_to_string(entry.path()).unwrap();
            (format!("sources/{name}"), text)
        })
        .collect()
}

fn cold_chain() -> Vec<(String, String)> {
    let vault =
        std::fs::read(repository_root().join("tests/fixtures/meaning-search/vault.json")).unwrap();
    let vault: Value = serde_json::from_slice(&vault).unwrap();
    let files = vault["files"].as_object().unwrap().iter();
    files
        .filter(|(path, _)| path.starts_with("sources/"))
        .map(|(path, text)| (path.clone(), text.as_str().unwrap().to_string()))
        .collect()
}

#[test]
fn a_line_that_contradicts_an_answer_asks_wherever_it_stands() {
    let (cold, store_ko, store_en) = (
        cold_chain(),
        store("samples/storefront.ko"),
        store("samples/storefront"),
    );
    let folders = [
        (KO.to_vec(), SHOP_KO),
        (EN.to_vec(), SHOP_EN),
        (borrowed(&cold), COLD_CHAIN),
        (borrowed(&store_ko), STORE_KO),
        (borrowed(&store_en), STORE_EN),
    ];
    for (files, pairs) in folders {
        for (question, line) in pairs {
            assert_eq!(
                asking(&files, question, &[], &written(line)),
                3,
                "{question} {line}"
            );
        }
    }
}

#[test]
fn a_line_that_shares_no_word_is_the_known_limit() {
    for (question, line) in IN_OTHER_WORDS {
        let files = if line.is_ascii() { EN } else { KO };
        assert_eq!(
            asking(files, question, &[], &written(line)),
            0,
            "{question} {line}"
        );
    }
}

/// Every file of this folder is about refunds, so the word alone tells none of them apart; but it
/// counts while no rarer word of the question stands in what the answer cites.
#[test]
fn a_word_of_nearly_every_source_counts_only_when_it_is_the_one_useful_word() {
    let shelves: Vec<(String, String)> = (0..20)
        .map(|at| {
            (
                format!("sources/{at}.md"),
                format!("환불 상자는 {at}번 선반에 둔다.\n"),
            )
        })
        .chain([(
            "sources/rule.md".into(),
            "환불 신청은 받은 날부터 14일 안에 받는다.\n".into(),
        )])
        .collect();
    let files = borrowed(&shelves);
    let shelf = ["환불 상자는 새 선반에 둔다.\n".to_string()];
    let cited = ["sources/rule.md"];
    assert_eq!(
        asking(&files, "환불 신청은 언제까지 받나요?", &cited, &shelf),
        0
    );
    let told = written("신청 기간을 30일로 늘린다.");
    assert_eq!(
        asking(&files, "환불 신청은 언제까지 받나요?", &cited, &told),
        3
    );
    let only = written("환불 처리 기한은 앞으로 영업일 7일로 늘린다.");
    assert_eq!(
        asking(&files, "환불은 며칠 안에 끝나나요?", &cited, &only),
        3
    );
}
