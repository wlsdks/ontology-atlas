//! The other end of the pipe: what an agent a test plays hears and says.

use std::collections::HashMap;
use std::fmt;

use serde_json::value::RawValue;

use super::from_agent::{
    AgentAsk, AgentNews, AgentSaid, Answer, CANCEL_REQUEST, REQUEST_PERMISSION, SESSION_UPDATE,
    Unknown, UpdateParams,
};
use super::from_atlas::{AtlasAnswer, AtlasCall, AtlasSaid, Outcome, SESSION_CANCEL};
use super::ids::RequestId;
use super::json::{Envelope, Json};

/// Why a line is none Atlas sends.
#[derive(Debug)]
pub enum UnreadLine {
    /// Not JSON, or a member that is missing, of another shape, or not known.
    Json(serde_json::Error),
    /// Neither a call, a cancel nor an answer Atlas makes.
    NotAtlas,
}

impl From<serde_json::Error> for UnreadLine {
    fn from(error: serde_json::Error) -> Self {
        Self::Json(error)
    }
}

impl fmt::Display for UnreadLine {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json(error) => write!(f, "not a line Atlas writes: {error}"),
            Self::NotAtlas => f.write_str("not a call, a cancel or an answer Atlas makes"),
        }
    }
}

impl std::error::Error for UnreadLine {}

impl AtlasSaid {
    pub fn read(line: &str) -> Result<Self, UnreadLine> {
        let members: HashMap<&str, &RawValue> = serde_json::from_str(line)?;
        let member = |name: &str| members.get(name).map(|text| text.get());
        let method: Option<&str> = member("method").map(serde_json::from_str).transpose()?;
        let params = members.get("params").copied().unwrap_or(RawValue::NULL);
        match (members.get("id"), method) {
            (Some(id), Some(method)) => Ok(Self::Calls {
                id: serde_json::from_str(id.get())?,
                call: AtlasCall::read(method, params).ok_or(UnreadLine::NotAtlas)??,
            }),
            (None, Some(SESSION_CANCEL)) => Ok(Self::Cancels(serde_json::from_str(params.get())?)),
            (Some(id), None) => Ok(Self::Answers {
                id: RequestId(Json::of(id)),
                answer: match (member("result"), member("error")) {
                    (Some(result), None) => {
                        let Outcome { outcome } = serde_json::from_str(result)?;
                        AtlasAnswer::Permission(outcome)
                    }
                    (None, Some(error)) => AtlasAnswer::NotOffered(serde_json::from_str(error)?),
                    _ => return Err(UnreadLine::NotAtlas),
                },
            }),
            _ => Err(UnreadLine::NotAtlas),
        }
    }
}

impl AgentSaid {
    pub fn line(&self) -> Result<String, serde_json::Error> {
        match self {
            Self::Asks { id, ask } => match ask {
                AgentAsk::Permission(request) => {
                    Envelope::request(id, REQUEST_PERMISSION, request).line()
                }
                AgentAsk::Unknown(Unknown { method, params }) => {
                    Envelope::request(id, method, params).line()
                }
            },
            Self::Tells(AgentNews::Update { session_id, update }) => {
                let params = UpdateParams {
                    session_id: session_id.clone(),
                    update,
                };
                Envelope::notification(SESSION_UPDATE, &params).line()
            }
            Self::Tells(AgentNews::Withdraws(withdrawal)) => {
                Envelope::notification(CANCEL_REQUEST, withdrawal).line()
            }
            Self::CouldNotRead(error) => Envelope::error(&(), error).line(),
            Self::Tells(AgentNews::Unknown(Unknown { method, params })) => {
                Envelope::notification(method, params).line()
            }
            Self::Answers { id, answer } => match answer {
                Answer::Result(result) => Envelope::result(id, result).line(),
                Answer::Error(error) => Envelope::error(id, error).line(),
            },
        }
    }
}
