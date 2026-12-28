//! How fast the fans of this Mac turn and how hot its hottest part is, from the controller that runs
//! them (`AppleSMC`). Apple documents neither the call nor the names, so every answer may be missing:
//! on a Mac without fans, and after any update of macOS. No administrator is asked, and only the
//! three commands that read are ever sent.

use std::ffi::{CStr, c_char, c_void};
use std::mem::size_of;

type IoObject = libc::mach_port_t;

/// `kIOMainPortDefault`: the null port asks for the default.
const MAIN_PORT_DEFAULT: libc::mach_port_t = 0;
const CONTROLLER_CLASS: &CStr = c"AppleSMC";
/// The one method of the controller, which every command goes through.
const HANDLE_COMMAND: u32 = 2;
const READ_VALUE: u8 = 5;
const READ_NAME_AT: u8 = 8;
const READ_KIND: u8 = 9;

const HOW_MANY_NAMES: Name = Name(*b"#KEY");
const HOW_MANY_FANS: Name = Name(*b"FNum");
const FLOAT: [u8; 4] = *b"flt ";
/// No Mac has more; a wrong answer ends here.
const MOST_FANS: u8 = 8;
/// About 3,600 on an M5 Pro; a wrong answer ends here.
const MOST_NAMES: u32 = 20_000;
/// What a chip under power can be, in degrees Celsius. A sensor that is off says 0 or less.
const POSSIBLE_CELSIUS: std::ops::RangeInclusive<f32> = 10.0..=125.0;

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IOServiceMatching(name: *const c_char) -> *const c_void;
    fn IOServiceGetMatchingService(
        main_port: libc::mach_port_t,
        matching: *const c_void,
    ) -> IoObject;
    fn IOServiceOpen(
        service: IoObject,
        task: libc::mach_port_t,
        kind: u32,
        connection: *mut IoObject,
    ) -> libc::kern_return_t;
    fn IOServiceClose(connection: IoObject) -> libc::kern_return_t;
    fn IOObjectRelease(object: IoObject) -> libc::kern_return_t;
    fn IOConnectCallStructMethod(
        connection: IoObject,
        selector: u32,
        input: *const c_void,
        input_size: usize,
        output: *mut c_void,
        output_size: *mut usize,
    ) -> libc::kern_return_t;
    static mach_task_self_: libc::mach_port_t;
}

/// Four letters, by which the controller knows a value.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Name([u8; 4]);

impl Name {
    fn of_fan(fan: u8, of: [u8; 2]) -> Self {
        Self([b'F', b'0' + fan, of[0], of[1]])
    }

    const fn is_a_temperature(self) -> bool {
        self.0[0] == b'T'
    }
}

/// What the controller is asked and what it answers, as its driver lays it out: 80 bytes.
#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Message {
    name: u32,
    version: [u16; 4],
    power_limits: [u32; 4],
    value_size: u32,
    value_kind: u32,
    value_attributes: u32,
    result: u8,
    status: u8,
    command: u8,
    at: u32,
    value: [u8; 32],
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fan {
    /// Turns a minute.
    pub speed: u32,
    /// As fast as it can.
    pub top_speed: u32,
}

/// A way to the controller, closed when it is dropped.
#[derive(Debug)]
pub struct Sensors {
    connection: IoObject,
    /// Those that told a temperature once. Found at the first ask, which walks every name.
    temperatures: Option<Vec<Name>>,
}

impl Sensors {
    /// `None` where macOS lets nobody ask.
    pub fn open() -> Option<Self> {
        // SAFETY: a NUL-terminated class name; the dictionary is consumed by the next call.
        let matching = unsafe { IOServiceMatching(CONTROLLER_CLASS.as_ptr()) };
        if matching.is_null() {
            return None;
        }
        // SAFETY: `matching` is a fresh dictionary the call takes ownership of.
        let service = unsafe { IOServiceGetMatchingService(MAIN_PORT_DEFAULT, matching) };
        if service == 0 {
            return None;
        }
        let mut connection: IoObject = 0;
        // SAFETY: a live service and this process's own task port, which is set before `main`.
        let status = unsafe { IOServiceOpen(service, mach_task_self_, 0, &raw mut connection) };
        // SAFETY: the service came from the matching call and is released once.
        unsafe { IOObjectRelease(service) };
        (status == libc::KERN_SUCCESS).then_some(Self {
            connection,
            temperatures: None,
        })
    }

