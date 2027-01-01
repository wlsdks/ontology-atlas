use super::*;
use crate::address::host_of;
use crate::local_endpoint::LOCAL_PROVIDER;
use crate::verify::verify_request;

fn named(provider: &str) -> ProviderName {
    match provider {
        "anthropic" => ProviderName::Anthropic,
        "openai" => ProviderName::Openai,
        "gemini" => ProviderName::Gemini,
        other => panic!("no vendor {other}"),
    }
}

#[test]
fn a_chat_key_rides_in_a_header_and_the_vault_excerpt_only_in_the_body() {
    let request = chat_request(
        ProviderName::Anthropic,
        "claude-sonnet-4-5",
        &Target::Vendor {
            secret: "sk-ant-secret-value",
        },
        r#"{"messages":[{"role":"user","content":"결제 처리 노드"}]}"#,
    )
    .unwrap();
    assert!(!request.url.contains("sk-ant") && !request.url.contains("결제"));
    assert!(
        request
            .headers
            .contains(&("x-api-key".to_string(), "sk-ant-secret-value".to_string()))
    );
    assert!(
        request
            .headers
            .iter()
            .all(|(_, value)| !value.contains("결제"))
    );
    assert!(request.body.contains("결제 처리 노드"));
}

#[test]
fn a_json_body_is_sent_byte_for_byte() {
    // No config file sits between the body and the wire any more, so nothing is escaped.
    let body = r#"{"text":"first\nsecond","quote":"say \"hi\""}"#;
    let request = chat_request(
        ProviderName::Openai,
        "gpt-4.1",
        &Target::Vendor { secret: "sk-test" },
        body,
    )
    .unwrap();
    assert_eq!(request.body, body);
}

#[test]
fn every_chat_endpoint_is_https_and_shares_the_verify_host() {
    let fixture: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../tests/fixtures/llm-provider-hosts.json"
    ))
    .unwrap();
    let hosts = fixture["hosts"].as_object().unwrap();
    for (provider, expected) in hosts {
        let request = chat_request(
            named(provider),
            "some-model-1.5",
            &Target::Vendor { secret: "secret" },
            "{}",
        )
        .unwrap();
        assert!(request.url.starts_with("https://"), "{provider}");
        assert_eq!(
            host_of(&request.url),
            expected.as_str().unwrap(),
            "{provider}"
        );
        assert!(
            !request.url.contains("key="),
            "the URL must not carry the key"
        );
    }
}

#[test]
fn a_model_name_cannot_escape_the_gemini_url_path() {
    // A slash or query in a Gemini model path would send the key elsewhere.
    for bad in ["../../v1/evil", "x?key=leak", "a b", "m#frag", ""] {
        assert!(
            validate_model_id(bad, ModelPlacement::UrlPath).is_err(),
            "must be rejected: {bad:?}"
        );
    }
    let request = chat_request(
        ProviderName::Gemini,
        "gemini-2.5-flash",
        &Target::Vendor {
            secret: "AIza-secret",
        },
        "{}",
    )
    .unwrap();
    assert_eq!(
        request.url,
        "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    );
}

#[test]
fn a_named_vendor_key_can_never_travel_to_an_address_the_user_typed() {
    // Otherwise a keychain key would go to a host the screen never promised.
    for provider in ["anthropic", "openai", "gemini"] {
        assert!(
            verify_request(
                provider,
                &Target::Address {
                    base_url: "http://localhost:11434",
                },
            )
            .is_err(),
            "{provider} accepted an arbitrary URL"
        );
        assert!(
            chat_request(
                named(provider),
                "m",
                &Target::Address {
                    base_url: "http://localhost:11434",
                },
                "{}",
            )
            .is_err()
        );
    }
    assert!(verify_request(LOCAL_PROVIDER, &Target::Vendor { secret: "sk" }).is_err());
    assert!(
        chat_request(
            ProviderName::Local,
            "m",
            &Target::Vendor { secret: "sk" },
            "{}"
        )
        .is_err()
    );
}

#[test]
fn a_local_model_name_may_carry_a_colon_but_a_gemini_one_may_not() {
    // The `:` ban applies only to Gemini's URL path.
    assert_eq!(
        validate_model_id("qwen3:8b", ModelPlacement::Body).unwrap(),
        "qwen3:8b"
    );
    assert!(validate_model_id("hf.co/user/repo:Q4", ModelPlacement::Body).is_ok());
    assert!(validate_model_id("한국어-모델:8b", ModelPlacement::Body).is_ok());
    assert!(validate_model_id("한국어-모델", ModelPlacement::UrlPath).is_err());
    assert!(validate_model_id("qwen3:8b", ModelPlacement::UrlPath).is_err());
    for bad in ["", "a b", "m#frag", "x?key=leak"] {
        assert!(
            validate_model_id(bad, ModelPlacement::Body).is_err(),
            "{bad:?}"
        );
    }
    assert!(model_placement(ProviderName::Gemini) == ModelPlacement::UrlPath);
    for provider in [
        ProviderName::Anthropic,
        ProviderName::Openai,
        ProviderName::Local,
    ] {
        assert!(model_placement(provider) == ModelPlacement::Body);
    }
}
