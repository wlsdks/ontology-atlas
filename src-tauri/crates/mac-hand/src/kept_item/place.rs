//! Which keychain this build keeps the person's choices in, told once as Atlas starts by what the running app
//! is signed with. It is never told by a variable or a file, which whoever starts Atlas could set.

/// Where the choices are.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Place {
    /// The data protection keychain, in the group only an app with Atlas's signature is let into.
    OutOfReach { group: String },
    /// The login keychain, whose items any program of the account can write over: an app signed without the group.
    Login,
}

/// How the running app is signed, as far as it decides the place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Signed {
    InGroup(String),
    WithoutGroup,
    NotTold,
}

/// How this Atlas is signed cannot be told, or it is let into another group than its own: it offers no hand.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct SignatureNotTold;

pub(crate) fn place_of(signed: Signed) -> Result<Place, SignatureNotTold> {
    match signed {
        Signed::InGroup(group) => Ok(Place::OutOfReach { group }),
        Signed::WithoutGroup => Ok(Place::Login),
        Signed::NotTold => Err(SignatureNotTold),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_signature_that_cannot_be_told_leaves_the_choices_without_a_place() {
        let group = String::from("TEAM123456.atlas.hand-choices");
        assert_eq!(
            place_of(Signed::InGroup(group.clone())),
            Ok(Place::OutOfReach { group })
        );
        assert_eq!(place_of(Signed::WithoutGroup), Ok(Place::Login));
        assert_eq!(place_of(Signed::NotTold), Err(SignatureNotTold));
    }
}
