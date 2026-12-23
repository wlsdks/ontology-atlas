//! The kernel's per-process records through `libproc`: the pid listing, a process's BSD record
//! and its short form, its working folder, its executable, its resource usage and the TCP ports it
//! listens on. Each answer is
//! copied out of a buffer exactly the size the call is told, so nothing here reads past what the
//! kernel wrote.

use std::mem::{MaybeUninit, size_of};

/// Every pid the kernel lists now, `None` when it refuses the listing.
pub(crate) fn all_process_ids() -> Option<Vec<libc::pid_t>> {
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

/// `PROC_PIDTBSDINFO`: owner, parent, name and start time.
pub(crate) fn bsd_info(pid: libc::pid_t) -> Option<libc::proc_bsdinfo> {
    process_record(pid, libc::PROC_PIDTBSDINFO, 0)
}

/// `PROC_PIDTBSDINFO` that also answers for an exited child not yet waited for, whose number
/// is still its own: the record a process key's start time is read from.
pub(crate) fn bsd_info_including_exited(pid: libc::pid_t) -> Option<libc::proc_bsdinfo> {
    process_record(pid, libc::PROC_PIDTBSDINFO, INCLUDING_EXITED)
}

/// What `PROC_PIDT_SHORTBSDINFO` says of a process that is kept: its parent, its real user and its
/// kernel name (at most 16 bytes); its other fields are dropped here.
pub(crate) struct ShortRecord {
    pub(crate) parent: u32,
    pub(crate) real_uid: libc::uid_t,
    pub(crate) name: String,
}

/// `PROC_PIDT_SHORTBSDINFO`: answers also for a process running with another effective user, such
/// as the setuid `login` a terminal starts a shell through, where `PROC_PIDTBSDINFO` is refused.
pub(crate) fn short_record(pid: libc::pid_t) -> Option<ShortRecord> {
    let info: libc::proc_bsdshortinfo = process_record(pid, libc::PROC_PIDT_SHORTBSDINFO, 0)?;
    let name: Vec<u8> = info
        .pbsi_comm
        .iter()
        .take_while(|byte| **byte != 0)
        .map(|byte| byte.cast_unsigned())
        .collect();
    Some(ShortRecord {
        parent: info.pbsi_ppid,
        real_uid: info.pbsi_ruid,
        name: String::from_utf8_lossy(&name).into_owned(),
    })
}

/// `PROC_PIDVNODEPATHINFO`: the working folder and root folder.
pub(crate) fn vnode_path_info(pid: libc::pid_t) -> Option<libc::proc_vnodepathinfo> {
    process_record(pid, libc::PROC_PIDVNODEPATHINFO, 0)
}

/// The executable's path as the kernel stores it.
pub(crate) fn executable_path(pid: libc::pid_t) -> Option<Vec<u8>> {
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
pub(crate) fn listening_tcp_ports(pid: libc::pid_t) -> Option<Vec<u16>> {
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
pub(crate) fn resource_usage_v2(pid: libc::pid_t) -> Option<libc::rusage_info_v2> {
    resource_usage(pid, libc::RUSAGE_INFO_V2)
}

/// `RUSAGE_INFO_V4`: adds the lifetime-peak physical footprint.
#[cfg(test)]
pub(crate) fn resource_usage_v4(pid: libc::pid_t) -> Option<libc::rusage_info_v4> {
    resource_usage(pid, libc::RUSAGE_INFO_V4)
}

/// A process's current and lifetime-peak physical footprint in MiB, as Activity Monitor counts
/// it; NaN when the kernel does not answer.
#[cfg(test)]
pub(crate) fn footprint_mib(pid: u32) -> (f64, f64) {
    let mib = |bytes: u64| answer_format::number::nearest(bytes) / 1_048_576.0;
    libc::pid_t::try_from(pid)
        .ok()
        .and_then(resource_usage_v4)
        .map_or((f64::NAN, f64::NAN), |info| {
            (
                mib(info.ri_phys_footprint),
                mib(info.ri_lifetime_max_phys_footprint),
            )
        })
}

#[cfg(test)]
mod tests {
    use super::{listening_tcp_ports, short_record};

    /// The short record names this test's own process: its parent and its real user.
    #[test]
    fn the_short_record_names_the_parent_and_the_real_user() {
        let own = libc::pid_t::try_from(std::process::id()).expect("a pid");
        let record = short_record(own).expect("its own record");
        assert_eq!(
            record.parent,
            rustix::process::getppid().map_or(0, |pid| pid.as_raw_nonzero().get().cast_unsigned())
        );
        assert_eq!(record.real_uid, rustix::process::getuid().as_raw());
        assert!(!record.name.is_empty() && record.name.len() <= 16);
        assert!(short_record(-1).is_none());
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

        let own = libc::pid_t::try_from(std::process::id()).expect("a pid");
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
        assert!(listening_tcp_ports(-1).is_none());
    }
}
