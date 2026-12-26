//! What is said of the requests of started tasks.

use super::super::super::words::Language;
use super::Waited;

/// What a task's agent asks for where the panel does not show it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Kind {
    /// It takes more rows than a card has.
    LongCommand,
    Command,
    Edit,
    Write,
    Tool,
    Plan,
    Choice,
}

/// How a request stands, on the line of its buttons.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub(in super::super) enum Status {
    Sending,
    Allowed,
    Denied,
    /// After a press.
    TooLate,
    /// Before any.
    Gone,
    NotSent,
    NotNoted,
    CannotTell,
}

/// All that is said of a request of a started task. A name in it is one line, and spelled out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum Asked<'a> {
    AllowOnce,
    Deny,
    InFolder(&'a str, Waited),
    Folder(&'a str),
    Waits(Kind, Waited),
    /// Below a command that is shown.
    Also(Kind),
    More(usize),
    OutsideFolder,
    OutsideSandbox,
    InBackground,
    OutsideSandboxInBackground,
    Stands(Status),
    /// These are read aloud.
    ReadCommand(&'a str),
    ReadNote(&'a str),
    ReadButton {
        button: &'a str,
        task: &'a str,
        /// Which request of how many, of two or more.
        at: Option<(usize, usize)>,
    },
    Told(Status, &'a str),
}

fn same(words: [&str; 4]) -> [String; 4] {
    words.map(str::to_owned)
}

impl Asked<'_> {
    pub(in super::super) fn in_(self, language: Language) -> String {
        let [english, korean, japanese, chinese] = self.words();
        match language {
            Language::English => english,
            Language::Korean => korean,
            Language::Japanese => japanese,
            Language::Chinese => chinese,
        }
    }

    fn words(self) -> [String; 4] {
        match self {
            Self::AllowOnce => same(["Allow once", "이번만 허용", "今回のみ許可", "仅允许一次"]),
            Self::Deny => same(["Deny", "거절", "拒否", "拒绝"]),
            Self::InFolder(folder, waited) => in_folder(folder, waited),
            Self::Folder(folder) => [
                format!("Folder {folder}"),
                format!("{folder} 폴더"),
                format!("{folder}フォルダ"),
                format!("{folder} 文件夹"),
            ],
            Self::Waits(kind, waited) => kind.waits(waited),
            Self::Also(kind) => same(kind.beside_a_command()),
            Self::More(count) => [
                format!("{count} more requests"),
                format!("다른 요청도 {count}개 있어요"),
                format!("ほかに{count}件の依頼があります"),
                format!("还有 {count} 个请求"),
            ],
            Self::OutsideFolder => same([
                "Starts outside this task's folder:",
                "이 일의 폴더 밖에서 시작해요:",
                "この作業のフォルダの外で始まります：",
                "在此任务的文件夹之外开始：",
            ]),
            Self::OutsideSandbox => same([
                "Runs outside the sandbox",
                "샌드박스 밖에서 실행해요",
                "サンドボックスの外で実行します",
                "在沙盒之外运行",
            ]),
            Self::InBackground => same([
                "Runs in the background",
                "백그라운드에서 실행해요",
                "バックグラウンドで実行します",
                "在后台运行",
            ]),
            Self::OutsideSandboxInBackground => same([
                "Runs outside the sandbox, in the background",
                "샌드박스 밖에서, 백그라운드로 실행해요",
                "サンドボックスの外で、バックグラウンドで実行します",
                "在沙盒之外、在后台运行",
            ]),
            Self::Stands(status) => same(status.words()),
            Self::ReadCommand(command) => [
                format!("Command: {command}"),
                format!("명령: {command}"),
                format!("コマンド：{command}"),
                format!("命令：{command}"),
            ],
            Self::ReadNote(note) => [
                format!("The agent says: {note}"),
                format!("에이전트의 설명: {note}"),
                format!("エージェントの説明：{note}"),
                format!("智能体的说明：{note}"),
            ],
            Self::ReadButton { button, task, at } => read_button(button, task, at),
            Self::Told(status, task) => {
                let [en, ko, ja, zh] = status.told();
                [
                    format!("{en}. {task}"),
                    format!("{ko}. {task}"),
                    format!("{ja}。{task}"),
                    format!("{zh}。{task}"),
                ]
            }
        }
    }
}

fn in_folder(folder: &str, waited: Waited) -> [String; 4] {
    let [en, ko] = since(waited);
    let [ja, zh] = match waited {
        Waited::Unseen => ["で以前から承認待ち".into(), "之前就在等你批准".into()],
        Waited::JustNow => ["で今、承認待ちになりました".into(), "刚开始等你批准".into()],
        Waited::For(length) => {
            let [_, _, ja, zh] = length.words();
            [format!("で{ja}前から承認待ち"), format!("已等你批准 {zh}")]
        }
    };
    [
        format!("{en}, folder {folder}"),
        format!("{folder} 폴더에서 {ko} 기다려요"),
        format!("{folder}フォルダ{ja}"),
        format!("{folder} 文件夹，{zh}"),
    ]
}

fn read_button(button: &str, task: &str, at: Option<(usize, usize)>) -> [String; 4] {
    let whole = format!("{button}, {task}");
    let Some((at, count)) = at else {
        return [whole.clone(), whole.clone(), whole.clone(), whole];
    };
    [
        format!("{whole}, request {at} of {count}"),
        format!("{whole}, 요청 {count}개 중 {at}번째"),
        format!("{whole}, 依頼{count}件中{at}件目"),
        format!("{whole}, 第 {at} 个请求，共 {count} 个"),
    ]
}

impl Kind {
    fn waits(self, waited: Waited) -> [String; 4] {
        let [en, ko] = since(waited);
        let [for_en, for_ko, for_ja, for_zh] = self.wanted();
        let [ja, zh] = match waited {
            Waited::Unseen => [format!("以前から{for_ja}"), format!("之前就在等你{for_zh}")],
            Waited::JustNow => [
                format!("今、{for_ja}になりました"),
                format!("刚开始等你{for_zh}"),
            ],
            Waited::For(length) => {
                let [_, _, ja, zh] = length.words();
                [
                    format!("{ja}前から{for_ja}"),
                    format!("等你{for_zh}，已等 {zh}"),
                ]
            }
        };
        let ko = match self {
            Self::Plan | Self::Choice => format!("{for_ko} {ko} 기다려요"),
            _ => format!("{for_ko} {ko} 승인을 기다려요"),
        };
        [format!("{en} {for_en}"), ko, ja, zh]
    }

    const fn wanted(self) -> [&'static str; 4] {
        match self {
            Self::LongCommand => [
                "to run a long command",
                "긴 명령을 실행하려고",
                "長いコマンドの承認待ち",
                "批准运行一条长命令",
            ],
            Self::Command => [
                "to run a command",
                "명령을 실행하려고",
                "コマンドの承認待ち",
                "批准运行一条命令",
            ],
            Self::Edit => [
                "to change a file",
                "파일을 바꾸려고",
                "ファイル変更の承認待ち",
                "批准更改一个文件",
            ],
            Self::Write => [
                "to write a file",
                "파일을 쓰려고",
                "ファイル書き込みの承認待ち",
                "批准写入一个文件",
            ],
            Self::Tool => [
                "to use a tool",
                "도구를 쓰려고",
                "ツール使用の承認待ち",
                "批准使用一个工具",
            ],
            Self::Plan => [
                "for approval of its plan",
                "계획 승인을",
                "計画の承認待ち",
                "批准计划",
            ],
            Self::Choice => [
                "for you to choose",
                "답을 골라 달라고",
                "選択待ち",
                "做选择",
            ],
        }
    }

    const fn beside_a_command(self) -> [&'static str; 4] {
        match self {
            Self::LongCommand => [
                "It also wants to run a long command",
                "긴 명령도 실행하려고 해요",
                "長いコマンドも実行しようとしています",
                "它还想运行一条长命令",
            ],
            Self::Command => [
                "It also wants to run another command",
                "다른 명령도 실행하려고 해요",
                "ほかのコマンドも実行しようとしています",
                "它还想运行另一条命令",
            ],
            Self::Edit => [
                "It also wants to change a file",
                "파일도 바꾸려고 해요",
                "ファイルも変更しようとしています",
                "它还想更改一个文件",
            ],
            Self::Write => [
                "It also wants to write a file",
                "파일도 쓰려고 해요",
                "ファイルも書き込もうとしています",
                "它还想写入一个文件",
            ],
            Self::Tool => [
                "It also wants to use a tool",
                "도구도 쓰려고 해요",
                "ツールも使おうとしています",
                "它还想使用一个工具",
            ],
            Self::Plan => [
                "It also asks you to approve its plan",
                "계획도 승인해 달라고 해요",
                "計画の承認も求めています",
                "它还请你批准计划",
            ],
            Self::Choice => [
                "It also asks you to choose",
                "답도 골라 달라고 해요",
                "選択も求めています",
                "它还请你做选择",
            ],
        }
    }
}

impl Status {
    const fn words(self) -> [&'static str; 4] {
        match self {
            Self::Sending => ["Sending…", "보내는 중…", "送信中…", "正在发送…"],
            Self::Allowed => [
                "Allowed once",
                "이번만 허용했어요",
                "今回のみ許可しました",
                "已允许一次",
            ],
            Self::Denied => ["Denied", "거절했어요", "拒否しました", "已拒绝"],
            Self::TooLate => [
                "Too late to answer here. Nothing was sent",
                "여기서는 더 답할 수 없어요. 보낸 것은 없어요",
                "ここではもう答えられません。何も送っていません",
                "已无法在这里回答。没有发送任何内容",
            ],
            Self::Gone => [
                "Too late to answer here",
                "여기서는 더 답할 수 없어요",
                "ここではもう答えられません",
                "已无法在这里回答",
            ],
            Self::NotSent => [
                "Not sent. Press again",
                "못 보냈어요. 다시 눌러 주세요",
                "未送信。再度押してください",
                "没有发送。请再按一次",
            ],
            Self::NotNoted => [
                "Not sent. Disk is full",
                "디스크가 꽉 차서 못 보냈어요",
                "空き容量がなく未送信です",
                "磁盘已满，没有发送",
            ],
            Self::CannotTell => [
                "Cannot tell if your answer arrived. See the terminal",
                "답이 전해졌는지 알 수 없어요. 터미널을 봐 주세요",
                "回答が届いたか確認できません。ターミナルを見てください",
                "无法确定你的回答是否送达。请查看终端",
            ],
        }
    }

    /// Read aloud there is room for whole sentences.
    const fn told(self) -> [&'static str; 4] {
        match self {
            Self::NotSent => [
                "The answer was not sent. Press it again",
                "답을 보내지 못했어요. 다시 눌러 주세요",
                "回答を送れませんでした。もう一度押してください",
                "回答没有发送。请再按一次",
            ],
            Self::NotNoted => [
                "Not sent, because the disk is full. You can still deny it",
                "디스크가 꽉 차서 허용하지 못했어요. 거절은 할 수 있어요",
                "ディスクの空き容量がないため、許可を送れませんでした。拒否はできます",
                "磁盘已满，允许没有发送。你仍然可以拒绝",
            ],
            Self::CannotTell => [
                "Atlas cannot tell whether your answer arrived. Look at the terminal",
                "답이 전해졌는지 알 수 없어요. 터미널을 봐 주세요",
                "回答が届いたか確認できません。ターミナルを見てください",
                "无法确定你的回答是否送达。请查看终端",
            ],
            Self::Sending | Self::Allowed | Self::Denied | Self::TooLate | Self::Gone => {
                self.words()
            }
        }
    }
}

/// In English and Korean, whose other words stand around it as they are.
fn since(waited: Waited) -> [String; 2] {
    match waited {
        Waited::Unseen => ["Already waiting".into(), "전부터".into()],
        Waited::JustNow => ["Just started waiting".into(), "방금부터".into()],
        Waited::For(length) => {
            let [en, ko, ..] = length.words();
            [format!("Waiting {en}"), format!("{ko}째")]
        }
    }
}
