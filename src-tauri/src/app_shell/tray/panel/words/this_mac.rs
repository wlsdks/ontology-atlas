//! What the panel says of this Mac, in every language of the app.

use super::{said_in, same};
use crate::app_shell::outside_window::words::Language;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in super::super) enum OfMac<'a> {
    Cpu,
    Memory,
    Disk,
    Heat,
    /// None while nobody knows how many.
    Ports(Option<usize>),
    /// What one of them takes, as written.
    Cores(&'a str),
    OfCores(u32),
    Gigabytes(&'a str),
    OfGigabytes(u32),
    /// Everything but the one that is named.
    WebPage,
    Other,
    Reading,
    NotRead,
    RunningLow,
    NotEnough,
    Left(u64),
    WholeDisk(u64),
    Celsius(i32),
    HottestSensor,
    Normal,
    SlightlyHigh,
    SlowsDown,
    Fan,
    OfTurns(&'a str),
    /// Of one program, besides the port that is written.
    MorePorts(usize),
    Folder(&'a str),
}

impl OfMac<'_> {
    pub(in super::super) fn in_(self, language: Language) -> String {
        said_in(language, self.words())
    }

    fn words(self) -> [String; 4] {
        let every = |words: String| [words.clone(), words.clone(), words.clone(), words];
        match self {
            Self::Cpu => every("CPU".into()),
            Self::Memory => same(["Memory", "메모리", "メモリ", "内存"]),
            Self::Disk => same(["Disk", "디스크", "ディスク", "磁盘"]),
            Self::Heat => same(["Heat", "온도", "温度", "温度"]),
            Self::Ports(None) => same(["Ports", "포트", "ポート", "端口"]),
            Self::Ports(Some(count)) => [
                format!("{count} {}", if count == 1 { "port" } else { "ports" }),
                format!("포트 {count}개"),
                format!("ポート{count}件"),
                format!("{count} 个端口"),
            ],
            Self::Cores(count) => [
                format!("{count} cores"),
                format!("{count}코어"),
                format!("{count}コア"),
                format!("{count} 核"),
            ],
            Self::OfCores(count) => [
                format!("/ {count} cores"),
                format!("/ {count}코어"),
                format!("/ {count}コア"),
                format!("/ {count} 核"),
            ],
            Self::Gigabytes(size) => every(format!("{size} GB")),
            Self::OfGigabytes(size) => every(format!("/ {size} GB")),
            Self::WebPage => same([
                "Web page in an app",
                "앱 속 웹 화면",
                "アプリ内のWeb画面",
                "应用内网页",
            ]),
            Self::Other => same(["other", "그 밖", "その他", "其他"]),
            Self::Reading => same(["Reading", "읽는 중", "読み取り中", "正在读取"]),
            Self::NotRead => same([
                "Could not be read",
                "읽지 못했어요",
                "読み取れませんでした",
                "无法读取",
            ]),
            Self::RunningLow => same(["Running low", "여유 적음", "不足気味", "偏紧"]),
            Self::NotEnough => same(["Not enough", "부족", "不足", "不足"]),
            Self::Left(size) => [
                format!("{size} GB left"),
                format!("{size} GB 남음"),
                format!("空き {size} GB"),
                format!("剩余 {size} GB"),
            ],
            Self::WholeDisk(size) => [
                format!("of {size} GB"),
                format!("전체 {size} GB"),
                format!("全体 {size} GB"),
                format!("共 {size} GB"),
            ],
            Self::Celsius(degrees) => every(format!("{degrees}°C")),
            Self::HottestSensor => same([
                "hottest sensor",
                "가장 뜨거운 센서",
                "最も熱いセンサー",
                "最热的传感器",
            ]),
            Self::Normal => same(["Normal", "정상", "正常", "正常"]),
            Self::SlightlyHigh => same(["Slightly high", "조금 높음", "やや高め", "略高"]),
            Self::SlowsDown => same([
                "Mac may slow down",
                "Mac이 느려질 수 있어요",
                "速度低下のおそれ",
                "Mac 可能会变慢",
            ]),
            Self::Fan => same(["Fan", "팬", "ファン", "风扇"]),
            Self::OfTurns(turns) => every(format!("/ {turns} rpm")),
            Self::MorePorts(count) => [
                format!("+{count}"),
                format!("외 {count}개"),
                format!("ほか{count}件"),
                format!("另 {count} 个"),
            ],
            Self::Folder(name) => [
                format!("folder {name}"),
                format!("{name} 폴더"),
                format!("{name}フォルダ"),
                format!("{name} 文件夹"),
            ],
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_figure_of_this_mac_stands_in_every_language() {
        for language in [
            Language::English,
            Language::Korean,
            Language::Japanese,
            Language::Chinese,
        ] {
            for said in [
                OfMac::Ports(Some(12)),
                OfMac::Cores("12"),
                OfMac::OfCores(12),
                OfMac::Gigabytes("12"),
                OfMac::OfGigabytes(12),
                OfMac::Left(12),
                OfMac::WholeDisk(12),
                OfMac::Celsius(12),
                OfMac::OfTurns("12"),
                OfMac::MorePorts(12),
                OfMac::Folder("12"),
            ] {
                assert!(said.in_(language).contains("12"), "{said:?} {language:?}");
            }
        }
    }
}
