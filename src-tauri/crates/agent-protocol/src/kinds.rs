//! Lists of kinds, each spelled once: the name on the wire, the type and its read are one line, so a
//! kind without a read does not compile.

/// Words an agent sends, with `Unknown` for any other.
macro_rules! words {
    ($(
        $(#[$said:meta])*
        pub enum $name:ident {
            $($(#[$about:meta])* $word:literal => $variant:ident,)*
        }
    )*) => {$(
        $(#[$said])*
        #[derive(Debug, Clone, PartialEq, Eq, atlas_contract::PageType)]
        #[ts(crate = "::atlas_contract::for_the_macro::ts_rs", type = "string")]
        pub enum $name {
            $($(#[$about])* $variant,)*
            /// A word these types do not know. Nothing may be allowed on the strength of it.
            Unknown(String),
        }

        impl From<String> for $name {
            fn from(word: String) -> Self {
                match word.as_str() {
                    $($word => Self::$variant,)*
                    _ => Self::Unknown(word),
                }
            }
        }

        impl $name {
            pub fn as_str(&self) -> &str {
                match self {
                    $(Self::$variant => $word,)*
                    Self::Unknown(word) => word,
                }
            }
        }

        impl<'de> serde::Deserialize<'de> for $name {
            fn deserialize<D: serde::Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
                String::deserialize(from).map(Self::from)
            }
        }

        impl serde::Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, to: S) -> Result<S::Ok, S::Error> {
                to.serialize_str(self.as_str())
            }
        }

        impl atlas_contract::WireOutput for $name {}
        impl atlas_contract::Definite for $name {}
    )*};
}

/// Objects that say their kind in one member, with `Unknown` for any other, whole.
macro_rules! tagged {
    (
        $(#[$said:meta])*
        pub enum $name:ident by $tag:literal {
            $($(#[$about:meta])* $kind:literal => $variant:ident($body:ty),)*
        }
    ) => {
        $(#[$said])*
        #[derive(Debug, Clone, PartialEq, Eq)]
        #[cfg_attr(any(test, feature = "test-hooks"), derive(serde::Serialize), serde(tag = $tag))]
        pub enum $name {
            $(
                $(#[$about])*
                #[cfg_attr(any(test, feature = "test-hooks"), serde(rename = $kind))]
                $variant($body),
            )*
            /// Of a kind these types do not know, or of none.
            #[cfg_attr(any(test, feature = "test-hooks"), serde(untagged))]
            Unknown(Json),
        }

        impl $name {
            pub(super) fn read(text: &serde_json::value::RawValue) -> Self {
                let known = match lenient::tag(text, $tag).as_deref() {
                    $(Some($kind) => lenient::read_object(text).map(Self::$variant),)*
                    _ => None,
                };
                known.unwrap_or_else(|| Self::Unknown(Json::of(text)))
            }
        }
    };
}

/// The calls of one direction, by method.
macro_rules! calls {
    (
        $(#[$said:meta])*
        pub enum $name:ident {
            $($method:literal => $variant:ident($params:ty),)*
        }
    ) => {
        $(#[$said])*
        #[derive(Debug, Clone, PartialEq, Eq)]
        pub enum $name {
            $($variant($params),)*
        }

        impl $name {
            fn line(&self, id: CallId) -> Result<String, serde_json::Error> {
                match self {
                    $(Self::$variant(params) => Envelope::request(&id, $method, params).line(),)*
                }
            }

            /// `None` for a method Atlas does not call.
            #[cfg(any(test, feature = "test-hooks"))]
            pub(super) fn read(
                method: &str,
                params: &serde_json::value::RawValue,
            ) -> Option<Result<Self, serde_json::Error>> {
                match method {
                    $($method => Some(serde_json::from_str(params.get()).map(Self::$variant)),)*
                    _ => None,
                }
            }
        }
    };
}

pub(super) use {calls, tagged, words};
