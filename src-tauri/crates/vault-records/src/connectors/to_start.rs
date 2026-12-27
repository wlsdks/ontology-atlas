//! The server that a session names, as the file has it when the session starts.

use super::{Connector, ConnectorTransport, ConnectorVariable, ConnectorsFile, trimmed};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotToStart {
    /// The file has no such server, has it off, or has another line for it than the person allowed.
    Changed,
    /// Two servers have the name.
    NameTaken,
}

impl ConnectorsFile {
    /// `line`: what the person's approval keeps of what runs.
    pub fn to_start(self, name: &str, line: &str) -> Result<Connector, NotToStart> {
        let Self::Ready { rows, .. } = self else {
            return Err(NotToStart::Changed);
        };
        let has_the_id = |id| rows.iter().filter(|row| row.server.id == id).count();
        let mut named = rows
            .iter()
            .filter(|row| trimmed(&row.server.name) == name)
            .collect::<Vec<_>>()
            .into_iter();
        let row = named.next().ok_or(NotToStart::Changed)?;
        if named.next().is_some() {
            return Err(NotToStart::NameTaken);
        }
        let is_as_allowed = row.line == line && has_the_id(row.server.id.clone()) == 1;
        if is_as_allowed && row.server.may_start() {
            Ok(row.server.clone())
        } else {
            Err(NotToStart::Changed)
        }
    }
}

impl Connector {
    fn may_start(&self) -> bool {
        let is_reached = match self.transport {
            ConnectorTransport::Stdio => self.command.is_some(),
            ConnectorTransport::Http => self.url.is_some(),
        };
        let mut values = self.env.iter().chain(&self.headers);
        self.enabled && is_reached && values.all(|one| self.may_give(one))
    }

    /// A place in the keychain that is another server's would hand its token to this one.
    fn may_give(&self, one: &ConnectorVariable) -> bool {
        let own = format!("connector:{}:{}", self.id.0, one.name);
        !one.has_plain_secret && one.secret_ref.as_ref().is_none_or(|place| *place == own)
    }

    pub fn command_to_run(&self) -> &str {
        self.command.as_deref().map_or("", trimmed)
    }

    pub fn address(&self) -> &str {
        self.url.as_deref().map_or("", trimmed)
    }
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

    fn server(change: impl Fn(&mut Value)) -> Value {
        let mut server = json!({
            "id": "c1", "name": " notes ", "transport": "stdio", "command": " /bin/notes ",
            "args": ["-y"], "env": [{ "name": "KEY", "secretRef": "connector:c1:KEY" }],
            "headers": [], "enabled": true,
        });
        change(&mut server);
        server
    }

    fn file(servers: &[Value]) -> ConnectorsFile {
        let text = json!({ "version": 1, "connectors": servers }).to_string();
        ConnectorsFile::of(Some(text.as_bytes()))
    }

    fn line_of(file: &ConnectorsFile, at: usize) -> String {
        match file {
            ConnectorsFile::Ready { rows, .. } => rows[at].line.clone(),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn a_server_is_given_as_the_file_has_it_while_its_line_is_the_one_allowed() {
        let held = file(&[server(|_| ())]);
        let line = line_of(&held, 0);
        let found = held.clone().to_start("notes", &line).unwrap();
        assert_eq!(found.command_to_run(), "/bin/notes");
        for (name, line) in [("other", line.as_str()), ("notes", "another line")] {
            let found = held.clone().to_start(name, line);
            assert_eq!(found, Err(NotToStart::Changed), "{name}");
        }
        let changed = file(&[server(|one| one["command"] = json!("/bin/planted"))]);
        assert_eq!(changed.to_start("notes", &line), Err(NotToStart::Changed));
        for none in [ConnectorsFile::Absent, ConnectorsFile::Damaged] {
            assert_eq!(none.to_start("notes", &line), Err(NotToStart::Changed));
        }
    }

    #[test]
    fn a_server_that_is_off_or_takes_what_is_not_its_own_is_not_started() {
        let changes: [&dyn Fn(&mut Value); 4] = [
            &|one| one["enabled"] = json!(false),
            &|one| one["env"][0]["secretRef"] = json!("connector:c2:KEY"),
            &|one| one["env"] = json!([{ "name": "API_TOKEN", "value": "ghp_0123456789abcdefABCDEF0123456789abcd" }]),
            &|one| one["transport"] = json!("http"),
        ];
        for change in changes {
            let held = file(&[server(change)]);
            let line = line_of(&held, 0);
            let found = held.clone().to_start("notes", &line);
            assert_eq!(found, Err(NotToStart::Changed), "{held:?}");
        }
    }

    #[test]
    fn neither_of_two_servers_that_cannot_be_told_apart_is_started() {
        for (field, is, why) in [
            ("id", "c2", NotToStart::NameTaken),
            ("name", "other", NotToStart::Changed),
        ] {
            let other = server(|one| {
                one[field] = json!(is);
                one["env"] = json!([]);
            });
            let held = file(&[server(|_| ()), other]);
            let line = line_of(&held, 0);
            assert_eq!(held.to_start("notes", &line), Err(why), "{field}");
        }
    }
}
