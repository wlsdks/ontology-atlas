use std::io::{self, PipeReader, PipeWriter};
use std::os::windows::ffi::OsStrExt as _;
use std::os::windows::io::{AsHandle as _, AsRawHandle as _, FromRawHandle as _, OwnedHandle};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::{mem, ptr};

use machine_calls::job::TerminalJob;
use machine_calls::process_key::ProcessKey;
use windows_sys::Win32::Foundation::{HANDLE, WAIT_OBJECT_0};
use windows_sys::Win32::System::Console::{
    COORD, ClosePseudoConsole, CreatePseudoConsole, HPCON, ResizePseudoConsole,
};
use windows_sys::Win32::System::Threading::{
    CREATE_UNICODE_ENVIRONMENT, CreateProcessW, DeleteProcThreadAttributeList,
    EXTENDED_STARTUPINFO_PRESENT, GetExitCodeProcess, INFINITE, InitializeProcThreadAttributeList,
    LPPROC_THREAD_ATTRIBUTE_LIST, PROC_THREAD_ATTRIBUTE_JOB_LIST,
    PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, PROCESS_INFORMATION, STARTF_USESTDHANDLES, STARTUPINFOEXW,
    UpdateProcThreadAttribute, WaitForSingleObject,
};

use super::command_line::CommandLine;
use super::environment::Environment;
use super::steps::Steps;
use crate::flow::Flow;
use crate::{Agent, Size};

/// Atlas's side of a terminal, for as long as that is open.
pub(crate) struct AtlasSide {
    console: Mutex<Console>,
    pub(crate) job: Arc<TerminalJob>,
    /// The program that runs in it now.
    runs: Mutex<Running>,
    /// How much was read of the console that the flow has not.
    pub(super) unread: Arc<AtomicUsize>,
}

impl AtlasSide {
    pub(crate) fn root(&self, _opened_for: ProcessKey) -> ProcessKey {
        self.running().key
    }

    fn running(&self) -> MutexGuard<'_, Running> {
        self.runs.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether the program ended, which its terminal may not have heard yet.
    pub(crate) fn has_left(&self) -> bool {
        self.running().has_ended()
    }

    fn console(&self) -> MutexGuard<'_, Console> {
        self.console.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(super) fn resize(&self, size: Size) {
        self.console().resize(size);
    }

    pub(super) fn runs(
        &self,
        line: &CommandLine,
        environment: &Environment,
        folder: &Path,
    ) -> io::Result<Running> {
        let program = self.console().runs(&self.job, line, environment, folder)?;
        *self.running() = program.clone();
        Ok(program)
    }

    /// Returns the one before, which is still open.
    pub(super) fn takes(&self, console: Console) -> Console {
        mem::replace(&mut *self.console(), console)
    }

    pub(crate) fn has_more_to_read(&self) -> bool {
        self.unread.load(Ordering::Acquire) > 0
    }

    #[expect(
        clippy::unused_self,
        reason = "the other systems write past the flow, into the terminal itself"
    )]
    /// Types `key` behind all that was typed before, of which there is none: whoever asks holds the flow.
    pub(crate) fn press(&self, flow: &mut Flow, key: &str) -> bool {
        flow.type_in(key).is_ok()
    }
}

pub(crate) struct Started {
    pub(crate) atlas_side: AtlasSide,
    pub(crate) program: Carries,
}

impl Started {
    #[expect(clippy::unnecessary_wraps, reason = "the others ask the system")]
    pub(crate) fn key(&self) -> io::Result<ProcessKey> {
        Ok(self.program.first.key)
    }
}

/// What a terminal's thread takes over.
pub(crate) struct Carries {
    pub(super) first: Running,
    /// How the agent stands as that one runs.
    pub(super) agent: Agent,
    pub(super) folder: PathBuf,
    pub(super) steps: Steps,
    pub(super) size: Size,
    pub(super) ends: Ends,
}

