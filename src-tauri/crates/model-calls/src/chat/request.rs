use crate::local_endpoint::{LOCAL_CHAT_PATH, local_endpoint, normalize_base_url};
use crate::provider_name::ProviderName;
use crate::verify::{ANTHROPIC_VERSION, Target, checked_secret, wrong_target};
use atlas_contract::coded_error::coded;

/// Same host as the verify URL, or chat goes somewhere key registration never promised.
pub(super) const ANTHROPIC_CHAT_URL: &str = "https://api.anthropic.com/v1/messages";
const OPENAI_CHAT_URL: &str = "https://api.openai.com/v1/chat/completions";
/// The model name flows into the path, so `validate_model_id` must narrow it first
/// or it could escape the path or inject a query.
const GEMINI_CHAT_URL_PREFIX: &str = "https://generativelanguage.googleapis.com/v1beta/models/";

/// Carries vault excerpts in its body.
pub(super) struct ChatRequest {
    pub(super) url: String,
    pub(super) headers: Vec<(String, String)>,
    pub(super) body: String,
}

/// Placement decides which characters are allowed.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum ModelPlacement {
    /// Runner names like `qwen3:8b` need `:` and `/`.
    Body,
    /// There `:` and `/` are syntax and would redirect the key.
    UrlPath,
}

pub(super) fn model_placement(provider: ProviderName) -> ModelPlacement {
    match provider {
        // Gemini names the model in the URL path.
        ProviderName::Gemini => ModelPlacement::UrlPath,
        ProviderName::Anthropic | ProviderName::Openai | ProviderName::Local => {
            ModelPlacement::Body
        }
    }
}

/// Why a request was not built; nothing was recorded or sent. Callers that answer with a
/// `<code>: <detail>` string take it through `From`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RequestRefusal {
    ModelEmpty,
    /// The model name as given, trimmed.
    ModelInvalid(String),
    /// A loopback address names a model that runs on the runner's servers.
    CloudModel,
    /// Any other refusal, as its code: a key with a newline, an address the provider may not
    /// take, an unreadable base URL.
    Refused(String),
}

impl From<RequestRefusal> for String {
    fn from(refusal: RequestRefusal) -> Self {
        match refusal {
            RequestRefusal::ModelEmpty => coded("model-empty", ""),
            RequestRefusal::ModelInvalid(model) => coded("model-invalid", model),
            RequestRefusal::CloudModel => crate::cloud_model::CLOUD_MODEL_REFUSED.to_string(),
            RequestRefusal::Refused(code) => code,
        }
    }
}

pub(super) fn validate_model_id(
    model: &str,
    placement: ModelPlacement,
) -> Result<&str, RequestRefusal> {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return Err(RequestRefusal::ModelEmpty);
    }
    let allowed = |ch: char| {
        // A runner's own list may name a model in any script; only an address is held to ASCII.
        ch.is_ascii_alphanumeric()
            || matches!(ch, '.' | '_' | '-')
            || (placement == ModelPlacement::Body
                && (ch.is_alphanumeric() || matches!(ch, ':' | '/')))
    };
    if trimmed.chars().count() > 100 || !trimmed.chars().all(allowed) {
        return Err(RequestRefusal::ModelInvalid(trimmed.to_string()));
    }
    Ok(trimmed)
}

pub(super) fn chat_request(
    provider: ProviderName,
    model: &str,
    target: &Target<'_>,
    body: &str,
) -> Result<ChatRequest, RequestRefusal> {
    let model = validate_model_id(model, model_placement(provider))?;
    let json = ("content-type".to_string(), "application/json".to_string());
    let secret = |secret| checked_secret(secret).map_err(RequestRefusal::Refused);
    match (provider, target) {
        (ProviderName::Anthropic, Target::Vendor { secret: key }) => Ok(ChatRequest {
            url: ANTHROPIC_CHAT_URL.to_string(),
            headers: vec![
                ("x-api-key".into(), secret(key)?.to_string()),
                ("anthropic-version".into(), ANTHROPIC_VERSION.into()),
                json,
            ],
            body: body.to_string(),
        }),
        (ProviderName::Openai, Target::Vendor { secret: key }) => Ok(ChatRequest {
            url: OPENAI_CHAT_URL.to_string(),
            headers: vec![
                ("authorization".into(), format!("Bearer {}", secret(key)?)),
                json,
            ],
            body: body.to_string(),
        }),
        (ProviderName::Gemini, Target::Vendor { secret: key }) => Ok(ChatRequest {
            url: format!("{GEMINI_CHAT_URL_PREFIX}{model}:generateContent"),
            headers: vec![("x-goog-api-key".into(), secret(key)?.to_string()), json],
            body: body.to_string(),
        }),
        // The OpenAI-compatible endpoint rather than Ollama's `/api/chat`, so any runner
        // works.
        (ProviderName::Local, Target::Address { base_url }) => Ok(ChatRequest {
            url: local_endpoint(
                &normalize_base_url(base_url).map_err(RequestRefusal::Refused)?,
                LOCAL_CHAT_PATH,
            ),
            headers: vec![json],
            body: body.to_string(),
        }),
        (ProviderName::Local, Target::Vendor { .. })
        | (
            ProviderName::Anthropic | ProviderName::Openai | ProviderName::Gemini,
            Target::Address { .. },
        ) => Err(RequestRefusal::Refused(wrong_target(provider.word()))),
    }
}

#[cfg(test)]
mod tests;
