//! A Windows child and every program it starts, held in one job, so a timeout or an End ends the
//! whole tree: Windows has no process group to signal, and `taskkill /T` finds no grandchild once
//! its parent has exited. The child starts suspended and runs only once it is in the job, so
//! nothing it starts can be created outside it.

use std::io;
use std::os::windows::io::AsHandle;
use std::os::windows::process::{ChildExt, CommandExt};
use std::process::{Child, Command};
use std::time::{Duration, Instant};

use windows_sys::Win32::System::Threading::{CREATE_NO_WINDOW, CREATE_SUSPENDED};

use crate::system_calls::windows::{KillOnCloseJob, resume_thread};

/// The job a child runs in. Dropping it ends every process still in it.
pub(crate) struct TreeJob(KillOnCloseJob);

impl TreeJob {
    /// Places `child`, started by [`start_suspended`], in a new job, then lets it run. The child
    /// is not killed on an error; its caller kills it, before it ran.
    pub(crate) fn hold(child: &Child) -> io::Result<Self> {
        let job = KillOnCloseJob::new()?;
        job.assign(child.as_handle())?;
        resume_thread(child.main_thread_handle())?;
        Ok(Self(job))
    }

    /// Ends the child and every process it started.
    pub(crate) fn end(self) -> io::Result<()> {
        self.0.terminate()
    }

    /// [`Self::end`], and a wait of at most `limit` for the processes to be gone: Windows ends them
    /// after the call returns, and deletes no program that still runs.
    pub(crate) fn end_within(self, limit: Duration) -> io::Result<()> {
        self.0.terminate()?;
        let deadline = Instant::now() + limit;
        while !self.is_empty() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
        Ok(())
    }

    /// Whether every process the job held has exited. A job that cannot be asked counts as busy.
    pub(crate) fn is_empty(&self) -> bool {
        self.0.active_processes().is_ok_and(|running| running == 0)
    }

    /// Closes the job and leaves the processes still in it running, as a Unix process group that
    /// is not signalled lives on.
    pub(crate) fn release(self) -> io::Result<()> {
        self.0.release()
    }
}

/// No console window, as `hide_console` sets, and `CREATE_SUSPENDED`, so the child runs no
/// instruction before [`TreeJob::hold`] has placed it.
pub(crate) fn start_suspended(command: &mut Command) -> &mut Command {
    command.creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED)
}

/// Spawns `command` suspended and in a job of its own. A child that cannot be placed is killed
/// before it ran, and the answer is the error.
pub(crate) fn spawn_held(command: &mut Command) -> io::Result<(Child, TreeJob)> {
    let mut child = start_suspended(command).spawn()?;
    match TreeJob::hold(&child) {
        Ok(job) => Ok((child, job)),
        Err(error) => {
            let _ = child.kill();
            let _ = child.wait();
            Err(error)
        }
    }
}
