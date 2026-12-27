//! What the guide says, in every language of the app. The names of buttons and rows are those macOS 27.3
//! itself shows in that language, from `Localizable.loctable` of its Privacy & Security page; the rows are
//! cut short.

use crate::hand_permission::Then;

use crate::app_shell::tray::Language;

/// The languages in the order in which [`Phrase::words`] gives them.
type InEach = [&'static str; 4];

pub(super) const APP: &str = "Ontology Atlas";
pub(super) const HELPER: &str = "Atlas Hand";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Phrase {
    ThreeSteps,
    NotYet,
    AddIt,
    Override,
    NotChosenApps,
    ConfirmAll,
    ThenAllow,
    WhySoMuch,
    Because,
    /// What stands in the pictures, as macOS writes it.
    RecentlyRequested,
    ChooseApps,
    OverrideButton,
    Row(usize),
    Confirm,
    AllowButton,

    Once,
    SwitchItOn,
    Password,
    ClosesByItself,

    OnlyChosenApps,
    ForEveryApp,
    RemoveIt,
    PressAdd,
    PickIt,
    ChosenAreAllowed,
    UseChosenApps,

    Allowed,
    Then(Then),
    AtlasAsks,
    Close,
}

/// How many things macOS has the person confirm.
pub(super) const ROWS: usize = 5;

impl Phrase {
    pub(super) const fn in_(self, language: Language) -> &'static str {
        let [english, korean, japanese, chinese] = self.words();
        match language {
            Language::English => english,
            Language::Korean => korean,
            Language::Japanese => japanese,
            Language::Chinese => chinese,
        }
    }

    #[expect(
        clippy::too_many_lines,
        reason = "one line for each phrase, and nothing else"
    )]
    const fn words(self) -> InEach {
        match self {
            Self::ThreeSteps => [
                "Three steps here and you are done",
                "여기서 세 단계만 하면 돼요",
                "ここで3つの手順をすれば完了です",
                "在这里完成三步即可",
            ],
            Self::NotYet => [
                "Opening System Settings allows nothing yet.\nYou do this only once.",
                "시스템 설정이 열린 것만으로는 아직 허락되지 않아요.\n처음 한 번만 하면 돼요.",
                "システム設定を開いただけでは、まだ許可されていません。\n最初の一度だけで済みます。",
                "只打开系统设置还不算允许。\n只需操作这一次。",
            ],
            Self::AddIt => [
                "Press Add (+) and choose Atlas Hand",
                "추가(+)를 누르고 Atlas Hand를 고르세요",
                "追加（+）を押し、Atlas Handを選びます",
                "点按添加（+），选择 Atlas Hand",
            ],
            Self::Override => [
                "Press “Override System Protections”",
                "‘시스템 보호 기능 오버라이드’를 누르세요",
                "「システム保護を上書き」を押します",
                "点按“覆盖系统保护”",
            ],
            Self::NotChosenApps => [
                "With “Choose Apps” you come back here for every new app",
                "‘앱 선택’을 누르면 앱이 늘 때마다 다시 와야 해요",
                "「アプリを選択」だと、アプリごとに許可が必要です",
                "若点按“选取App”，每增加一个应用都要再来一次",
            ],
            Self::ConfirmAll => [
                "Press all five “OK”, then Allow at the bottom left",
                "확인 다섯 개를 모두 누르고, 왼쪽 아래 허용",
                "5つの「OK」をすべて押し、左下の許可を押します",
                "点按全部五个“好”，再点按左下角的允许",
            ],
            Self::ThenAllow => [
                "Allow lights up after all five, and only Allow finishes it",
                "다섯 개를 다 눌러야 허용이 켜지고, 허용까지 눌러야 끝나요",
                "5つ押すと許可が有効になり、許可で完了します",
                "五个都点按后才能点按允许，点按允许后才算完成",
            ],
            Self::WhySoMuch => [
                "Why does it ask so much?",
                "왜 이렇게 많이 묻나요?",
                "なぜこんなに確認するのですか？",
                "为什么要确认这么多？",
            ],
            Self::Because => [
                "Since macOS 27.3 every newly allowed app is asked about like this. Even then, Atlas asks you before it uses a new app.",
                "macOS 27.3부터 새로 허락하는 앱은 모두 이렇게 물어봐요. 허락한 뒤에도 Atlas는 새 앱을 쓰기 전에 먼저 물어봐요.",
                "macOS 27.3から、新しく許可するアプリはすべてこのように確認されます。許可した後も、Atlasは新しいアプリを使う前に確認します。",
                "从 macOS 27.3 起，新允许的应用都会这样确认。允许之后，Atlas 使用新应用前仍会先问你。",
            ],
            Self::RecentlyRequested => {
                ["Recently Requested", "최근 요청", "最近の要求", "最近请求"]
            }
            Self::ChooseApps => ["Choose Apps", "앱 선택", "アプリを選択", "选取App"],
            Self::OverrideButton => [
                "Override System Protections",
                "시스템 보호 기능 오버라이드",
                "システム保護を上書き",
                "覆盖系统保护",
            ],
            Self::Row(at) => row(at),
            Self::Confirm => ["OK", "확인", "OK", "好"],
            Self::AllowButton => [
                "Allow System & App Protection Override",
                "‘시스템 및 앱 보호 기능 오버라이드’ 허용",
                "システムとアプリの保護の上書きを許可",
                "允许系统与App保护覆盖",
            ],
            Self::Once => [
                "Allow it once",
                "한 번만 허락하면 돼요",
                "一度だけ許可してください",
                "只需允许一次",
            ],
            Self::SwitchItOn => [
                "Switch on Atlas Hand in the list",
                "목록에서 Atlas Hand를 켜세요",
                "一覧でAtlas Handをオンにします",
                "在列表中打开 Atlas Hand",
            ],
            Self::Password => [
                "Confirm with your password or fingerprint",
                "암호나 지문으로 확인하세요",
                "パスワードか指紋で確認します",
                "用密码或指纹确认",
            ],
            Self::ClosesByItself => [
                "This window closes by itself once it is allowed",
                "허락되면 이 창은 저절로 닫혀요",
                "許可されると、このウインドウは自動で閉じます",
                "允许后，此窗口会自动关闭",
            ],
            Self::OnlyChosenApps => [
                "Only chosen apps for now",
                "지금은 고른 앱만 돼요",
                "今は選んだアプリだけ使えます",
                "目前只能使用选取的应用",
            ],
            Self::ForEveryApp => [
                "For every app, remove it and add it again.",
                "모든 앱에 쓰려면 뺐다가 다시 추가하세요.",
                "すべてのアプリで使うには、削除してもう一度追加してください。",
                "要用于所有应用，请移除后重新添加。",
            ],
            Self::RemoveIt => [
                "Choose Atlas Hand and press Remove (−)",
                "Atlas Hand를 고르고 제거(−)를 누르세요",
                "Atlas Handを選び、削除（−）を押します",
                "选择 Atlas Hand，点按移除（−）",
            ],
            Self::PressAdd => [
                "Press Add (+)",
                "추가(+)를 누르세요",
                "追加（+）を押します",
                "点按添加（+）",
            ],
            Self::PickIt => [
                "Choose Atlas Hand under “Recently Requested”",
                "‘최근 요청’에서 Atlas Hand를 고르세요",
                "「最近の要求」からAtlas Handを選びます",
                "在“最近请求”中选择 Atlas Hand",
            ],
            Self::ChosenAreAllowed => [
                "“Choose Apps” allows only the apps you choose",
                "‘앱 선택’은 고른 앱만 허락해요",
                "「アプリを選択」は選んだアプリだけを許可します",
                "“选取App”只允许你选择的应用",
            ],
            Self::UseChosenApps => [
                "Use chosen apps only",
                "고른 앱만 쓰기",
                "選んだアプリだけ使う",
                "只使用选取的应用",
            ],
            Self::Allowed => ["Allowed", "허락됐어요", "許可されました", "已允许"],
            Self::Then(Then::GoesOn) => [
                "The work goes on.",
                "하던 일을 이어서 해요.",
                "作業を続けます。",
                "工作会继续进行。",
            ],
            Self::Then(Then::PersonGoesOn) => [
                "Go back to the conversation and press “Go\u{a0}on”.",
                "대화로 돌아가 ‘이어서 하기’를 눌러 주세요.",
                "会話に戻り、「続ける」を押してください。",
                "请回到对话，点按“继续”。",
            ],
            Self::Then(Then::Nothing) => [""; 4],
            Self::AtlasAsks => [
                "Atlas asks you before it uses a new app.",
                "새 앱을 쓸 때는 Atlas가 먼저 물어봐요.",
                "新しいアプリを使う前に、Atlasが確認します。",
                "使用新应用前，Atlas 会先问你。",
            ],
            Self::Close => ["Close", "닫기", "閉じる", "关闭"],
        }
    }
}

const fn row(at: usize) -> InEach {
    match at {
        0 => [
            "Read, Change, Delete, and Export Your Data",
            "모든 데이터 읽기, 변경, 삭제 및 내보내기",
            "すべてのデータの読み取り、変更、削除",
            "读取、更改、删除和导出所有数据",
        ],
        1 => [
            "View Hidden and Recently Deleted Photos",
            "가려진 사진, 최근 삭제된 사진 보기",
            "非表示の写真と最近削除した写真を表示",
            "查看隐藏和最近删除的照片",
        ],
        2 => [
            "View History and Browse As You",
            "방문 기록 보기 및 웹사이트 브라우징",
            "履歴を確認し、ウェブサイトで閲覧",
            "查看历史记录并浏览网站",
        ],
        3 => [
            "Control Your Mac, Apps, and Settings",
            "Mac, 앱 및 설정 제어",
            "このMac、アプリ、および設定を制御",
            "控制Mac、App和设置",
        ],
        _ => [
            "Read and Monitor Everything",
            "모든 활동 읽기 및 모니터링",
            "すべての読み取りと監視",
            "读取并监控所有内容",
        ],
    }
}
