use atlas_contract::Budget;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use crate::stop::GrayAreaStop as Stop;

const MAX_RPC_LINE: u64 = 8 * 1024 * 1024;
/// The program is ended after this, whatever it was asked.
pub(crate) const LONGEST: Duration = Duration::from_mins(1);

pub(crate) struct EvidenceReader {
    child: Child,
    input: ChildStdin,
    replies: Receiver<Value>,
    reader: Option<JoinHandle<()>>,
    deadline: Instant,
    next_id: u64,
    input_namespace: InputNamespace,
}
impl EvidenceReader {
    pub(crate) fn start(
        vault: &Path,
        snapshot: &crate::scope::SourceObservation,
        budget: &Budget,
    ) -> Result<Self, Stop> {
        let longest = budget.at_most(LONGEST)?;
        let binary = machine_calls::bundled_server::resolve_bundled_binary()
            .map_err(|_| Stop::ReaderUnavailable)?;
        let input_namespace = InputNamespace::new()?;
        let snapshot_file = snapshot_descriptor(&input_namespace.path, snapshot)?;
        #[cfg(not(unix))]
        let _ = &snapshot_file;
        let mut command = Command::new(&binary);
        machine_calls::no_console::hide_console(&mut command);
        command.current_dir(binary.parent().ok_or(Stop::ReaderUnavailable)?);
        command
            .env_clear()
            .env("PATH", "/usr/bin:/bin:/usr/sbin:/sbin")
            .env("OATLAS_READ_ONLY", "1")
            .env("OATLAS_CONFINED_SOURCE_READS", "1")
            .env("OATLAS_SOURCE_SNAPSHOT_FD", "198")
            .env("OATLAS_VAULT", vault)
            .env("OATLAS_REPO_ROOT", &input_namespace.path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        #[cfg(unix)]
        crate::system_calls::pass_descriptor_as(&mut command, snapshot_file, 198);
        let mut child = command.spawn().map_err(|_| Stop::ReaderUnavailable)?;
        let input = child.stdin.take().ok_or(Stop::ReaderUnavailable)?;
        let output = child.stdout.take().ok_or(Stop::ReaderUnavailable)?;
        let (send, replies) = mpsc::channel();
        let reader = thread::spawn(move || {
            let mut stream = BufReader::new(output);
            loop {
                let mut line = Vec::new();
                let result = stream
                    .by_ref()
                    .take(MAX_RPC_LINE + 1)
                    .read_until(b'\n', &mut line);
                if result.is_err() || line.is_empty() || line.len() as u64 > MAX_RPC_LINE {
                    break;
                }
                if let Ok(value) = serde_json::from_slice(&line)
                    && send.send(value).is_err()
                {
                    break;
                }
            }
        });
        let mut client = Self {
            child,
            input,
            replies,
            reader: Some(reader),
            deadline: Instant::now() + longest,
            next_id: 1,
            input_namespace,
        };
        client.request("initialize", &json!({"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"atlas-gray-area","version":"1"}}))?;
        writeln!(
            client.input,
            "{}",
            json!({"jsonrpc":"2.0","method":"notifications/initialized"})
        )
        .map_err(|_| Stop::ReaderUnavailable)?;
        Ok(client)
    }
    fn request(&mut self, method: &str, params: &Value) -> Result<Value, Stop> {
        let id = self.next_id;
        self.next_id += 1;
        writeln!(
            self.input,
            "{}",
            json!({"jsonrpc":"2.0","id":id,"method":method,"params":params})
        )
        .map_err(|_| Stop::ReaderUnavailable)?;
        self.input.flush().map_err(|_| Stop::ReaderUnavailable)?;
        loop {
            let left = self.deadline.saturating_duration_since(Instant::now());
            let row = self
                .replies
                .recv_timeout(left)
                .map_err(|_| Stop::ReaderTimeout)?;
            if row.get("id").and_then(Value::as_u64) != Some(id) {
                continue;
            }
            if row.get("error").is_some() {
                return Err(Stop::ReaderRefused);
            }
            return row.get("result").cloned().ok_or(Stop::ReaderUnavailable);
        }
    }
    pub(crate) fn call(&mut self, name: &str, arguments: &Value) -> Result<Value, Stop> {
        if !matches!(
            name,
            "compile_ontology" | "get_concepts" | "infer_imports" | "query_ontology"
        ) {
            return Err(Stop::ReaderRefused);
        }
        let result = self.request("tools/call", &json!({"name":name,"arguments":arguments}))?;
        if result.get("isError").and_then(Value::as_bool) == Some(true) {
            return Err(Stop::ReaderRefused);
        }
        if let Some(value) = result.get("structuredContent") {
            return Ok(value.clone());
        }
        result
            .pointer("/content/0/text")
            .and_then(Value::as_str)
            .and_then(|text| serde_json::from_str(text).ok())
            .ok_or(Stop::ReaderUnavailable)
    }
}
impl Drop for EvidenceReader {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = &self.input_namespace;
        if let Some(reader) = self.reader.take() {
            let _ = reader.join();
        }
    }
}

fn snapshot_descriptor(
    source: &Path,
    snapshot: &crate::scope::SourceObservation,
) -> Result<std::fs::File, Stop> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let path = source.join(".captured-input");
        let file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)
            .map_err(|_| Stop::ReaderUnavailable)?;
        let result = (|| {
            serde_json::to_writer(&file,&json!({"contract":"confinedSourceSnapshot:v1","rootPath":source.to_string_lossy(),"truncated":snapshot.limited,"entries":snapshot.entries,"excluded":snapshot.excluded})).map_err(|_|Stop::ReaderUnavailable)?;
            {
                use std::os::unix::fs::MetadataExt;
                let read = std::fs::OpenOptions::new()
                    .read(true)
                    .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
                    .open(&path)
                    .map_err(|_| Stop::ReaderUnavailable)?;
                let original = file.metadata().map_err(|_| Stop::ReaderUnavailable)?;
                let opened = read.metadata().map_err(|_| Stop::ReaderUnavailable)?;
                if original.dev() != opened.dev() || original.ino() != opened.ino() {
                    return Err(Stop::ReaderUnavailable);
                }
                Ok(read)
            }
        })();
        let _ = std::fs::remove_file(path);
        drop(file);
        result
    }
    #[cfg(not(unix))]
    {
        let _ = (source, snapshot);
        Err(Stop::UnsupportedPlatform)
    }
}

/// An empty folder only this process's user can open, removed with the value.
pub(super) struct InputNamespace {
    pub(super) path: std::path::PathBuf,
}
impl InputNamespace {
    pub(super) fn new() -> Result<Self, Stop> {
        #[cfg(unix)]
        {
            static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

            use std::os::unix::fs::DirBuilderExt;
            let nonce = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|_| Stop::ReaderUnavailable)?
                .as_nanos();
            let serial = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "atlas-source-namespace-{}-{nonce}-{serial}",
                std::process::id()
            ));
            std::fs::DirBuilder::new()
                .mode(0o700)
                .create(&path)
                .map_err(|_| Stop::ReaderUnavailable)?;
            Ok(Self {
                path: confined_files::real_path(&path).map_err(|_| Stop::ReaderUnavailable)?,
            })
        }
        #[cfg(not(unix))]
        {
            Err(Stop::UnsupportedPlatform)
        }
    }
}
impl Drop for InputNamespace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir(&self.path);
    }
}
