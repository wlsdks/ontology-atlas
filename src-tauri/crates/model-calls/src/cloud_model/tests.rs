use super::*;

#[test]
fn a_cloud_suffix_or_segment_names_a_cloud_model() {
    for name in [
        "gpt-oss:120b-cloud",
        "qwen3-coder:480b-cloud",
        "kimi-k2:cloud",
        "Team/Cloud",
    ] {
        assert!(is_cloud_name(name), "{name}");
        assert_eq!(refuse_cloud_name(name).unwrap_err(), CLOUD_MODEL_REFUSED);
    }
    for name in [
        "qwen3:8b",
        "cloudberry:7b",
        "soundcloud-llm",
        "llama3.2:latest",
    ] {
        assert!(!is_cloud_name(name), "{name}");
        assert!(refuse_cloud_name(name).is_ok());
    }
}

#[test]
fn a_remote_host_in_the_shown_model_refuses_it() {
    for shown in [
        r#"{"remote_host":"https://ollama.com:443","remote_model":"gpt-oss:120b"}"#,
        r#"{"details":{"remote_host":"https://ollama.com:443"}}"#,
    ] {
        assert_eq!(shown_placement(200, shown), Shown::Remote, "{shown}");
    }
    for shown in [
        r#"{"details":{"family":"qwen3"}}"#,
        r#"{"remote_host":"","remote_model":null}"#,
        r#"{"error":"Unexpected endpoint or method. (POST /api/show)"}"#,
    ] {
        assert_eq!(
            shown_placement(200, shown),
            Shown::OnThisComputer,
            "{shown}"
        );
    }
}

#[test]
fn a_runner_that_does_not_answer_the_question_sends_nothing() {
    assert_eq!(shown_placement(404, ""), Shown::OnThisComputer);
    assert_eq!(shown_placement(200, "<html>"), Shown::Unconfirmed);
    assert_eq!(shown_placement(405, ""), Shown::OnThisComputer);
    for status in [302, 400, 500, 503] {
        assert_eq!(shown_placement(status, ""), Shown::Unconfirmed, "{status}");
    }
}

#[test]
fn ollama_routes_sit_beside_the_openai_path() {
    assert_eq!(
        ollama_api_url("http://localhost:11434/v1", "show"),
        "http://localhost:11434/api/show"
    );
    assert_eq!(
        ollama_api_url("http://localhost:11434", "show"),
        "http://localhost:11434/api/show"
    );
}

#[test]
fn the_picker_list_loses_only_cloud_models() {
    let listed = r#"{"object":"list","data":[{"id":"qwen3:8b","object":"model"},{"id":"gpt-oss:120b-cloud","object":"model"},{"id":"bge-m3:latest","object":"model"}]}"#;
    let kept: Value = serde_json::from_str(&drop_cloud_models(listed)).unwrap();
    let ids: Vec<&str> = kept["data"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["qwen3:8b", "bge-m3:latest"]);
    assert_eq!(kept["object"], "list");
    assert_eq!(drop_cloud_models("not json"), "not json");
    assert_eq!(drop_cloud_models(r#"{"models":[]}"#), r#"{"models":[]}"#);
}
