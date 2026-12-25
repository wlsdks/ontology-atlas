//! How a program's permission question is read into one [`AskedFor`].

use agent_protocol::{AskedCall, Json, PermissionRequest, ToolCall, ToolKind};
use serde_json::{Map, Value};

use crate::asking::{AskedFor, NamedIn, NobodyTold, OF_A_SERVER, Offer, ServerCall, Stated, Tool};
use crate::conversation::Adapter;

/// What only one program's questions hold.
#[derive(Debug, Clone, Copy)]
pub struct Requests {
    pub title: TitleIs,
    /// The arguments that hold a path, the one to judge first.
    pub path_arguments: &'static [&'static str],
    /// Whether a settings file defined the tool's server and not Atlas, which started the session: the
    /// open folder can carry such a file, and the server it names can take Atlas's name.
    pub is_from_settings: fn(&ToolCall) -> bool,
    /// The tool an option of the question would allow from now on.
    pub offered_tool: fn(&PermissionRequest) -> Option<String>,
    /// What an update tells of a call, for a question asked about it later.
    pub told_call: fn(&ToolCall) -> ToldCall,
    /// Whether the question is about a call told before it, and says nothing without it.
    pub is_of_a_told_call: fn(&PermissionRequest) -> bool,
    /// The tool server whose own question the program passes on.
    pub asking_server: fn(&ToolCall) -> Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TitleIs {
    /// The program may put a tool's name there when no field holds it.
    MaybeAName,
    ForAPerson,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToldCall {
    /// Nothing of a tool server; what was told before it stands.
    Nothing,
    OfAServer(ServerCall),
    /// Input that names no call: the arguments told before it are no longer the call's.
    Unsaid,
}

impl Requests {
    pub const UNKNOWN: Self = Self {
        title: TitleIs::ForAPerson,
        path_arguments: &[
            "file_path",
            "filePath",
            "rootPath",
            "root_path",
            "path",
            "targetPath",
        ],
        is_from_settings: |_| false,
        offered_tool: |_| None,
        told_call: |_| ToldCall::Nothing,
        is_of_a_told_call: |_| false,
        asking_server: |_| None,
    };
}

impl Adapter {
    /// What `request` asks for. `told` is the call it is about, where
    /// [`Requests::is_of_a_told_call`] holds; a told call answers for one question.
    pub fn read(
        &self,
        request: &PermissionRequest,
        told: Option<ServerCall>,
    ) -> Result<AskedFor, NobodyTold> {
        let is_of_a_told_call = (self.requests.is_of_a_told_call)(request);
        let told = told.filter(|_| is_of_a_told_call);
        if is_of_a_told_call && told.is_none() {
            return Err(NobodyTold);
        }
        if matches!(request.tool_call, AskedCall::Unreadable(_)) {
            return Ok(AskedFor::Unreadable);
        }
        let call = request.call();
        let input = told.as_ref().map(|told| &told.arguments);
        let input = input.or_else(|| call?.raw_input.as_ref());
        let Some(arguments) = arguments(input) else {
            return Ok(AskedFor::Unreadable);
        };
        let options = request.options.iter().flatten();
        Ok(AskedFor::Stated(Box::new(Stated {
            tool: match &told {
                Some(told) => Some(Tool::told(told)),
                None => call.and_then(|call| self.stated_tool(call, request)),
            },
            kind: call.and_then(|call| call.kind.clone()),
            path: self.path(&arguments),
            arguments,
            listed: call.map_or_default(listed_files),
            of_call: call
                .filter(|_| told.is_some())
                .and_then(|call| call.tool_call_id.clone()),
            asked_by: call.and_then(self.requests.asking_server),
            title: request.title(),
            options: options
                .map(|option| Offer {
                    id: option.option_id.clone(),
                    kind: option.kind.clone(),
                })
                .collect(),
        })))
    }

    /// A field for the tool's name first, then what an option would allow, and a title only where
    /// nothing else speaks.
    fn stated_tool(&self, call: &ToolCall, request: &PermissionRequest) -> Option<Tool> {
        let own = (self.tool_name)(call);
        let name = call.name.as_deref().and_then(word);
        let title = || {
            let title = call.title.clone();
            title.filter(|_| self.requests.title == TitleIs::MaybeAName)
        };
        let words = || title().filter(|title| !title.starts_with(OF_A_SERVER));
        let in_a_title = |title| Tool::named(title, NamedIn::ATitle);
        let agree = own.is_none() || name.is_none() || own == name;
        if let Some(stated) = own.or(name) {
            let is_from_settings =
                stated.starts_with(OF_A_SERVER) && (self.requests.is_from_settings)(call);
            return if agree && !is_from_settings {
                Some(Tool::named(stated, NamedIn::ItsField))
            } else {
                words().map(in_a_title)
            };
        }
        if let Some(offered) = (self.requests.offered_tool)(request) {
            return Some(Tool::named(offered, NamedIn::AnOption));
        }
        let is_command = call.kind == Some(ToolKind::Execute);
        let named = if is_command { words() } else { title() };
        named.map(in_a_title)
    }

    fn path(&self, arguments: &Map<String, Value>) -> Option<String> {
        let names = self.requests.path_arguments.iter();
        names
            .filter_map(|name| arguments.get(*name)?.as_str())
            .find(|path| word(path).is_some())
            .map(str::to_string)
    }
}

/// `None` for input in a shape nobody can read. A question that states no input has no arguments.
fn arguments(input: Option<&Json>) -> Option<Map<String, Value>> {
    let stated = input.filter(|input| input.text() != "null");
    stated.map_or_else(|| Some(Map::new()), |input| input.parse().ok())
}

fn listed_files(call: &ToolCall) -> Vec<String> {
    let mut files: Vec<String> = Vec::new();
    if call.kind != Some(ToolKind::Edit) {
        return files;
    }
    for location in call.locations.iter().flatten() {
        if word(&location.path).is_some() && !files.contains(&location.path) {
            files.push(location.path.clone());
        }
    }
    files
}

/// A text that says something, without the space around it.
pub(crate) fn word(text: &str) -> Option<String> {
    let word = text.trim_matches(|letter: char| letter.is_whitespace() || letter == '\u{feff}');
    (!word.is_empty()).then(|| word.to_string())
}
