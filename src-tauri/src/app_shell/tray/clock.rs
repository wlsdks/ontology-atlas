//! A moment as the person's Mac writes it: the time alone for today, with the weekday for the days
//! before, and with the date from about a week back, where a weekday would name two days.

use atlas_contract::Moment;
use objc2::rc::Retained;
use objc2_foundation::{NSDate, NSDateFormatter, NSDateFormatterStyle, NSString};

/// A weekday names one day for as long as this.
const NAMED_BY_WEEKDAY_MS: i64 = 6 * 24 * 60 * 60 * 1000;

pub(super) struct Clock {
    pub(super) now: Moment,
}

impl Clock {
    pub(super) fn now() -> Self {
        let now = ::confined_files::epoch_milliseconds(std::time::SystemTime::now());
        Self {
            now: Moment::at_epoch_ms(now).expect("the clock is between the years 0 and 9999"),
        }
    }

    pub(super) fn write(&self, at: Moment) -> String {
        let day = |at| written(at, "yyyyMMdd");
        if day(at) == day(self.now) {
            let formatter = NSDateFormatter::new();
            formatter.setDateStyle(NSDateFormatterStyle::NoStyle);
            formatter.setTimeStyle(NSDateFormatterStyle::ShortStyle);
            formatter.stringFromDate(&date(at)).to_string()
        } else if self.now.epoch_ms() - at.epoch_ms() < NAMED_BY_WEEKDAY_MS {
            written(at, "EEEjmm")
        } else {
            written(at, "MMMdjmm")
        }
    }
}

/// These parts, in the order and with the signs of the person's region.
fn written(at: Moment, parts: &str) -> String {
    let formatter = NSDateFormatter::new();
    formatter.setLocalizedDateFormatFromTemplate(&NSString::from_str(parts));
    formatter.stringFromDate(&date(at)).to_string()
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
        let clock = Clock::now();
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
}
