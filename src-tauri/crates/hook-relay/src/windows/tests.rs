use std::fs;
use std::io::{Read as _, Write as _};
use std::process::Command;
use std::sync::Arc;

use super::*;

fn a_folder() -> (tempfile::TempDir, std::path::PathBuf) {
    let above = tempfile::tempdir().unwrap();
    let place = above.path().file_name().unwrap().to_string_lossy();
    let folder = above.path().join(format!("atlas-run-{place}"));
    make_own_folder(&folder).unwrap();
    (above, folder)
}

fn powershell(script: &str) -> String {
    let done = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
        .unwrap();
    let said = String::from_utf8_lossy(&done.stdout).trim().to_owned();
    assert!(
        done.status.success(),
        "{said} {}",
        String::from_utf8_lossy(&done.stderr)
    );
    said
}

fn next(listener: &Listener) -> Connection {
    let until = Instant::now() + Duration::from_secs(10);
    loop {
        match listener.accept() {
            Ok(connection) => return connection,
            Err(_) => assert!(Instant::now() < until, "nobody came"),
        }
        thread::sleep(BETWEEN_TRIES);
    }
}

#[test]
fn an_answer_is_read_after_atlas_closed_its_end() {
    let (_above, folder) = a_folder();
    let listener = Listener::bind(&folder, Arc::new(|| {})).unwrap();
    let mut hook = connect(&folder).unwrap();
    let atlas = next(&listener);
    let until = Instant::now() + Duration::from_secs(5);
    assert_eq!(atlas.write_by(until, b"an answer\n"), Some(()));
    atlas.shutdown(std::net::Shutdown::Both).unwrap();
    let mut answer = [0; 10];
    hook.read_exact(&mut answer).unwrap();
    assert_eq!(&answer, b"an answer\n");
    assert!(!hook.read(&mut answer).is_ok_and(|read| read > 0));
}

#[test]
fn what_a_hook_wrote_is_read_after_it_ended() {
    let (_above, folder) = a_folder();
    let listener = Listener::bind(&folder, Arc::new(|| {})).unwrap();
    for _ in 0..40 {
        let mut hook = connect(&folder).unwrap();
        hook.write_all(b"a report").unwrap();
    }
    for _ in 0..40 {
        let atlas = next(&listener);
        let mut report: Vec<u8> = Vec::new();
        let until = Instant::now() + Duration::from_secs(10);
        loop {
            let mut room = [0; 64];
            match (&atlas).read(&mut room) {
                Ok(0) => break,
                Ok(read) => report.extend(room.iter().take(read)),
                Err(_) => assert!(Instant::now() < until),
            }
        }
        assert_eq!(report, b"a report");
    }
}

#[test]
fn a_hook_that_reads_nothing_holds_atlas_back_no_longer_than_it_waits() {
    let (_above, folder) = a_folder();
    let listener = Listener::bind(&folder, Arc::new(|| {})).unwrap();
    let _hook = connect(&folder).unwrap();
    let atlas = next(&listener);
    let began = Instant::now();
    let until = began + Duration::from_millis(300);
    assert_eq!(atlas.write_by(until, &vec![0; 4 * 1024 * 1024]), None);
    assert!(began.elapsed() < Duration::from_secs(5));
}

#[test]
fn a_name_that_is_taken_is_not_shared_and_goes_with_its_listener() {
    let (_above, folder) = a_folder();
    let listener = Listener::bind(&folder, Arc::new(|| {})).unwrap();
    assert!(Listener::bind(&folder, Arc::new(|| {})).is_err());
    drop(listener);
    let until = Instant::now() + Duration::from_secs(5);
    while connect(&folder).is_ok() {
        assert!(Instant::now() < until, "the pipe is still there");
        thread::sleep(BETWEEN_TRIES);
    }
}

/// Nobody but this account stands in either descriptor.
#[test]
fn the_folder_and_the_pipe_name_this_account_alone() {
    let (_above, folder) = a_folder();
    let account = powershell("[Security.Principal.WindowsIdentity]::GetCurrent().User.Value");
    // A descriptor names the computer's first administrator, which a runner is, by two letters.
    let account = match account.strip_suffix("-500") {
        Some(_) => "LA".to_owned(),
        None => account,
    };
    let listed = powershell(&format!(
        "(Get-Acl -LiteralPath '{}').Sddl",
        folder.display()
    ));
    assert!(listed.starts_with(&format!("O:{account}")), "{listed}");
    let entries = listed.split('(').skip(1).collect::<Vec<_>>();
    assert_eq!(entries.len(), 1, "{listed}");
    assert!(entries[0].contains(&account), "{listed}");
    let listener = Listener::bind(&folder, Arc::new(|| {})).unwrap();
    let pipe = folder.file_name().unwrap().to_string_lossy();
    let of_the_pipe = powershell(&format!(
        "$pipe = New-Object IO.Pipes.NamedPipeClientStream('.', '{pipe}', 'InOut'); \
         $pipe.Connect(5000); $pipe.GetAccessControl().Sddl; $pipe.Dispose()"
    ));
    drop(listener);
    assert_eq!(of_the_pipe.matches("(A;").count(), 1, "{of_the_pipe}");
    assert!(of_the_pipe.contains(&account), "{of_the_pipe}");
}

