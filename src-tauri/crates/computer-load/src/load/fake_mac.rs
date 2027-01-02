//! A machine described by hand. It becomes one reading of load or a scripted computer, whose reads it
//! counts.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::time::{Duration, Instant};

use super::{Asked, LoadRead, joined};
use agents_at_work::script_name::script_name;
use atlas_contract::Why;
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{ProcessRecord, Unlisted};
use machine_calls::resources::{ComputerUse, CpuTicks, Memory, Pressure, Unmeasured, Usage};
use machine_calls::scripted::{Reads, Scripted, ScriptedProcesses, ScriptedUse};
use machine_facts::{AgentTool, Birth, Listing, Load, ProcessFacts, ProcessTable};

pub(crate) const MIB: u64 = 1024 * 1024;
pub(crate) const EPOCH_SECONDS: i64 = 1_700_000_000;
pub(crate) const PERSON_UID: u32 = 501;
pub(crate) const ATLAS_PID: u32 = ScriptedProcesses::ATLAS;
pub(crate) const HOME: &str = "/Users/me";

#[derive(Default)]
pub(crate) struct FakeMac {
    pub(crate) processes: Vec<ProcessFacts>,
    pub(crate) births: HashMap<u32, Birth>,
    pub(crate) usage: HashMap<u32, Usage>,
    pub(crate) folders: HashMap<u32, PathBuf>,
    pub(crate) ports: HashMap<u32, Vec<u16>>,
    pub(crate) executables: HashMap<u32, PathBuf>,
    /// What the app packed in each folder calls itself.
    pub(crate) apps: HashMap<PathBuf, String>,
    /// The first word each Node.js or Python program was started with.
    pub(crate) scripts: HashMap<u32, String>,
    /// Those that lead a session of their own, as each command of an agent does.
    pub(crate) session_leaders: HashSet<u32>,
    pub(crate) gpu: Option<u8>,
    pub(crate) refuse_listing: bool,
    pub(crate) refuse_memory: bool,
    pub(crate) refuse_ports: bool,
    pub(crate) cpu_ticks: Option<CpuTicks>,
    pub(crate) load_average: Option<f64>,
    /// The process of each read of a program's arguments, in order.
    pub(crate) script_reads: Vec<u32>,
}

/// A reading and when it was made.
pub(crate) struct Sample {
    pub(crate) load: Load,
    at: Instant,
}

/// Process `pid`, started at `moment` in the kernel's own unit.
pub(crate) const fn started_at(pid: u32, moment: u64) -> ProcessKey {
    ProcessKey::fixture_started(pid, moment)
}

/// One reading of `mac`, with rates since `previous`, joined with what the page `asked`.
pub(crate) fn sample(
    mac: &mut FakeMac,
    asked: Asked<'_>,
    previous: Option<&Sample>,
    now: Instant,
) -> Result<(LoadRead, Sample), Why> {
    let table = mac.table()?;
    let earlier = previous.map(|earlier| (&earlier.load, now.duration_since(earlier.at)));
    let (load, reads) = mac.load(table, earlier)?;
    mac.script_reads.extend(reads.arguments);
    let read = joined(&load, asked);
    Ok((read, Sample { load, at: now }))
}

impl FakeMac {
    pub(crate) fn table(&self) -> Result<ProcessTable, Why> {
        if self.refuse_listing {
            return Err(Why::Refused);
        }
        let processes = self.processes.iter().map(|fact| ProcessFacts {
            folder: self.folders.get(&fact.pid).cloned(),
            ..fact.clone()
        });
        Ok(ProcessTable {
            listing: Listing {
                processes: processes.collect(),
                births: self.births.clone(),
            },
            logins: HashMap::new(),
            session_leaders: self.session_leaders.clone(),
        })
    }

    pub(crate) fn load(
        &self,
        table: ProcessTable,
        earlier: Option<(&Load, Duration)>,
    ) -> Result<(Load, Reads), Why> {
        let computer = self.computer();
        let load = Load::read_once(table, &computer, script_name, earlier)?;
        Ok((load, computer.reads()))
    }

    pub(crate) fn computer(&self) -> ScriptedProcesses {
        let computer = ScriptedProcesses::running(PERSON_UID, vec![]);
        self.tell(&computer);
        computer
    }

