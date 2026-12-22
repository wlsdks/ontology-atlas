/// The kebab-case word a caller reads when an operation did not happen.
pub trait FailureCode {
    fn code(&self) -> &'static str;
}