/// Atlas's ends of the two pipes of a console.
pub(super) struct Ends {
    pub(super) drawn: PipeReader,
    pub(super) typed: PipeWriter,
}

/// Opens a console and starts what comes first in it.
pub(super) fn start(mut steps: Steps, folder: PathBuf, size: Size) -> io::Result<Started> {
    let (console, ends) = Console::open(size)?;
    let job = Arc::new(TerminalJob::new()?);
    let next = steps.first().ok_or(io::ErrorKind::NotFound)?;
    let agent = next.agent;
    let first = console.runs(&job, &next.line, next.environment, &folder)?;
    let atlas_side = AtlasSide {
        console: Mutex::new(console),
        job,
        runs: Mutex::new(first.clone()),
        unread: Arc::default(),
    };
    let program = Carries {
        first,
        agent,
        folder,
        steps,
        size,
        ends,
    };
    Ok(Started {
        atlas_side,
        program,
    })
}

/// Closes as it drops, and with it ends every program that draws in it. Before Windows 11 24H2 that waits until
/// all it drew was read, so whoever reads must go on.
pub(super) struct Console(HPCON);

impl Console {
    pub(super) fn open(size: Size) -> io::Result<(Self, Ends)> {
        let (reads_typed, typed) = io::pipe()?;
        let (drawn, of_the_console) = io::pipe()?;
        // It has its own of the two that drop here. With these open, the end of what it draws would never be read.
        let console = Self::new(size, &reads_typed, &of_the_console)?;
        Ok((console, Ends { drawn, typed }))
    }

    fn new(size: Size, typed: &PipeReader, drawn: &PipeWriter) -> io::Result<Self> {
        let mut console: HPCON = 0;
        // SAFETY: both ends are open for the call, which makes its own copies, and `console` is a live out
        // pointer.
        let made = unsafe {
            CreatePseudoConsole(
                coordinates(size),
                typed.as_raw_handle(),
                drawn.as_raw_handle(),
                0,
                &raw mut console,
            )
        };
        if made < 0 {
            return Err(io::Error::from_raw_os_error(made));
        }
        Ok(Self(console))
    }

    fn resize(&self, size: Size) {
        // A console that has just gone has no size to keep.
        // SAFETY: the console is open for as long as `self` lives.
        unsafe { ResizePseudoConsole(self.0, coordinates(size)) };
    }

    /// Starts `line` in the console and in `job`: from its first instruction, so nothing it starts is outside.
    fn runs(
        &self,
        job: &TerminalJob,
        line: &CommandLine,
        environment: &Environment,
        folder: &Path,
    ) -> io::Result<Running> {
        let program = with_a_zero(&line.program);
        let mut arguments = line.ended_by_a_zero();
        let folder = with_a_zero(folder);
        let environment = environment.block();
        let job: [HANDLE; 1] = [job.as_handle().as_raw_handle()];
        let mut attributes = Attributes::with_room_for(2)?;
        // SAFETY: the value of this one is the console itself, which outlives the start.
        unsafe {
            attributes.set(
                PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
                self.0 as *const core::ffi::c_void,
                size_of::<HPCON>(),
            )?;
        }
        // SAFETY: the value is a list of one handle that lives, open, until the start is over.
        unsafe {
            attributes.set(
                PROC_THREAD_ATTRIBUTE_JOB_LIST,
                job.as_ptr().cast(),
                size_of_val(&job),
            )?;
        }
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = u32::try_from(size_of::<STARTUPINFOEXW>()).unwrap_or(u32::MAX);
        // Named as none, or the program would draw into Atlas's own where these lead elsewhere.
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.lpAttributeList = attributes.list();
        let mut told = PROCESS_INFORMATION::default();
        // SAFETY: each text ends with a zero and lives until the call returns, `arguments` is this call's to
        // change, the environment ends with two zeros, and `startup` says its own whole size. No handle is
        // inherited.
        let started = unsafe {
            CreateProcessW(
                program.as_ptr(),
                arguments.as_mut_ptr(),
                ptr::null(),
                ptr::null(),
                0,
                EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                environment.as_ptr().cast(),
                folder.as_ptr(),
                &raw const startup.StartupInfo,
                &raw mut told,
            )
        };
        if started == 0 {
            return Err(io::Error::last_os_error());
        }
        // SAFETY: the call succeeded, so both are open handles that nothing else owns.
        let (process, _thread) = unsafe {
            (
                OwnedHandle::from_raw_handle(told.hProcess),
                OwnedHandle::from_raw_handle(told.hThread),
            )
        };
        let key = ProcessKey::of_handle(process.as_handle())?;
        Ok(Running {
            process: Arc::new(process),
            key,
        })
    }
}

