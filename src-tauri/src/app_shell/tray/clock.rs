//! A moment as the person's Mac writes it, in the language of the words around it: the time alone for
//! today, with the weekday for the days before, and with the date from about a week back, where a
//! weekday would name two days.

use atlas_contract::Moment;
use objc2::rc::Retained;
use objc2_foundation::{NSDate, NSDateFormatter, NSLocale, NSString};

use crate::app_shell::outside_window::words::Language;

/// A weekday names one day for as long as this.
const NAMED_BY_WEEKDAY_MS: i64 = 6 * 24 * 60 * 60 * 1000;

pub(super) struct Clock {
    pub(super) now: Moment,
    locale: Retained<NSLocale>,
    /// Hours and minutes, of twelve hours or of twenty-four as the person set it.
    time: &'static str,
    /// Short where the short one is a word.
    weekday: &'static str,
}

impl Clock {
    pub(super) fn now(language: Language) -> Self {
        let now = ::confined_files::epoch_milliseconds(std::time::SystemTime::now());
        let persons = NSLocale::currentLocale();
        let hour = NSDateFormatter::dateFormatFromTemplate_options_locale(
            &NSString::from_str("j"),
            0,
            Some(&persons),
        );
        let has_halves = hour.is_none_or(|hour| hour.to_string().contains('a'));
        Self {
            now: Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999"),
            locale: spoken_in_the_region_of(&persons, language),
            time: if has_halves { "hmm" } else { "Hmm" },
            weekday: match language {
                Language::English => "EEE",
                Language::Korean | Language::Japanese | Language::Chinese => "EEEE",
            },
        }
    }

    pub(super) fn write(&self, at: Moment) -> String {
        let day = |at| self.written(at, "yyyyMMdd");
        let time = self.time;
        if day(at) == day(self.now) {
            self.written(at, time)
        } else if self.now.epoch_ms() - at.epoch_ms() < NAMED_BY_WEEKDAY_MS {
            self.written(at, &format!("EEE{time}"))
        } else {
            self.written(at, &format!("MMMd{time}"))
        }
    }

    /// A moment to come: the time alone within a day, then the weekday, and the date from about a week on.
    pub(super) fn write_ahead(&self, at: Moment) -> String {
        const DAY_MS: i64 = 24 * 60 * 60 * 1000;
        match at.epoch_ms() - self.now.epoch_ms() {
            ..DAY_MS => self.written(at, self.time),
            DAY_MS..NAMED_BY_WEEKDAY_MS => self.written(at, self.weekday),
            _ => self.written(at, "MMMd"),
        }
    }

    /// These parts, in the order and with the signs of the locale.
    fn written(&self, at: Moment, parts: &str) -> String {
        let formatter = NSDateFormatter::new();
        formatter.setLocale(Some(&self.locale));
        formatter.setLocalizedDateFormatFromTemplate(&NSString::from_str(parts));
        formatter.stringFromDate(&date(at)).to_string()
    }
}

/// Here and now: the month with its day, and the hour of twenty-four.
pub(super) fn day_and_hour() -> Option<((u32, u32), u32)> {
    let formatter = NSDateFormatter::new();
    formatter.setLocale(Some(&NSLocale::localeWithLocaleIdentifier(
        &NSString::from_str("en_US_POSIX"),
    )));
    formatter.setDateFormat(Some(&NSString::from_str("MM dd HH")));
    let written = formatter.stringFromDate(&NSDate::now()).to_string();
    let mut parts = written.split(' ').map(|part| part.parse().ok());
    let mut next = || parts.next().flatten();
    Some(((next()?, next()?), next()?))
}

/// The Mac's own locale where it speaks this language, since it knows more than the two names it.
fn spoken_in_the_region_of(persons: &Retained<NSLocale>, language: Language) -> Retained<NSLocale> {
    let tag = language.tag();
    if persons.languageCode().to_string() == tag {
        return persons.clone();
    }
    let region = persons.regionCode().map(|region| format!("_{region}"));
    let name = format!("{tag}{}", region.unwrap_or_default());
    NSLocale::localeWithLocaleIdentifier(&NSString::from_str(&name))
}

#[expect(
    clippy::cast_precision_loss,
    reason = "a minute is all that is written, and the milliseconds of these years are exact in it"
)]
fn date(at: Moment) -> Retained<NSDate> {
    NSDate::dateWithTimeIntervalSince1970(at.epoch_ms() as f64 / 1000.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The words are the region's, so only what each kind adds is compared.
    #[test]
    fn a_moment_of_another_day_says_which() {
        let clock = Clock::now(Language::English);
        let ago = |hours: i64| {
            let at = clock.now.epoch_ms() - hours * 60 * 60 * 1000;
            Moment::at_epoch_ms(at).expect("a moment")
        };
        let digits = |text: &str| text.chars().filter(char::is_ascii_digit).count();
        let today = clock.write(clock.now);
        assert!((3..=4).contains(&digits(&today)), "{today}");
        let two_days = clock.write(ago(48));
        assert!(
            two_days.chars().count() > today.chars().count(),
            "{two_days}"
        );
        assert_ne!(clock.write(ago(48)), clock.write(ago(72)));
        assert!(digits(&clock.write(ago(24 * 9))) > 3);
        assert_ne!(clock.write(ago(24 * 9)), clock.write(ago(24 * 16)));
    }

    #[test]
    fn a_moment_to_come_is_a_time_then_a_weekday_then_a_date() {
        let clock = Clock::now(Language::Korean);
        let ahead = |hours: i64| {
            let at = clock.now.epoch_ms() + hours * 60 * 60 * 1000;
            clock.write_ahead(Moment::at_epoch_ms(at).expect("a moment"))
        };
        let has_digits = |text: &str| text.chars().any(|sign| sign.is_ascii_digit());
        assert!(ahead(23).contains(':'), "{}", ahead(23));
        assert!(ahead(48).ends_with("요일") && !has_digits(&ahead(48)));
        assert!(ahead(24 * 9).contains('월') && !ahead(24 * 9).contains(':'));
    }

    #[test]
    fn a_moment_is_written_in_the_language_around_it() {
        let write = |language| {
            let clock = Clock::now(language);
            let at = clock.now.epoch_ms() - 9 * 24 * 60 * 60 * 1000;
            clock.write(Moment::at_epoch_ms(at).expect("a moment"))
        };
        let has_hangul = |text: &str| text.chars().any(|sign| ('가'..='힣').contains(&sign));
        assert!(!has_hangul(&write(Language::English)));
        assert!(has_hangul(&write(Language::Korean)));
        for language in [Language::Japanese, Language::Chinese] {
            let written = write(language);
            assert!(written.contains('月') && !has_hangul(&written), "{written}");
        }
    }
}
