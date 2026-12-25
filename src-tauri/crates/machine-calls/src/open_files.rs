use rustix::process::{Resource, getrlimit};

/// The soft limit on open files now; `None` in `Rlimit` stands for no limit.
pub fn soft_open_file_limit() -> u64 {
    getrlimit(Resource::Nofile)
        .current
        .unwrap_or(libc::RLIM_INFINITY)
}
