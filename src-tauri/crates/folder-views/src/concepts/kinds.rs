/// What a concept is, in the order siblings are listed in. A kind the map does not know is
/// [`Self::Other`] and comes last.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum ConceptKind {
    Project,
    Domain,
    Capability,
    Element,
    Document,
    VaultReadme,
    Other,
}

impl ConceptKind {
    pub fn of(kind: &str) -> Self {
        match kind {
            "project" => Self::Project,
            "domain" => Self::Domain,
            "capability" => Self::Capability,
            "element" => Self::Element,
            "document" => Self::Document,
            "vault-readme" => Self::VaultReadme,
            _ => Self::Other,
        }
    }

    /// Whether the map draws it: what every "N concepts" counts.
    pub fn is_on_map(self) -> bool {
        matches!(
            self,
            Self::Project | Self::Domain | Self::Capability | Self::Element
        )
    }

    /// Whether the index lists it: notes about concepts are not rows of their own.
    pub fn is_in_index(self) -> bool {
        !matches!(self, Self::Document | Self::VaultReadme)
    }
}

/// What a relation says, declared in the order of the names by UTF-16 unit.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum RelationKind {
    BelongsTo,
    Contains,
    DependsOn,
    Describes,
    Implements,
    IsA,
    /// `from` lists what another concept holds; a reader is told it as `contains`.
    Lists,
    RelatedTo,
    Uses,
}

impl RelationKind {
    pub fn of(name: &str) -> Option<Self> {
        Some(match name {
            "belongs_to" => Self::BelongsTo,
            "contains" => Self::Contains,
            "depends_on" => Self::DependsOn,
            "describes" => Self::Describes,
            "implements" => Self::Implements,
            "is_a" => Self::IsA,
            "related_to" => Self::RelatedTo,
            "uses" => Self::Uses,
            _ => return None,
        })
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::BelongsTo => "belongs_to",
            Self::Contains | Self::Lists => "contains",
            Self::DependsOn => "depends_on",
            Self::Describes => "describes",
            Self::Implements => "implements",
            Self::IsA => "is_a",
            Self::RelatedTo => "related_to",
            Self::Uses => "uses",
        }
    }

    pub(crate) fn is_containment(self) -> bool {
        matches!(self, Self::BelongsTo | Self::Contains | Self::Lists)
    }
}
