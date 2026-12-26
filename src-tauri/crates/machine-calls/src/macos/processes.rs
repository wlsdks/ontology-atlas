//! The kernel's per-process records through `libproc`: the pid listing, a process's BSD record
//! and its short form, its working folder, its executable, its resource usage and the TCP ports it
//! listens on. Each answer is
//! copied out of a buffer exactly the size the call is told, so nothing here reads past what the
//! kernel wrote.

use std::ffi::OsString;
use std::mem::{MaybeUninit, size_of};
use std::os::unix::ffi::OsStringExt;
use std::path::{Path, PathBuf};

use crate::process_key::{ProcessKey, StartTime};
use crate::processes::{ProcessRecord, SessionTerminal, Unlisted};
use crate::signal;

pub(crate) fn own_uid() -> u32 {
    rustix::process::getuid().as_raw()
}

/// Every process the kernel lists now.
pub(crate) fn process_ids() -> Result<Vec<u32>, Unlisted> {
    let ids = all_process_ids().ok_or(Unlisted::Refused)?;
    Ok(ids
        .into_iter()
        .filter_map(|pid| u32::try_from(pid).ok())
        .filter(|pid| *pid > 0)
        .collect())
}

/// The record of `pid` when `uid` runs it.
pub(crate) fn record_of(pid: u32, uid: u32) -> Option<ProcessRecord> {
    let info: libc::proc_bsdinfo = process_record(raw(pid)?, libc::PROC_PIDTBSDINFO, 0)?;
    (info.pbi_uid == uid).then(|| ProcessRecord {
        key: ProcessKey::of_record(pid, StartTime::of_bsd_info(&info)),
        parent: info.pbi_ppid,
        uid,
        name: text_of(&info.pbi_comm),
    })
}

/// The program file; none once it is deleted, though the program still runs.
pub(crate) fn executable(pid: u32) -> Option<PathBuf> {
    executable_path(raw(pid)?).map(|path| PathBuf::from(OsString::from_vec(path)))
}

pub(crate) fn working_folder(pid: u32) -> Option<PathBuf> {
    let info: libc::proc_vnodepathinfo = process_record(raw(pid)?, libc::PROC_PIDVNODEPATHINFO, 0)?;
    let path: Vec<libc::c_char> = info.pvi_cdir.vip_path.iter().flatten().copied().collect();
    let path = bytes_of(&path);
    (!path.is_empty()).then(|| PathBuf::from(OsString::from_vec(path)))
}

pub(crate) fn leads_session(pid: u32) -> bool {
    signal::pid(pid).is_ok_and(|pid| rustix::process::getsid(Some(pid)) == Ok(pid))
}

pub(crate) fn is_copy_of_its_parent(pid: u32) -> bool {
    /// `PROC_FLAG_EXEC` of `sys/proc_info.h`: the process has called `exec`.
    const HAS_STARTED_A_PROGRAM: u32 = 0x4000;
    let info = raw(pid)
        .and_then(|pid| process_record::<libc::proc_bsdinfo>(pid, libc::PROC_PIDTBSDINFO, 0));
    info.is_some_and(|info| info.pbi_flags & HAS_STARTED_A_PROGRAM == 0)
}

fn raw(pid: u32) -> Option<libc::pid_t> {
    libc::pid_t::try_from(pid).ok()
}

/// The bytes before the first NUL.
fn bytes_of(field: &[libc::c_char]) -> Vec<u8> {
    field
        .iter()
        .take_while(|byte| **byte != 0)
        .map(|byte| byte.cast_unsigned())
        .collect()
}

fn text_of(field: &[libc::c_char]) -> String {
    String::from_utf8_lossy(&bytes_of(field)).into_owned()
}

