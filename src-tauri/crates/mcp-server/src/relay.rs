//! Joins an agent's standard streams to a socket of the running app, and knows nothing of what passes. The
//! app answers there itself: it alone knows which request of the person is open.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};

use serde_json::{Value, json};

/// The first word of the error, for whoever reads the agent's list of servers.
const NOT_RUNNING: &str = "atlas-not-running";
const NOT_RUNNING_MEANS: &str = "Ontology Atlas does not answer for this conversation. \
     Open Atlas and go on with the conversation there.";
const SERVER_ERROR: i64 = -32000;
/// An agent that starts its servers anew may start the next before the app has seen the last one go.
const LONGEST_WAIT: Duration = Duration::from_secs(5);
const BETWEEN_TRIES: Duration = Duration::from_millis(50);

/// Ends when the app or the agent hangs up, and answers with the program's exit code.
pub fn run(socket: &Path) -> i32 {
    let Ok(joined) = reach(socket, LONGEST_WAIT) else {
        // The agent may be gone as well, and then nobody reads this.
        let _ = say_not_running(io::stdin(), &mut io::stdout());
        return 1;
    };
    i32::from(join(joined, io::stdin(), &mut io::stdout()).is_err())
}

#[cfg(target_os = "macos")]
type Joined = std::os::unix::net::UnixStream;
#[cfg(not(target_os = "macos"))]
type Joined = std::net::TcpStream;

/// The app started the agent that started this. Whatever the agent runs besides stands beside this program
/// and not above it, so one that took the path of the socket is not listened to.
#[cfg(target_os = "macos")]
fn connect(socket: &Path) -> io::Result<Joined> {
    let joined = Joined::connect(socket)?;
    let serves = machine_calls::macos::peers::Peer::of(&joined);
    if serves.is_some_and(|serves| serves.started_this_one()) {
        Ok(joined)
    } else {
        Err(io::ErrorKind::PermissionDenied.into())
    }
}

#[cfg(not(target_os = "macos"))]
fn connect(_socket: &Path) -> io::Result<Joined> {
    Err(io::ErrorKind::Unsupported.into())
}

fn reach(socket: &Path, patience: Duration) -> io::Result<Joined> {
    let until = Instant::now() + patience;
    loop {
        match connect(socket) {
            Err(error) if error.kind() != io::ErrorKind::Unsupported && Instant::now() < until => {
                thread::sleep(BETWEEN_TRIES);
            }
            reached_or_not => return reached_or_not,
        }
    }
}

fn join(
    mut app: Joined,
    mut agent: impl Read + Send + 'static,
    answers: &mut impl Write,
) -> io::Result<()> {
    let mut to_app = app.try_clone()?;
    // Not waited for: once the app hangs up, the read of what the agent says next never ends.
    thread::Builder::new()
        .name("relay-to-app".to_owned())
        .spawn(move || {
            let _ = io::copy(&mut agent, &mut to_app);
            let _ = to_app.shutdown(std::net::Shutdown::Write);
        })?;
    pass_on(&mut app, answers)
}

/// `io::copy` may keep back an answer in the output's own buffer until a line ends, so each part is let go.
fn pass_on(from: &mut impl Read, to: &mut impl Write) -> io::Result<()> {
    let mut part = [0_u8; 16 * 1024];
    loop {
        let length = match from.read(&mut part) {
            Ok(0) => return Ok(()),
            Ok(length) => length,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        to.write_all(part.get(..length).unwrap_or_default())?;
        to.flush()?;
    }
}

/// Answers the first request, which is `initialize`.
fn say_not_running(agent: impl Read, answers: &mut impl Write) -> io::Result<()> {
    for line in BufReader::new(agent).lines() {
        let asked: Value = serde_json::from_str(&line?).unwrap_or_default();
        let Some(id) = asked.get("id") else {
            continue;
        };
        let message = format!("{NOT_RUNNING}: {NOT_RUNNING_MEANS}");
        let error = json!({ "code": SERVER_ERROR, "message": message });
        writeln!(
            answers,
            "{}",
            json!({ "jsonrpc": "2.0", "id": id, "error": error })
        )?;
        return answers.flush();
    }
    Ok(())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;

    #[test]
    fn what_either_side_says_reaches_the_other_unchanged() {
        let folder = tempfile::tempdir().unwrap();
        let socket = folder.path().join("s");
        let waits = {
            let socket = socket.clone();
            thread::spawn(move || reach(&socket, Duration::from_secs(20)).unwrap())
        };
        let listener = UnixListener::bind(&socket).unwrap();
        let (mut app, _) = listener.accept().unwrap();
        app.write_all(b"not a line of any protocol").unwrap();
        let joined = waits.join().unwrap();
        let app = thread::spawn(move || {
            let mut heard = String::new();
            app.read_to_string(&mut heard).unwrap();
            heard
        });
        let mut answers = Vec::new();
        join(joined, &b"{\"id\":1}\n"[..], &mut answers).unwrap();
        assert_eq!(answers, b"not a line of any protocol");
        assert_eq!(app.join().unwrap(), "{\"id\":1}\n");
    }

    #[test]
    fn a_program_that_did_not_start_this_one_is_not_taken_for_the_app() {
        let folder = tempfile::tempdir().unwrap();
        let socket = folder.path().join("s");
        // Like a script of the agent, it stands nowhere above this process.
        let mut other = std::process::Command::new("/usr/bin/nc")
            .arg("-lkU")
            .arg(&socket)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        while Joined::connect(&socket).is_err() {
            thread::yield_now();
        }
        let reached = reach(&socket, Duration::ZERO);
        let _ = other.kill();
        let _ = other.wait();
        assert!(reached.is_err());
    }

    #[test]
    fn an_agent_hears_that_atlas_does_not_run() {
        let folder = tempfile::tempdir().unwrap();
        assert!(reach(&folder.path().join("s"), Duration::ZERO).is_err());
        let said = b"{\"method\":\"notifications/x\"}\n{\"id\":7,\"method\":\"initialize\"}\n";
        let mut answers = Vec::new();
        say_not_running(&said[..], &mut answers).unwrap();
        let answer: Value = serde_json::from_slice(&answers).unwrap();
        assert_eq!(answer["id"], 7);
        let message = answer["error"]["message"].as_str().unwrap();
        assert!(message.starts_with("atlas-not-running: "));
    }
}
