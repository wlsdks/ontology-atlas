//! R-FLAG-2: every environment variable read outside tests, with what it is for. None changes what
//! the product does for a person who set nothing. A module stands here when the variable it reads
//! is known only as it runs, or when it reads all of them.

pub const LISTED: [(&str, &str); 65] = [
    // Where the system and other programs keep things.
    (
        "APPDATA",
        "where npm puts the programs it installs on Windows",
    ),
    (
        "CLAUDE_CONFIG_DIR",
        "where Claude Code keeps its settings and sessions",
    ),
    (
        "GIT_CONFIG_COUNT",
        "whether the environment brings Git settings of its own",
    ),
    ("HOME", "the person's home folder"),
    ("LOCALAPPDATA", "the cache and program folder on Windows"),
    ("PATH", "where programs are looked for"),
    (
        "ProgramData",
        "where an organization's agent settings are on Windows",
    ),
    ("USERPROFILE", "the person's home folder on Windows"),
    ("XDG_CACHE_HOME", "the cache folder on Linux"),
    // How the app was started or built.
    ("APPDIR", "the folder an AppImage is mounted at"),
    (
        "APPIMAGE",
        "the AppImage file to name in an agent's settings",
    ),
    (
        "ATLAS_APP_IDENTIFIER",
        "the identifier a walk's or a trial's app is signed with instead of the product's, kept in the binary",
    ),
    (
        "ATLAS_APP_VERSION",
        "the app's version, which every request names, kept in the binary",
    ),
    (
        "ATLAS_BUILD_TREE",
        "the Git tree a release was built from, kept in the binary",
    ),
    (
        "ATLAS_HAND_STAND_IN",
        "the program a walk's app starts in the place of Atlas Hand, kept in the binary",
    ),
    (
        "ATLAS_MAC_HAND",
        "whether a build offers the hand in other Mac apps, until its first delivery is whole",
    ),
    (
        "GITHUB_ACTIONS",
        "whether a workflow built the app, as every release, kept in the binary; such an app offers no hand unless it is signed for it",
    ),
    (
        "OPEN_FOLDER_ROWS_PRODUCER",
        "the code that made a kept row, kept in the binary",
    ),
    ("TARGET", "the system a build script builds for"),
    (
        "WEBKIT_DISABLE_DMABUF_RENDERER",
        "a person's own choice, which the app leaves as it is",
    ),
    // How the tool server and the reads it shares with the app are started.
    (
        "OATLAS_CONFINED_SOURCE_READS",
        "whether Git reads from the app's census of a repository",
    ),
    (
        "OATLAS_READ_ONLY",
        "whether the tool server offers no writes",
    ),
    (
        "OATLAS_REPO_ROOT",
        "the repository the tool server answers for",
    ),
    (
        "OATLAS_SOURCE_SNAPSHOT_FD",
        "the open census a started program reads from",
    ),
    ("OATLAS_TOOL_PROFILE", "which tools the tool server offers"),
    ("OATLAS_VAULT", "the folder the tool server opens"),
    (
        "OATLAS_WRITE_CONSENT",
        "whether the tool server asks before a write",
    ),
    (
        "OATLAS_WRITE_RECEIPTS",
        "where the tool server leaves the hashes of what it wrote, for the app's undo",
    ),
    // How an agent's hook finds the app.
    (
        "ATLAS_RUN_FOLDER",
        "the folder of the run a hook reports to",
    ),
    // Measurements and comparisons, in no build that ships.
    (
        "ATLAS_TEST_GIT_SETTINGS",
        "the Git settings of a test that starts itself again with a person's own",
    ),
    (
        "GIT_",
        "the start of each name of Git's own, all taken away before a test runs",
    ),
    ("ATLAS_DIFF_CLOCK_MS", "the clock of a differential run"),
    ("ATLAS_DIFF_UID_SEED", "the ids of a differential run"),
    (
        "OATLAS_INDEX_DIR",
        "the index folder of a benchmark or a test",
    ),
    // The verification harness.
    (
        "ONTOLOGY_ATLAS_DIAGNOSE_MAP_ENTRY",
        "records how the map opens",
    ),
    (
        "ONTOLOGY_ATLAS_DIAGNOSE_MAP_ENTRY_DEFAULT_PACING",
        "records it at the system's own pace",
    ),
    (
        "ONTOLOGY_ATLAS_VERIFY_AGENT_INSTALL",
        "walks an agent's installation",
    ),
    ("ONTOLOGY_ATLAS_VERIFY_AGENT_TURN", "walks one agent turn"),
    (
        "ONTOLOGY_ATLAS_VERIFY_AI_BASE_URL",
        "the stand-in model's address",
    ),
    ("ONTOLOGY_ATLAS_VERIFY_AI_SETTINGS", "walks the AI settings"),
    ("ONTOLOGY_ATLAS_VERIFY_APP_UPDATE", "walks the update check"),
    ("ONTOLOGY_ATLAS_VERIFY_AT_REST", "makes no window at all"),
    (
        "ONTOLOGY_ATLAS_VERIFY_OUT_OF_SIGHT",
        "opens no visible window",
    ),
    ("ONTOLOGY_ATLAS_VERIFY_ROUTE", "the page to open"),
    ("ONTOLOGY_ATLAS_VERIFY_VAULT", "the folder to open"),
    ("ONTOLOGY_ATLAS_VERIFY_WEBVIEW", "turns the harness on"),
    ("ONTOLOGY_ATLAS_VERIFY_WINDOW_SIZE", "the window's size"),
    // Modules that read by a name they are given, or all variables.
    (
        "confined_files::confined_root",
        "the current folder of a Windows drive, which Windows keeps in a variable",
    ),
    (
        "hardened_git::config_overrides",
        "the environment Git is started in, unless the caller gives one",
    ),
    (
        "hardened_git::environment",
        "the environment Git is started in, with another `PATH`",
    ),
    (
        "hardened_git::replaced_filters",
        "the environment Git is started in, unless the caller gives one",
    ),
    (
        "hardened_git::repository",
        "the environment Git is started in, unless the caller gives one",
    ),
    (
        "hardened_git::runner",
        "the environment Git is started in, unless the caller gives one",
    ),
    (
        "mcp_server::runtime",
        "the `OATLAS_…` variables above, through one lookup",
    ),
    (
        "work_tickets::trial",
        "the environment Git runs with, for a merge that is only tried in a folder of its own",
    ),
    (
        "mcp_server::tools::tickets::update",
        "the environment Git runs with, cleaned as every run of it is",
    ),
    (
        "agent_setup::program_environment",
        "the variables an agent program may inherit",
    ),
    (
        "git_review::identity::settings",
        "whose name a commit carries and where the person's Git settings are, as Git reads them",
    ),
    (
        "git_calls::runner",
        "the environment Git is started in, with untranslated answers",
    ),
    (
        "model_calls::embed::builtin::fetch",
        "whether a proxy is named, to say why a download failed",
    ),
    (
        "vault_agent::vault_agent_tools",
        "the folders of Windows the tool server is started with",
    ),
    (
        "project_source::source_folder_inference",
        "the home folders above, which are too wide to be a project",
    ),
    (
        "test_git_settings",
        "the names of Git's settings, to leave them out of tests",
    ),
    (
        "vault_index::location",
        "the cache and home folders above, through one lookup",
    ),
    (
        "terminal_host::terminals",
        "the six of a session that a terminal keeps, listed in its `environment.rs`",
    ),
];