/// `None` when the kernel refuses the listing.
fn all_process_ids() -> Option<Vec<libc::pid_t>> {
    /// Room for processes that start between the count and the listing.
    const LISTING_SLACK: usize = 64;

    // SAFETY: a null buffer of size 0 asks only for the number of pids.
    let estimate = unsafe { libc::proc_listallpids(std::ptr::null_mut(), 0) };
    let estimate = usize::try_from(estimate).ok().filter(|count| *count > 0)?;
    let mut pids = vec![0 as libc::pid_t; estimate + LISTING_SLACK];
    let bytes = libc::c_int::try_from(pids.len() * size_of::<libc::pid_t>()).ok()?;
    // SAFETY: the buffer holds `bytes` bytes of pids, the size the call is told.
    let listed = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), bytes) };
    let listed = usize::try_from(listed).ok().filter(|count| *count > 0)?;
    pids.truncate(listed.min(pids.len()));
    Some(pids)
}

/// `proc_pidinfo`'s argument that lets `PROC_PIDTBSDINFO` answer for a process that has exited
/// and that its parent has not yet waited for.
const INCLUDING_EXITED: u64 = 1;

/// One `proc_pidinfo` record of type `T` for `flavor`, when the kernel wrote all of it.
fn process_record<T: Copy>(pid: libc::pid_t, flavor: libc::c_int, arg: u64) -> Option<T> {
    let mut info = MaybeUninit::<T>::zeroed();
    let size = libc::c_int::try_from(size_of::<T>()).ok()?;
    // SAFETY: the buffer is exactly one `T`, the size the call is told; each caller pairs `T`
    // with the flavor whose record it is.
    let written = unsafe { libc::proc_pidinfo(pid, flavor, arg, info.as_mut_ptr().cast(), size) };
    // SAFETY: the buffer was zeroed, and the kernel filled all `size` bytes; both records are
    // plain integers and byte arrays, valid for any bit pattern.
    (written == size).then(|| unsafe { info.assume_init() })
}

/// `PROC_PIDTBSDINFO` that also answers for an exited child not yet waited for, whose number
/// is still its own: the record a process key's start time is read from.
pub(crate) fn bsd_info_including_exited(pid: u32) -> Option<libc::proc_bsdinfo> {
    process_record(raw(pid)?, libc::PROC_PIDTBSDINFO, INCLUDING_EXITED)
}

/// `PROC_PIDT_SHORTBSDINFO` answers also for a process that runs with another effective user, such
/// as the setuid `login` a terminal starts a shell through, where `PROC_PIDTBSDINFO` is refused.
fn short_record(pid: u32) -> Option<libc::proc_bsdshortinfo> {
    process_record(raw(pid)?, libc::PROC_PIDT_SHORTBSDINFO, 0)
}

pub(crate) fn login_parent(pid: u32) -> Option<u32> {
    let record = short_record(pid)?;
    (record.pbsi_ruid == own_uid() && text_of(&record.pbsi_comm) == "login")
        .then_some(record.pbsi_ppid)
}

/// The processes the kernel lists for the terminal `device`.
pub(crate) fn on_terminal(SessionTerminal { device, .. }: SessionTerminal) -> Vec<u32> {
    /// `PROC_TTY_ONLY` in `<sys/proc_info.h>`, which `libc` does not name.
    const OF_A_TERMINAL: u32 = 3;
    let mut room = 64;
    loop {
        let mut pids = vec![0 as libc::pid_t; room];
        let Ok(bytes) = libc::c_int::try_from(room * size_of::<libc::pid_t>()) else {
            return Vec::new();
        };
        // SAFETY: the buffer holds `bytes` bytes of pids, the size the call is told.
        let written =
            unsafe { libc::proc_listpids(OF_A_TERMINAL, device, pids.as_mut_ptr().cast(), bytes) };
        let count = usize::try_from(written).unwrap_or(0) / size_of::<libc::pid_t>();
        if count < room {
            pids.truncate(count);
            return pids
                .into_iter()
                .filter_map(|pid| u32::try_from(pid).ok())
                .collect();
        }
        room *= 2;
    }
}

