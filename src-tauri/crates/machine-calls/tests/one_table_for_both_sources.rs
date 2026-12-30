//! R-TEST-5: `ScriptedProcesses` stands in for `KernelProcesses` in other crates' tests, so both
//! answer one table of cases alike.

use std::path::PathBuf;

use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Processes, Unlisted};
use machine_calls::resources::{
    ComputerUse, CpuTicks, Memory, ProgramArguments, Resources, Unmeasured, Usage,
};
use machine_calls::scripted::{Scripted, ScriptedProcesses, ScriptedUse};

/// A computer on which `person` runs one stand-in.
struct Scene<S> {
    source: S,
    person: u32,
    stand_in: ProcessKey,
    parent: u32,
    program: PathBuf,
    folder: PathBuf,
    /// The port the stand-in listens on.
    port: u16,
    /// Ends the stand-in, and leaves its number to it until `collect`.
    exit: Box<dyn FnOnce(&mut S)>,
    /// Waits for the stand-in, once it ended, as its parent.
    collect: Box<dyn FnOnce(&mut S)>,
}

impl<S> Scene<S> {
    /// Without the stand-in, which ended and was waited for.
    fn end(mut self) -> S {
        (self.exit)(&mut self.source);
        (self.collect)(&mut self.source);
        self.source
    }
}

impl<S: Processes> Scene<S> {
    fn row(&self) -> Option<ProcessRecord> {
        let own = self.source.own().ok()?;
        own.into_iter().find(|row| row.key == self.stand_in)
    }
}