impl Drop for Console {
    fn drop(&mut self) {
        // SAFETY: made by `CreatePseudoConsole`, and closed once.
        unsafe { ClosePseudoConsole(self.0) };
    }
}

fn coordinates(size: Size) -> COORD {
    let least_one = |length: u16| i16::try_from(length).unwrap_or(i16::MAX).max(1);
    COORD {
        X: least_one(size.cols),
        Y: least_one(size.rows),
    }
}

fn with_a_zero(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain([0]).collect()
}

/// A program that was started, whatever became of it: its number stays its own while this is held.
#[derive(Clone)]
pub(super) struct Running {
    process: Arc<OwnedHandle>,
    pub(super) key: ProcessKey,
}

impl Running {
    fn has_ended(&self) -> bool {
        // SAFETY: the handle is open for as long as `self` lives, and the call does not wait.
        unsafe { WaitForSingleObject(self.process.as_raw_handle(), 0) == WAIT_OBJECT_0 }
    }

    /// Waits for its end and tells what it left with.
    pub(super) fn outwait(&self) -> io::Result<u32> {
        let process = self.process.as_raw_handle();
        // SAFETY: the handle is open for as long as `self` lives.
        if unsafe { WaitForSingleObject(process, INFINITE) } != WAIT_OBJECT_0 {
            return Err(io::Error::last_os_error());
        }
        let mut code = 0;
        // SAFETY: as before, and `code` is a live out pointer.
        if unsafe { GetExitCodeProcess(process, &raw mut code) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(code)
    }
}

/// What a start is told beside its texts.
struct Attributes {
    /// In words, so that it is aligned.
    room: Vec<usize>,
}

impl Attributes {
    fn with_room_for(count: u32) -> io::Result<Self> {
        let mut size = 0;
        // SAFETY: without a list the call only tells how much one needs.
        unsafe { InitializeProcThreadAttributeList(ptr::null_mut(), count, 0, &raw mut size) };
        let mut room = vec![0_usize; size.div_ceil(size_of::<usize>())];
        let list = room.as_mut_ptr().cast();
        // SAFETY: `room` has the `size` bytes that the call before asked for.
        if unsafe { InitializeProcThreadAttributeList(list, count, 0, &raw mut size) } == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(Self { room })
    }

    const fn list(&mut self) -> LPPROC_THREAD_ATTRIBUTE_LIST {
        self.room.as_mut_ptr().cast()
    }

    /// # Safety
    /// `value` is what `attribute` takes, of `size` bytes, and lives until the start that reads it is over.
    unsafe fn set(
        &mut self,
        attribute: u32,
        value: *const core::ffi::c_void,
        size: usize,
    ) -> io::Result<()> {
        // SAFETY: the list was made by `with_room_for`, and the value is as the caller promises.
        let set = unsafe {
            UpdateProcThreadAttribute(
                self.list(),
                0,
                attribute as usize,
                value,
                size,
                ptr::null_mut(),
                ptr::null(),
            )
        };
        if set == 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }
}

impl Drop for Attributes {
    fn drop(&mut self) {
        // SAFETY: the list was made by `with_room_for`, and is deleted once.
        unsafe { DeleteProcThreadAttributeList(self.list()) };
    }
}