/// The executable's path as the kernel stores it.
fn executable_path(pid: libc::pid_t) -> Option<Vec<u8>> {
    /// `PROC_PIDPATHINFO_MAXSIZE` in `<libproc.h>`.
    const PATH_MAX_BYTES: u32 = 4 * 1024;
    let mut buffer = vec![0u8; PATH_MAX_BYTES as usize];
    // SAFETY: the buffer holds `PATH_MAX_BYTES` bytes, the size the call is told.
    let written = unsafe { libc::proc_pidpath(pid, buffer.as_mut_ptr().cast(), PATH_MAX_BYTES) };
    let written = usize::try_from(written).ok().filter(|count| *count > 0)?;
    buffer.truncate(written.min(buffer.len()));
    Some(buffer)
}

/// `struct socket_fdinfo` of `<sys/proc_info.h>`, as far as a listening TCP port needs it: the
/// skipped bytes hold addresses, options and buffers no caller is given.
#[repr(C, align(8))]
#[derive(Clone, Copy)]
struct SocketRecord {
    before_kind: [u8; 256],
    kind: libc::c_int,
    /// Padding, then the other end's port.
    after_kind: [u32; 2],
    /// In network byte order, in the first two bytes.
    local_port: libc::c_int,
    before_tcp_state: [u8; 72],
    tcp_state: libc::c_int,
    after_tcp_state: [u8; 444],
}

const _: () = {
    assert!(size_of::<SocketRecord>() == 792);
    assert!(std::mem::offset_of!(SocketRecord, kind) == 256);
    assert!(std::mem::offset_of!(SocketRecord, local_port) == 268);
    assert!(std::mem::offset_of!(SocketRecord, tcp_state) == 344);
};

/// The TCP ports a process listens on, in order, each once however many addresses it has. `None`
/// when the kernel lists no descriptor of it: it ended, or Atlas may not ask.
pub(crate) fn listening_tcp_ports(pid: u32) -> Option<Vec<u16>> {
    let pid = raw(pid)?;
    let mut ports: Vec<u16> = descriptors(pid)?
        .iter()
        .filter(|descriptor| i32::try_from(descriptor.proc_fdtype) == Ok(libc::PROX_FDTYPE_SOCKET))
        .filter_map(|descriptor| listening_tcp_port(pid, descriptor.proc_fd))
        .collect();
    ports.sort_unstable();
    ports.dedup();
    Some(ports)
}

fn descriptors(pid: libc::pid_t) -> Option<Vec<libc::proc_fdinfo>> {
    let mut room = 256;
    loop {
        let mut listed = vec![
            libc::proc_fdinfo {
                proc_fd: 0,
                proc_fdtype: 0,
            };
            room
        ];
        let bytes = libc::c_int::try_from(room * size_of::<libc::proc_fdinfo>()).ok()?;
        // SAFETY: the buffer holds `bytes` bytes of descriptor records, the size the call is told.
        let written = unsafe {
            libc::proc_pidinfo(
                pid,
                libc::PROC_PIDLISTFDS,
                0,
                listed.as_mut_ptr().cast(),
                bytes,
            )
        };
        let written = usize::try_from(written).ok().filter(|bytes| *bytes > 0)?;
        let count = written / size_of::<libc::proc_fdinfo>();
        if count < room {
            listed.truncate(count);
            return Some(listed);
        }
        room *= 2;
    }
}