type Case<S> = (&'static str, fn(Scene<S>) -> bool);

/// Each case answers whether the source said what is true of the scene.
fn cases<S: Processes>() -> [Case<S>; 11] {
    [
        ("own-process-with-its-parent", |scene| {
            scene
                .row()
                .is_some_and(|row| row.parent == scene.parent && row.uid == scene.person)
        }),
        ("no-other-person-s-process", |scene| {
            let own = scene.source.own();
            own.is_ok_and(|own| own.iter().all(|row| row.uid == scene.person))
        }),
        ("its-program-and-folder", |scene| {
            let pid = scene.stand_in.pid();
            scene.source.executable(pid).as_ref() == Some(&scene.program)
                && scene.source.working_folder(pid).as_ref() == Some(&scene.folder)
        }),
        ("among-the-running-programs", |scene| {
            let folder = scene.program.parent().expect("a program lies in a folder");
            let programs = scene.source.programs();
            programs.is_ok_and(|programs| programs.any_under(folder))
        }),
        ("gone-between-list-and-read", |scene| {
            let was_listed = scene.row().is_some();
            let pid = scene.stand_in.pid();
            let source = scene.end();
            was_listed && source.executable(pid).is_none() && source.working_folder(pid).is_none()
        }),
        (
            "there-while-it-runs-and-until-its-parent-waits",
            |mut scene| {
                let ran = scene.source.is_there(scene.stand_in);
                (scene.exit)(&mut scene.source);
                let is_listed = scene
                    .source
                    .own()
                    .is_ok_and(|own| own.iter().any(|row| row.key == scene.stand_in));
                let tells_no_folder = scene.source.working_folder(scene.stand_in.pid()).is_none();
                let waits = scene.source.is_there(scene.stand_in) && !is_listed && tells_no_folder;
                (scene.collect)(&mut scene.source);
                ran && waits && !scene.source.is_there(scene.stand_in)
            },
        ),
        ("another-start-is-another-process", |scene| {
            let later = ProcessKey::fixture_started(scene.stand_in.pid(), 8);
            !scene.source.is_there(later)
        }),
        ("atlas-itself", |scene| {
            let own = scene.source.own();
            own.is_ok_and(|own| own.iter().any(|row| row.key.pid() == scene.source.atlas()))
        }),
        ("a-number-no-process-has", |scene| {
            scene.source.executable(u32::MAX).is_none()
                && scene.source.working_folder(u32::MAX).is_none()
        }),
        ("a-program-that-is-no-login", |scene| {
            let source = &scene.source;
            source.login_parent(scene.stand_in.pid()).is_none()
                && source.login_parent(u32::MAX).is_none()
        }),
        ("in-the-session-of-its-parent", |scene| {
            let source = &scene.source;
            !source.leads_session(scene.stand_in.pid()) && !source.leads_session(u32::MAX)
        }),
    ]
}

/// What only a system with counters for them tells.
fn use_cases<S: Processes + Resources + ProgramArguments>() -> [Case<S>; 5] {
    [
        ("its-memory-and-its-time", |scene| {
            let usage = scene.source.usage(scene.stand_in.pid());
            usage.is_some_and(|usage| usage.memory_bytes > 0 && usage.children_cpu_ns == 0)
        }),
        ("the-port-it-listens-on", |scene| {
            let ports = scene.source.listening_ports(scene.stand_in.pid());
            ports == Some(vec![scene.port])
        }),
        ("its-arguments-after-its-program", |scene| {
            let mut block = vec![0; 1024 * 1024];
            let written = scene.source.arguments(scene.stand_in.pid(), &mut block);
            let told = written.and_then(|written| block.get(4..written));
            let words = [
                scene.program.as_os_str().as_encoded_bytes(),
                b"sleep\x0060\0",
            ];
            told.is_some_and(|told| {
                told.starts_with(words[0])
                    && told.windows(words[1].len()).any(|part| part == words[1])
            }) && scene
                .source
                .arguments(scene.stand_in.pid(), &mut [0; 16])
                .is_none()
        }),
        ("only-its-time-until-its-parent-waits", |mut scene| {
            let pid = scene.stand_in.pid();
            let nothing_but_time = |source: &S| {
                source.listening_ports(pid).is_none()
                    && source.arguments(pid, &mut [0; 4096]).is_none()
            };
            (scene.exit)(&mut scene.source);
            let last = scene.source.usage(pid);
            let while_it_waits = nothing_but_time(&scene.source)
                && last.is_some_and(|last| last.memory_bytes == 0 && last.cpu_ns > 0);
            (scene.collect)(&mut scene.source);
            while_it_waits && nothing_but_time(&scene.source) && scene.source.usage(pid).is_none()
        }),
        ("the-computer-as-a-whole", |scene| {
            scene.source.computer().is_ok_and(|told| {
                told.memory.used_bytes <= told.memory.total_bytes && told.cpu.core_count > 0
            })
        }),
    ]
}

fn scripted() -> Scene<ScriptedProcesses> {
    const PERSON: u32 = 501;
    const PARENT: u32 = 20;
    let process = |pid: u32, uid: u32, program: &str| Scripted {
        record: ProcessRecord {
            key: ProcessKey::fixture_started(pid, 7),
            parent: PARENT,
            uid,
            name: "sleep".into(),
        },
        executable: Some(program.into()),
        working_folder: Some("/repo".into()),
    };
    let stand_in = process(40, PERSON, "/opt/tools/sleep");
    let key = stand_in.record.key;
    let source = ScriptedProcesses::running(PERSON, vec![process(1, 0, "/sbin/launchd"), stand_in]);
    let what = ScriptedUse {
        usage: Some(Usage {
            memory_bytes: 1,
            cpu_ns: 1,
            children_cpu_ns: 0,
        }),
        ports: Some(vec![5173, 5173]),
        arguments: vec!["sleep".into(), "60".into()],
    };
    source.uses(40, what);
    Scene {
        source,
        person: PERSON,
        stand_in: key,
        parent: PARENT,
        program: "/opt/tools/sleep".into(),
        folder: "/repo".into(),
        port: 5173,
        exit: Box::new(move |source| source.exit_uncollected(key)),
        collect: Box::new(move |source| source.end_after_the_list(key)),
    }
}

#[test]
fn the_scripted_source_answers_each_case_as_it_should() {
    for (case, holds) in cases().into_iter().chain(use_cases()) {
        assert!(holds(scripted()), "{case}");
    }
}

#[test]
fn a_missing_list_says_why_and_is_never_an_empty_one() {
    for why in [Unlisted::NoSource, Unlisted::Refused] {
        let source = ScriptedProcesses::unlisted(why);
        assert_eq!(source.own(), Err(why));
        assert_eq!(source.programs(), Err(why));
    }
}

#[test]
fn a_computer_that_is_not_measured_says_why() {
    let source = scripted().source;
    for why in [Unmeasured::NoSource, Unmeasured::Refused] {
        source.uses_as_a_whole(Err(why));
        assert_eq!(source.computer(), Err(why));
    }
    let told = ComputerUse {
        memory: Memory {
            used_bytes: 1,
            total_bytes: 2,
            pressure: None,
        },
        cpu: CpuTicks {
            busy: [1, 2, 3],
            idle: 4,
            core_count: 5,
        },
        gpu_percent: None,
        load_average: None,
    };
    source.uses_as_a_whole(Ok(told));
    assert_eq!(source.computer(), Ok(told));
}

#[test]
fn a_list_without_atlas_itself_is_a_refusal() {
    let source = scripted().source;
    source.hide_atlas();
    assert_eq!(
        source.own(),
        Err(Unlisted::Refused),
        "[R-STATE-6] source `process-list` left Atlas itself out and answered a list"
    );
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
mod on_this_system {
    use std::cell::RefCell;
    use std::net::TcpListener;
    use std::os::fd::OwnedFd;
    use std::os::unix::fs::MetadataExt;
    use std::os::unix::process::CommandExt as _;
    use std::process::{Child, Command, Stdio};
    use std::rc::Rc;
    use std::time::Duration;

    use machine_calls::processes::KernelProcesses;
    use machine_calls::signal::exit_uncollected;

    use super::{ProcessKey, Processes as _, Scene, cases, scripted};
    #[cfg(target_os = "macos")]
    use machine_calls::resources::Resources as _;

    struct Ended(Child);

    impl Ended {
        fn exit(&mut self) {
            let _ = self.0.kill();
            while matches!(exit_uncollected(&self.0), Ok(None)) {
                std::thread::sleep(Duration::from_millis(1));
            }
        }
    }

    impl Drop for Ended {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    /// A process ended before it was given the processor has used no time, and no case is about that.
    #[cfg(target_os = "macos")]
    fn wait_until_it_ran(pid: u32) {
        let has_run = (0..5_000).any(|_| {
            let used = KernelProcesses.usage(pid).map_or(0, |usage| usage.cpu_ns);
            if used == 0 {
                std::thread::sleep(Duration::from_millis(1));
            }
            used > 0
        });
        assert!(has_run, "the stand-in never ran");
    }

    fn kernel(folder: &tempfile::TempDir) -> Scene<KernelProcesses> {
        let folder = folder.path().canonicalize().expect("its canonical path");
        let program = std::fs::canonicalize("/bin/sleep").expect("the stand-in's program");
        let listener = TcpListener::bind("127.0.0.1:0").expect("a free port");
        let port = listener.local_addr().expect("its address").port();
        let child = Command::new(&program)
            .arg0("sleep")
            .arg("60")
            .current_dir(&folder)
            // Its standard input listens, so the kernel lists the port as its own.
            .stdin(Stdio::from(OwnedFd::from(listener)))
            .spawn()
            .expect("the stand-in starts");
        let stand_in = ProcessKey::of_child(&child).expect("its start");
        #[cfg(target_os = "macos")]
        wait_until_it_ran(stand_in.pid());
        let child = Rc::new(RefCell::new(Some(Ended(child))));
        let exiting = Rc::clone(&child);
        Scene {
            source: KernelProcesses,
            person: std::fs::metadata(&folder).expect("the folder").uid(),
            stand_in,
            parent: std::process::id(),
            program,
            folder,
            port,
            exit: Box::new(move |_| {
                exiting.borrow_mut().as_mut().expect("it runs").exit();
            }),
            collect: Box::new(move |_| drop(child.take())),
        }
    }

    #[test]
    fn both_sources_answer_every_case_alike() {
        let folder = tempfile::tempdir().expect("a temporary folder");
        let of_a_list = cases().into_iter().zip(cases());
        #[cfg(target_os = "macos")]
        let of_a_list = of_a_list.chain(super::use_cases().into_iter().zip(super::use_cases()));
        for ((case, by_script), (_, by_kernel)) in of_a_list {
            assert_eq!(
                by_script(scripted()),
                by_kernel(kernel(&folder)),
                "[R-TEST-5] `ScriptedProcesses` answered case `{case}` differently from \
                 `KernelProcesses`"
            );
        }
    }

    /// As Claude Code and Codex start each command. `perl` has `setsid`, which macOS ships no
    /// program for.
    #[test]
    fn a_program_that_started_a_session_leads_it_until_it_ends() {
        let mut child = Command::new("perl")
            .args([
                "-MPOSIX",
                "-e",
                "POSIX::setsid(); print \"in\\n\"; $| = 1; close STDOUT; sleep 60",
            ])
            .stdout(Stdio::piped())
            .spawn()
            .expect("perl starts");
        let mut said = String::new();
        let out = child.stdout.as_mut().expect("its output");
        std::io::Read::read_to_string(out, &mut said).expect("it says it is in");
        let mut child = Ended(child);
        assert!(KernelProcesses.leads_session(child.0.id()));
        assert!(!KernelProcesses.leads_session(u32::MAX));
        child.exit();
        let pid = child.0.id();
        drop(child);
        assert!(!KernelProcesses.leads_session(pid));
    }
}

#[cfg(not(target_os = "macos"))]
#[test]
fn this_system_measures_nothing_and_says_so() {
    use machine_calls::processes::KernelProcesses;
    assert_eq!(
        KernelProcesses.computer(),
        Err(Unmeasured::NoSource),
        "[R-STATE-6] source `load` has no implementation here and answered figures"
    );
    let own = std::process::id();
    assert!(KernelProcesses.usage(own).is_none() && KernelProcesses.listening_ports(own).is_none());
}

#[cfg(not(any(target_os = "macos", target_os = "linux")))]
#[test]
fn this_system_answers_no_source_and_no_list() {
    use machine_calls::processes::KernelProcesses;
    assert_eq!(
        KernelProcesses.own(),
        Err(Unlisted::NoSource),
        "[R-STATE-6] source `process-list` has no implementation here and answered a list"
    );
    assert_eq!(KernelProcesses.programs(), Err(Unlisted::NoSource));
}
