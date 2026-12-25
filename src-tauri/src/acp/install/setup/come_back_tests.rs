//! The whole of an install but its downloads, on this computer: the real commands, questions and
//! undoing, with stand-ins for Node.js, npm and Claude Code.

use std::path::Path;
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use super::effects::run_command;
use super::jobs::{SetupJob, SetupJobs};
use super::run::{Effects, run_plan};
use super::{Inputs, Plan, StepKind, plan};
use crate::acp::detection::command_lookup::FsProbe;
use crate::acp::install::adapter::FetchPlan;
use crate::acp::install::answers::AgentPrograms;
use crate::acp::install::child_run::ChildFailure;
use crate::acp::install::cli::{AgentPackage, managed_cli_prefix};
use crate::acp::install::disk::{Volume, volume};
use crate::acp::install::failure::{InstallError, Reason};
use crate::acp::install::node;
use crate::acp::isolation::CurrentLogin;

/// The app's own commands and questions, without the downloads.
struct OnThisComputer<'a> {
    job: &'a SetupJob,
    programs: &'a AgentPrograms,
}

impl Effects for OnThisComputer<'_> {
    fn volume(&self, at: &Path) -> Option<Volume> {
        volume(at)
    }

    fn download(
        &self,
        _: &str,
        _: &Path,
        _: u64,
        _: &AtomicBool,
        _: &dyn Fn(u64),
    ) -> Result<(), InstallError> {
        panic!("Node.js is here")
    }

    fn run(
        &self,
        command: Command,
        stop: &AtomicBool,
        line: &dyn Fn(&str),
    ) -> Result<(), ChildFailure> {
        run_command(command, self.job, stop, Duration::from_secs(30), line)
    }

    fn fetch_connector(&self, plan: FetchPlan, _: &AtomicBool) -> Result<(), InstallError> {
        let bin = plan.entry.join("node_modules/.bin");
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(bin.join("claude-agent-acp"), b"").unwrap();
        std::fs::write(plan.entry.join("package.json"), b"{}").unwrap();
        Ok(())
    }

    fn starts(&self, program: &Path) -> bool {
        self.programs.starts(program)
    }
}

/// The person's own path through a failure: the disk fills while they are away, twice, then
/// Atlas ends in the middle, then it works. Each time they come back the plan says what
/// happened and the disk holds what the plan says.
#[test]
fn a_failed_install_says_the_same_as_the_disk_each_time_the_person_comes_back() {
    const ID: &str = "claude-acp";
    let base = crate::test_folder::TestFolder::new("setup-failures");
    let (home, bin, app_data) = (base.join("home"), base.join("bin"), base.join("app"));
    for dir in [&home, &bin] {
        std::fs::create_dir_all(dir).unwrap();
    }
    let works = base.join("works");
    crate::test_program::write_stand_in(&bin.join("node"), "echo v24.0.0");
    crate::test_program::write_stand_in(&bin.join("npx"), "exit 0");
    crate::test_program::write_stand_in(
        &bin.join("npm"),
        &format!(
            "/bin/mkdir -p \"$3/lib/node_modules/@anthropic-ai/claude-code\" \"$3/bin\"\n\
             printf '#!/bin/sh\\n[ -e \"%s\" ] && echo 2.1.237\\n' '{works}' > \"$3/bin/claude\"\n\
             /bin/chmod +x \"$3/bin/claude\"\n\
             [ -e '{works}' ] && exit 0\n\
             echo 'npm error code ENOSPC' >&2; exit 1",
            works = works.display()
        ),
    );
    let programs = AgentPrograms::new(Some(&home), Some(bin.as_os_str()), None);
    let (_, list_dir, read_text, _) = crate::acp::detection::login_probe::real_probe();
    let is_executable = |path: &Path| path.starts_with(&*base) && programs.count(path);
    let come_back = || -> Plan {
        plan(&Inputs {
            runtime_id: ID,
            home: Some(&home),
            path_env: Some(bin.as_os_str()),
            app_data: &app_data,
            probe: &FsProbe {
                is_executable: &is_executable,
                list_dir: &list_dir,
                read_text: &read_text,
                login_ok: &|_, _, _, _| None,
            },
            sign_in: &|_, _| (CurrentLogin::App, None),
            node_artifact: node::MANAGED_NODE,
        })
        .unwrap()
    };
    let press = |jobs: &SetupJobs| {
        let plan = come_back();
        jobs.run_or_join(ID, |job| {
            let effects = OnThisComputer {
                job,
                programs: &programs,
            };
            run_plan(&plan, &effects, &job.stop, &|_| {})
        })
    };
    let nothing_new = |plan: &Plan| {
        assert_eq!(plan.steps[0].kind, StepKind::Cli);
        assert!(!plan.facts.program && !plan.facts.atlas_installed);
    };

    let jobs = SetupJobs::default();
    for _ in 0..2 {
        let failed = press(&jobs).unwrap_err();
        assert_eq!(failed.reason, Reason::DiskFull);
        assert_eq!(jobs.last_failure(ID), Some(failed));
        nothing_new(&come_back());
        assert!(!managed_cli_prefix(&app_data).exists());
    }

    // Atlas ended while npm wrote, so nothing was taken away, and the next start is a new one.
    std::fs::write(&works, b"").unwrap();
    let cut_off = AgentPackage::of(ID, &app_data).unwrap().begin().unwrap();
    crate::test_program::write_stand_in(&cut_off.program_path(), "echo 2.1.237");
    std::mem::forget(cut_off);
    let jobs = SetupJobs::default();
    let plan = come_back();
    assert_eq!(plan.steps[0].kind, StepKind::Cli);
    assert!(!plan.facts.program, "an unfinished install counted");

    assert_eq!(press(&jobs), Ok(()));
    assert_eq!(jobs.last_failure(ID), None);
    let plan = come_back();
    assert!(plan.steps.is_empty() && plan.facts.program && plan.facts.atlas_installed);
}