fn listening_tcp_port(pid: libc::pid_t, descriptor: i32) -> Option<u16> {
    /// `PROC_PIDFDSOCKETINFO`, `SOCKINFO_TCP` and `TSI_S_LISTEN` in `<sys/proc_info.h>`.
    const SOCKET_INFO: libc::c_int = 3;
    const KIND_TCP: libc::c_int = 2;
    const STATE_LISTEN: libc::c_int = 1;

    let mut record = MaybeUninit::<SocketRecord>::zeroed();
    let size = libc::c_int::try_from(size_of::<SocketRecord>()).ok()?;
    // SAFETY: the buffer is one `SocketRecord`, as large as `struct socket_fdinfo`, the size the
    // call is told.
    let written = unsafe {
        libc::proc_pidfdinfo(
            pid,
            descriptor,
            SOCKET_INFO,
            record.as_mut_ptr().cast(),
            size,
        )
    };
    if written != size {
        return None;
    }
    // SAFETY: the buffer was zeroed and holds only integers, valid for any bit pattern.
    let record = unsafe { record.assume_init() };
    let [high, low, ..] = record.local_port.to_ne_bytes();
    (record.kind == KIND_TCP && record.tcp_state == STATE_LISTEN)
        .then_some(u16::from_be_bytes([high, low]))
}

fn resource_usage<T: Copy>(pid: libc::pid_t, flavor: libc::c_int) -> Option<T> {
    let mut info = MaybeUninit::<T>::zeroed();
    // SAFETY: the buffer is one `T`, the struct of the flavor each caller asks for.
    let status = unsafe { libc::proc_pid_rusage(pid, flavor, info.as_mut_ptr().cast()) };
    // SAFETY: the call succeeded and filled the struct, which holds only integers.
    (status == 0).then(|| unsafe { info.assume_init() })
}

/// `RUSAGE_INFO_V2`: CPU time and physical footprint.
pub(crate) fn resource_usage_v2(pid: u32) -> Option<libc::rusage_info_v2> {
    resource_usage(raw(pid)?, libc::RUSAGE_INFO_V2)
}

/// `RUSAGE_INFO_V4`: a process's physical footprint now and at its highest, in MiB, as Activity
/// Monitor counts it.
#[cfg(any(test, feature = "test-hooks"))]
pub fn footprint_mib(pid: u32) -> Option<(f64, f64)> {
    let mib = |bytes: u64| Some(f64::from(u32::try_from(bytes / 1024).ok()?) / 1024.0);
    let info: libc::rusage_info_v4 = resource_usage(raw(pid)?, libc::RUSAGE_INFO_V4)?;
    Some((
        mib(info.ri_phys_footprint)?,
        mib(info.ri_lifetime_max_phys_footprint)?,
    ))
}

/// How often a process woke a processor that rested, since it started. Activity Monitor's Idle Wake Ups
/// is the same count over a second.
#[cfg(any(test, feature = "test-hooks"))]
pub fn wakeups(pid: u32) -> Option<u64> {
    let info = resource_usage_v2(pid)?;
    Some(
        info.ri_pkg_idle_wkups
            .saturating_add(info.ri_interrupt_wkups),
    )
}

/// The app macOS holds answerable for a process: for one of WebKit's, the app whose page it serves,
/// though it is no child of it.
pub fn answerable_for(pid: u32) -> Option<u32> {
    unsafe extern "C" {
        fn responsibility_get_pid_responsible_for_pid(pid: libc::pid_t) -> libc::pid_t;
    }
    let pid = raw(pid)?;
    // SAFETY: libSystem's own function; it takes and returns a process id and keeps nothing.
    let answerable = unsafe { responsibility_get_pid_responsible_for_pid(pid) };
    u32::try_from(answerable).ok().filter(|pid| *pid > 0)
}

/// Whether this is one of the programs of macOS's WebKit, which draw and fetch for a page. The kernel
/// names them below `/System/Volumes/Preboot/Cryptexes/OS`, where macOS puts them since 13, and `ps`
/// without that.
fn is_of_webkit(program: &Path) -> bool {
    let program = program.to_string_lossy();
    program.starts_with("/System/")
        && program.contains("/System/Library/Frameworks/WebKit.framework/")
}

