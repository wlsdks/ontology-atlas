//! Writes rows from a process of its own, so a test can end that process in the middle of a batch
//! (`tests/rows.rs`). Frames on stdin: `put <body bytes>\n<body>`, the body as `PutRequest::decode`
//! reads it; each answer: `<ok|err> <bytes>\n<body>`.

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
use vault_index::rows::{self, PutRequest};

fn main() {
    if std::env::var_os(vault_index::INDEX_DIR_OVERRIDE_ENV).is_some()
        && !vault_index::index_dir_override_honoured()
    {
        eprintln!("this build ignores OATLAS_INDEX_DIR; build with --features index-dir-override");
        std::process::exit(2);
    }
    if let Err(error) = serve() {
        eprintln!("vault-rows-bridge: {error}");
        std::process::exit(1);
    }
}

fn serve() -> io::Result<()> {
    let mut input = BufReader::new(io::stdin().lock());
    let mut output = io::stdout().lock();
    let mut header = String::new();
    loop {
        header.clear();
        if input.read_line(&mut header)? == 0 {
            return Ok(());
        }
        let mut words = header.split_whitespace();
        let command = words.next().unwrap_or_default().to_string();
        let length: usize = words
            .next()
            .and_then(|length| length.parse().ok())
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "frame has no length"))?;
        let mut body = vec![0u8; length];
        input.read_exact(&mut body)?;
        let (status, answer) = match handle(&command, &body) {
            Ok(answer) => ("ok", answer),
            Err(error) => ("err", error.to_string().into_bytes()),
        };
        writeln!(output, "{status} {}", answer.len())?;
        output.write_all(&answer)?;
        output.flush()?;
    }
}

fn handle(command: &str, body: &[u8]) -> vault_index::Result<Vec<u8>> {
    match command {
        "put" => {
            let request = PutRequest::decode(body)?;
            let report = rows::put(
                Path::new(&request.root),
                &request.namespace,
                &request.rows,
                request.retain.as_deref(),
            )?;
            Ok(format!(
                "{{\"written\":{},\"skipped\":{},\"removed\":{}}}",
                report.written, report.skipped, report.removed
            )
            .into_bytes())
        }
        other => Err(vault_index::Error::Io(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("unknown command {other}"),
        ))),
    }
}
