use super::*;
use crate::acp::registry::registry_agent;

/// The shown and executed string must carry `--prefix` and a pinned version.
#[test]
fn install_command_is_pinned_and_confined_to_our_own_prefix() {
    let app_data = Path::new("/tmp/atlas-app-data");
    let cmd = managed_install_command("claude-acp", app_data).unwrap();

    // Built with the same API so Windows separators compare correctly.
    let expected_prefix = managed_cli_prefix(app_data);
    assert!(
        cmd.contains(&format!("--prefix {}", expected_prefix.display())),
        "{cmd}"
    );
    assert!(cmd.contains("managed-node"), "{cmd}");
    assert!(cmd.contains("@anthropic-ai/claude-code@"), "{cmd}");
    assert!(!cmd.contains("@latest"), "{cmd}");
    let package = installable_package("claude-acp").unwrap();
    assert!(
        package
            .rsplit('@')
            .next()
            .is_some_and(|v| v.chars().next().is_some_and(|c| c.is_ascii_digit())),
        "version is not pinned: {package}"
    );
}

#[test]
fn only_listed_runtimes_can_be_installed_for_the_user() {
    // Never propose installing a package nobody pinned.
    assert!(managed_install_command("gemini-acp", Path::new("/tmp/x")).is_none());
    assert!(installable_package("gemini-acp").is_none());
    for (id, _) in INSTALLABLE_CLI {
        assert!(
            registry_agent(id).is_some(),
            "{id} is missing from the registry"
        );
    }
}

#[test]
fn an_agent_that_launches_its_own_package_installs_the_same_pinned_version() {
    use crate::acp::registry::RegistryLaunch;
    for (id, package) in INSTALLABLE_CLI {
        let Some(agent) = registry_agent(id) else {
            continue;
        };
        if let RegistryLaunch::Npx {
            package: launched, ..
        } = &agent.launch
            && launched.rsplit_once('@').map(|(name, _)| name)
                == package.rsplit_once('@').map(|(name, _)| name)
        {
            assert_eq!(
                launched, package,
                "{id} installs one version and launches another"
            );
        }
    }
}

/// A pin bumped without reading its new manifest would leave the old lowest Node.js in place.
#[test]
fn every_pinned_package_states_the_node_it_needs_and_atlas_s_own_is_enough() {
    let crate::acp::registry::RegistryLaunch::Npx {
        package: connector, ..
    } = &registry_agent("claude-acp").unwrap().launch
    else {
        panic!("claude-acp launches through npx");
    };
    let pinned = [
        installable_package("claude-acp").unwrap(),
        connector.as_str(),
    ];
    let stated: Vec<&str> = NODE_ENGINES.iter().map(|(package, _)| *package).collect();
    assert_eq!(stated, pinned);
    for (package, engines) in NODE_ENGINES {
        // Another form of range would need more than its lowest version read.
        assert!(
            engines.starts_with(">=") && NodeVersion::find(engines).is_some(),
            "{package} states {engines}"
        );
    }
    let lowest = NodeVersion::lowest_needed().unwrap();
    let own = NodeVersion::find(crate::acp::install::node::MANAGED_NODE_VERSION).unwrap();
    assert!(own >= lowest, "Atlas would install a Node.js too old");
}

#[test]
fn a_node_version_is_compared_by_number() {
    let of = |text| NodeVersion::find(text).unwrap();
    assert!(of("v9.11.2\n") < of(">=22"));
    assert!(of("v22.0.0") >= of(">=22.0.0"));
    assert!(of("v21.99.99") < of(">=22"));
    assert!(of("v24.0.0-nightly2026") > of("22.9.1"));
    assert_eq!(NodeVersion::find("command not found"), None);
}

/// npm's layout below a prefix, on the system the test does not run on too.
#[test]
fn npm_puts_programs_in_bin_and_on_windows_in_the_prefix_itself() {
    let prefix = Path::new("managed-node");
    assert_eq!(System::Unix.bin_dir(prefix), prefix.join("bin"));
    assert_eq!(System::Windows.bin_dir(prefix), prefix);
    let program = |system| {
        AgentPackage {
            system,
            prefix: prefix.to_path_buf(),
            name: "@anthropic-ai/claude-code",
            program: "claude",
        }
        .program_path()
    };
    assert_eq!(program(System::Unix), prefix.join("bin").join("claude"));
    assert_eq!(program(System::Windows), prefix.join("claude.cmd"));
    assert_eq!(
        managed_cli_bin_dir(Path::new("app")),
        System::HERE.bin_dir(&managed_cli_prefix(Path::new("app")))
    );
}

#[test]
fn windows_starts_the_cmd_npm_writes_and_not_the_script_beside_it() {
    for (name, windows) in [("claude.cmd", true), ("node.EXE", true), ("npm", false)] {
        assert_eq!(System::Windows.starts(Path::new(name)), windows, "{name}");
        assert!(System::Unix.starts(Path::new(name)), "{name}");
    }
}

/// Both layouts, whichever system runs the test: undoing one agent's package leaves the other's
/// package, program and scope folder, and with nobody else there it leaves no folder at all.
#[test]
fn undoing_a_package_removes_its_own_files_and_nothing_else() {
    for system in [System::Unix, System::Windows] {
        for neighbour in [
            None,
            Some(("@openai/codex", "codex")),
            Some(("@anthropic-ai/other", "other")),
        ] {
            let folder = tempfile::tempdir().unwrap();
            let prefix = folder.path().join("managed-node");
            let put = |name: &str, program: &str| {
                std::fs::create_dir_all(system.modules_dir(&prefix).join(name)).unwrap();
                std::fs::create_dir_all(system.bin_dir(&prefix)).unwrap();
                for shim in system.shims(program) {
                    std::fs::write(system.bin_dir(&prefix).join(shim), b"").unwrap();
                }
            };
            let unfinished = AgentPackage {
                system,
                prefix: prefix.clone(),
                name: "@anthropic-ai/claude-code",
                program: "claude",
            }
            .begin()
            .unwrap();
            assert!(is_unfinished(&unfinished.program_path()));
            put("@anthropic-ai/claude-code", "claude");
            put("@anthropic-ai/.claude-code-Xy12", "claude");
            if let Some((name, program)) = neighbour {
                put(name, program);
            }
            drop(unfinished);

            let Some((name, program)) = neighbour else {
                assert!(!prefix.exists(), "{system:?} left a folder");
                continue;
            };
            assert!(system.modules_dir(&prefix).join(name).exists());
            for shim in system.shims(program) {
                assert!(system.bin_dir(&prefix).join(shim).exists());
            }
            assert!(
                !system
                    .modules_dir(&prefix)
                    .join("@anthropic-ai/claude-code")
                    .exists()
            );
            assert!(
                !system
                    .bin_dir(&prefix)
                    .join(&system.shims("claude")[0])
                    .exists()
            );
            assert_eq!(
                system.modules_dir(&prefix).join("@anthropic-ai").exists(),
                name.starts_with("@anthropic-ai/")
            );
        }
    }
}