/// The programs of WebKit among these processes of this user, each with what tells it from a later one
/// of the same number.
pub fn webkit_among(pids: &[u32]) -> Vec<ProcessKey> {
    let key_of = |pid: &u32| {
        let key = record_of(*pid, own_uid())?.key;
        // Asked after the key is known, so that the answer is of the process the key names.
        let program = executable(*pid)?;
        is_of_webkit(&program).then_some(key)
    };
    pids.iter().filter_map(key_of).collect()
}

/// Ends those that still run, and says how many. They do not listen to `TERM`.
pub fn end_webkit(processes: &[ProcessKey]) -> usize {
    let kill = |key: &&ProcessKey| key.signal(rustix::process::Signal::KILL).is_ok();
    processes.iter().filter(kill).count()
}

#[cfg(test)]
mod tests {
    use super::{is_of_webkit, listening_tcp_ports, login_parent, own_uid, short_record, text_of};

    #[test]
    fn webkit_is_known_by_both_of_its_names() {
        let own = "System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.GPU.xpc/Contents/MacOS/com.apple.WebKit.GPU";
        for before in ["/", "/System/Volumes/Preboot/Cryptexes/OS/"] {
            assert!(is_of_webkit(format!("{before}{own}").as_ref()), "{before}");
        }
        for other in [format!("/Users/one/{own}"), "/System/Library/one".into()] {
            assert!(!is_of_webkit(other.as_ref()), "{other}");
        }
    }

    #[test]
    fn no_other_program_is_taken_for_one_of_webkit() {
        let own = std::process::id();
        let login = login_parent(own).unwrap_or(1);
        assert!(super::webkit_among(&[own, login, 1, 0, u32::MAX]).is_empty());
    }

    /// The short record names this test's own process: its parent, its real user and its name.
    #[test]
    fn the_short_record_names_the_parent_and_the_real_user() {
        let own = std::process::id();
        let record = short_record(own).expect("its own record");
        assert_eq!(
            record.pbsi_ppid,
            rustix::process::getppid().map_or(0, |pid| pid.as_raw_nonzero().get().cast_unsigned())
        );
        assert_eq!(record.pbsi_ruid, own_uid());
        assert!(!text_of(&record.pbsi_comm).is_empty());
        assert!(short_record(u32::MAX).is_none());
        assert_eq!(login_parent(own), None, "this test is no login");
    }

    /// This process listens on two TCP ports, one of them on both address families, beside a
    /// connected, a UDP and a Unix socket and more descriptors than one buffer holds.
    #[test]
    fn only_listening_tcp_ports_are_told_each_once() {
        use std::net::{TcpListener, TcpStream, UdpSocket};
        use std::os::unix::net::UnixListener;

        let first = TcpListener::bind("127.0.0.1:0").expect("a port");
        let second = TcpListener::bind("[::1]:0").expect("a port");
        let port = |listener: &TcpListener| listener.local_addr().expect("bound").port();
        let both_families = TcpListener::bind(("127.0.0.1", port(&second)));
        let client = TcpStream::connect(("127.0.0.1", port(&first))).expect("connected");
        let udp = UdpSocket::bind("127.0.0.1:0").expect("a UDP port");
        let folder = tempfile::tempdir().expect("a temporary folder");
        let _unix = UnixListener::bind(folder.path().join("socket")).expect("a Unix socket");
        let _more_descriptors: Vec<_> = (0..300)
            .map(|_| std::fs::File::open("/dev/null").expect("a descriptor"))
            .collect();

        let own = std::process::id();
        let told = listening_tcp_ports(own).expect("its own descriptors");
        let times = |wanted: u16| told.iter().filter(|port| **port == wanted).count();
        assert_eq!(times(port(&first)), 1);
        assert_eq!(
            times(port(&second)),
            1,
            "bound twice: {}",
            both_families.is_ok()
        );
        assert_eq!(times(client.local_addr().expect("connected").port()), 0);
        assert_eq!(times(udp.local_addr().expect("bound").port()), 0);
        assert!(listening_tcp_ports(u32::MAX).is_none());
    }
}
