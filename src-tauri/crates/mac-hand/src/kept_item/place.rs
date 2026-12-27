//! Which keychain this build keeps the person's choices in, told once as Atlas starts by what the running app
//! is signed with. It is never told by a variable or a file, which whoever starts Atlas could set.

/// Where the choices are.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Place {
    /// The data protection keychain, in the group only an app with Atlas's signature is let into.
    OutOfReach { group: String },
    /// The login keychain, whose items any program of the account can write over. A trial or a walk only.
    Login,
}

/// How the running app is signed, as far as it decides the place.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Signed {
    InGroup(String),
    WithoutGroup,
    NotTold,
}

/// Whether a workflow built this program, which is how every release is built. It is kept in the binary, so
/// the environment Atlas is started with does not change it.
#[cfg(target_os = "macos")]
pub(crate) const IS_FROM_A_WORKFLOW: bool = option_env!("GITHUB_ACTIONS").is_some();

/// Why this build offers no hand.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NoPlace {
    /// A release that is not signed to keep the choices out of reach.
    ReleasedWithoutGroup,
    /// How this Atlas is signed cannot be told, or it is let into another group than its own.
    SignatureNotTold,
}

/// A release never falls back to the login keychain, and no build does where the signature cannot be told.
pub(crate) fn place_of(signed: Signed, is_released: bool) -> Result<Place, NoPlace> {
    match signed {
        Signed::InGroup(group) => Ok(Place::OutOfReach { group }),
        Signed::WithoutGroup if is_released => Err(NoPlace::ReleasedWithoutGroup),
        Signed::WithoutGroup => Ok(Place::Login),
        Signed::NotTold => Err(NoPlace::SignatureNotTold),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_release_that_is_not_signed_for_it_has_no_place_and_so_no_hand() {
        let without = |is_released| place_of(Signed::WithoutGroup, is_released);
        assert_eq!(without(true), Err(NoPlace::ReleasedWithoutGroup));
        assert_eq!(without(false), Ok(Place::Login));
        for is_released in [true, false] {
            let group = String::from("TEAM123456.atlas.hand-choices");
            assert_eq!(
                place_of(Signed::InGroup(group.clone()), is_released),
                Ok(Place::OutOfReach { group })
            );
            assert_eq!(
                place_of(Signed::NotTold, is_released),
                Err(NoPlace::SignatureNotTold)
            );
        }
    }
}