    /// Makes `computer` as this one is now. Its agents are the programs their tool says, wherever
    /// a system looks for that.
    pub(crate) fn tell(&self, computer: &ScriptedProcesses) {
        let rows = self.processes.iter().map(|fact| {
            let (name, executable) = match fact.tool {
                Some(AgentTool::Codex) => ("codex", Some("/opt/codex".into())),
                Some(AgentTool::ClaudeCode) => ("claude", Some("/opt/claude".into())),
                None => (fact.name.as_str(), self.executables.get(&fact.pid).cloned()),
            };
            let birth = self.births.get(&fact.pid).expect("a birth");
            Scripted {
                record: ProcessRecord {
                    key: birth.key,
                    parent: fact.parent,
                    uid: birth.uid,
                    name: name.into(),
                },
                executable,
                working_folder: self.folders.get(&fact.pid).cloned(),
            }
        });
        for (app, identifier) in &self.apps {
            computer.has_app(app, identifier);
        }
        let rows = rows.collect();
        computer.becomes(if self.refuse_listing {
            Err(Unlisted::Refused)
        } else {
            Ok(rows)
        });
        for fact in &self.processes {
            let ports = self.ports.get(&fact.pid).cloned().unwrap_or_default();
            let script = self.scripts.get(&fact.pid);
            let words = script.map(|script| vec![fact.name.clone(), script.clone()]);
            let what = ScriptedUse {
                usage: self.usage.get(&fact.pid).copied(),
                ports: (!self.refuse_ports).then_some(ports),
                arguments: words.unwrap_or_default(),
            };
            computer.uses(fact.pid, what);
        }
        let as_a_whole = self.cpu_ticks.filter(|_| !self.refuse_memory);
        computer.uses_as_a_whole(
            as_a_whole
                .ok_or(Unmeasured::Refused)
                .map(|cpu| ComputerUse {
                    memory: Memory {
                        used_bytes: 30 * 1024 * MIB,
                        total_bytes: 64 * 1024 * MIB,
                        pressure: Some(Pressure::Warning),
                    },
                    cpu,
                    gpu_percent: self.gpu,
                    load_average: self.load_average,
                }),
        );
    }

    pub(crate) fn with_cpu() -> Self {
        Self {
            cpu_ticks: Some(CpuTicks {
                busy: [100, 50, 0],
                idle: 850,
                core_count: 18,
            }),
            gpu: Some(31),
            load_average: Some(34.314),
            ..Self::default()
        }
    }

    pub(crate) fn leads_session(&mut self, pid: u32) {
        self.session_leaders.insert(pid);
    }

    /// A process of this user: its parent, kernel name, agent tool, folder and memory. Its program
    /// file is `/usr/bin/<name>`.
    pub(crate) fn add(
        &mut self,
        pid: u32,
        parent: u32,
        name: &str,
        tool: Option<AgentTool>,
        folder: &str,
        memory_mib: u64,
    ) {
        self.processes.push(ProcessFacts {
            pid,
            parent,
            started_at: Some(EPOCH_SECONDS - 100),
            tool,
            folder: None,
            name: name.to_string(),
        });
        self.births.insert(
            pid,
            Birth {
                key: started_at(pid, u64::from(pid)),
                uid: PERSON_UID,
            },
        );
        self.folders.insert(pid, PathBuf::from(folder));
        self.executables
            .insert(pid, PathBuf::from(format!("/usr/bin/{name}")));
        self.usage.insert(
            pid,
            Usage {
                memory_bytes: memory_mib * MIB,
                cpu_ns: 1_000_000_000,
                children_cpu_ns: 0,
            },
        );
    }

    pub(crate) fn process(&mut self, pid: u32) -> &mut ProcessFacts {
        self.processes
            .iter_mut()
            .find(|fact| fact.pid == pid)
            .expect("a process that was added")
    }

    pub(crate) fn end(&mut self, pid: u32) {
        self.processes.retain(|fact| fact.pid != pid);
        self.births.remove(&pid);
        self.usage.remove(&pid);
        self.ports.remove(&pid);
    }
}