    /// Those that told both of their speeds; empty on a Mac without fans. About 1 ms.
    pub fn fans(&self) -> Vec<Fan> {
        let count = self
            .value(HOW_MANY_FANS)
            .map_or(0, |(_, value)| value[0].min(MOST_FANS));
        (0..count)
            .filter_map(|fan| {
                let turns = |of| self.number(Name::of_fan(fan, of)).and_then(turns);
                Some(Fan {
                    speed: turns(*b"Ac")?,
                    top_speed: turns(*b"Mx").filter(|top| *top > 0)?,
                })
            })
            .collect()
    }

    /// The highest any part of the Mac tells, in degrees Celsius. Apple does not say which part a name
    /// stands for, so neither can anybody here. 60 ms, and 140 ms more the first time.
    pub fn hottest_celsius(&mut self) -> Option<f32> {
        let known = self.temperatures.take();
        let names = known.unwrap_or_else(|| self.names_of_temperatures());
        let hottest = names
            .iter()
            .filter_map(|name| self.number(*name))
            .filter(|celsius| POSSIBLE_CELSIUS.contains(celsius))
            .max_by(f32::total_cmp);
        self.temperatures = Some(names);
        hottest
    }

    fn names_of_temperatures(&self) -> Vec<Name> {
        let count = self.value(HOW_MANY_NAMES).map_or(0, |(_, value)| {
            u32::from_be_bytes([value[0], value[1], value[2], value[3]])
        });
        (0..count.min(MOST_NAMES))
            .filter_map(|at| {
                let answer = self.told(&Message {
                    command: READ_NAME_AT,
                    at,
                    ..Message::default()
                })?;
                Some(Name(answer.name.to_be_bytes()))
            })
            .filter(|name| name.is_a_temperature() && self.number(*name).is_some())
            .collect()
    }

    fn number(&self, name: Name) -> Option<f32> {
        let (kind, value) = self.value(name)?;
        (kind == FLOAT).then(|| f32::from_le_bytes([value[0], value[1], value[2], value[3]]))
    }

    fn value(&self, name: Name) -> Option<([u8; 4], [u8; 32])> {
        let asked = Message {
            name: u32::from_be_bytes(name.0),
            command: READ_KIND,
            ..Message::default()
        };
        let described = self.told(&asked)?;
        let answer = self.told(&Message {
            value_size: described.value_size,
            command: READ_VALUE,
            ..asked
        })?;
        Some((described.value_kind.to_be_bytes(), answer.value))
    }

    fn told(&self, asked: &Message) -> Option<Message> {
        let mut answer = Message::default();
        let mut size = size_of::<Message>();
        // SAFETY: both blocks are one `Message`, whose size the call is told, so it reads and writes
        // no more; it holds only integers, valid for whatever is written. The connection is open.
        let status = unsafe {
            IOConnectCallStructMethod(
                self.connection,
                HANDLE_COMMAND,
                (&raw const *asked).cast(),
                size_of::<Message>(),
                (&raw mut answer).cast(),
                &raw mut size,
            )
        };
        (status == libc::KERN_SUCCESS && answer.result == 0).then_some(answer)
    }
}

impl Drop for Sensors {
    fn drop(&mut self) {
        // SAFETY: opened by `open` and closed once, here.
        unsafe { IOServiceClose(self.connection) };
    }
}

#[expect(
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    reason = "no fan turns backwards, and none a hundred thousand times a minute"
)]
fn turns(number: f32) -> Option<u32> {
    (0.0..=100_000.0)
        .contains(&number)
        .then(|| number.round() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_is_as_large_as_the_driver_takes_it_for() {
        assert_eq!(size_of::<Message>(), 80);
        assert_eq!(std::mem::offset_of!(Message, value_size), 28);
        assert_eq!(std::mem::offset_of!(Message, command), 42);
        assert_eq!(std::mem::offset_of!(Message, value), 48);
    }

    #[test]
    fn a_fan_is_asked_for_by_its_number() {
        assert_eq!(Name::of_fan(1, *b"Mx"), Name(*b"F1Mx"));
    }

    #[test]
    fn a_speed_nobody_can_turn_at_is_none() {
        assert_eq!(turns(1349.6), Some(1350));
        for wrong in [f32::NAN, -1.0, f32::INFINITY] {
            assert_eq!(turns(wrong), None, "{wrong}");
        }
    }

    /// A virtual Mac has no controller, so what is not told is no failure; what is told has to be true.
    #[test]
    fn what_this_mac_tells_can_be_true() {
        let Some(mut sensors) = Sensors::open() else {
            return;
        };
        for fan in sensors.fans() {
            assert!(fan.speed <= fan.top_speed * 11 / 10, "{fan:?}");
        }
        let first = sensors.hottest_celsius();
        assert!(first.is_none_or(|celsius| POSSIBLE_CELSIUS.contains(&celsius)));
        assert_eq!(sensors.hottest_celsius().is_some(), first.is_some());
    }
}