/// Makes an account and takes it away again, so it runs on a runner of CI alone.
#[test]
fn another_account_of_the_computer_opens_neither() {
    if std::env::var_os("CI").is_none() {
        return;
    }
    let (_above, folder) = a_folder();
    fs::write(folder.join("servers.json"), "a token").unwrap();
    let _listener = Listener::bind(&folder, Arc::new(|| {})).unwrap();
    let pipe = folder.file_name().unwrap().to_string_lossy();
    let (_elsewhere, of_the_other) = a_folder();
    let theirs = of_the_other.file_name().unwrap().to_string_lossy();
    // The control is a pipe that everybody may open: without it a refusal could be that of the login.
    let script = format!(
        r#"$ErrorActionPreference = 'Stop'
$name = 'atlas' + (Get-Random -Maximum 99999999)
$secret = ConvertTo-SecureString ('Aa1!' + [Guid]::NewGuid()) -AsPlainText -Force
New-LocalUser -Name $name -Password $secret | Out-Null
Add-LocalGroupMember -SID S-1-5-32-545 -Member $name
$words = "$env:PUBLIC\$name.ps1"
try {{
  $asks = @'
$told = @()
$all = New-Object IO.Pipes.PipeSecurity
$everyone = New-Object Security.Principal.SecurityIdentifier 'S-1-1-0'
$all.AddAccessRule((New-Object IO.Pipes.PipeAccessRule $everyone, 'FullControl', 'Allow'))
$own = New-Object IO.Pipes.NamedPipeServerStream('{theirs}', 'InOut', 1, 'Byte', 'Asynchronous', 0, 0, $all)
$came = $own.BeginWaitForConnection($null, $null)
foreach ($pipe in 'atlas-open-to-all', '{pipe}') {{
  $one = New-Object IO.Pipes.NamedPipeClientStream('.', $pipe, 'InOut')
  try {{ $one.Connect(5000); $told += 'opened' }}
  catch [UnauthorizedAccessException] {{ $told += 'refused' }}
  catch {{ $told += $_.Exception.GetType().Name }}
}}
try {{ [IO.File]::ReadAllText('{file}') | Out-Null; $told += 'read' }}
catch [UnauthorizedAccessException] {{ $told += 'refused' }}
catch {{ $told += $_.Exception.GetType().Name }}
if (-not $came.AsyncWaitHandle.WaitOne(30000)) {{ exit 3 }}
exit [int](($told -join ' ') -ne 'opened refused refused') * 10 + [int]($told[0] -ne 'opened')
'@
  $all = New-Object IO.Pipes.PipeSecurity
  $everyone = New-Object Security.Principal.SecurityIdentifier 'S-1-1-0'
  $all.AddAccessRule((New-Object IO.Pipes.PipeAccessRule $everyone, 'FullControl', 'Allow'))
  $open = New-Object IO.Pipes.NamedPipeServerStream('atlas-open-to-all', 'InOut', 1, 'Byte', 'Asynchronous', 0, 0, $all)
  Set-Content -LiteralPath $words -Value $asks
  $login = New-Object Management.Automation.PSCredential $name, $secret
  $ran = Start-Process powershell.exe -Credential $login -WorkingDirectory C:\ -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $words
  $ran.Handle | Out-Null
  if (-not $ran.WaitForExit(60000)) {{ $ran.Kill(); 'hung' }} else {{ 'left ' + $ran.ExitCode }}
  $open.Dispose()
}} finally {{
  Remove-LocalUser -Name $name
  Remove-Item -LiteralPath $words -ErrorAction SilentlyContinue
}}"#,
        file = folder.join("servers.json").display(),
    );
    let left = thread::spawn(move || powershell(&script));
    let until = Instant::now() + Duration::from_secs(60);
    let refused = loop {
        match connect(&of_the_other) {
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                assert!(Instant::now() < until, "the other made no pipe");
                thread::sleep(BETWEEN_TRIES);
            }
            opened => break opened.unwrap_err(),
        }
    };
    // With no number of the system: it was opened, and then its owner was no friend.
    let refusal = (refused.kind(), refused.raw_os_error());
    assert_eq!(refusal, (io::ErrorKind::PermissionDenied, None));
    assert_eq!(left.join().unwrap(), "left 0");
}
