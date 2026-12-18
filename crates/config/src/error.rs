//! Configuration error types.
//!
//! [`Error`] variants are designed around caller action rather than internal
//! cause — see each variant's doc for recovery guidance. See
//! `docs/ERRORS.md` for the conventions.

use std::path::PathBuf;

/// Convenience alias for configuration operations.
pub type Result<T> = std::result::Result<T, Error>;

/// Actionable error categories for configuration loading.
///
/// Variants describe what the caller should *do*, not what went wrong
/// internally. Use pattern matching to decide on recovery strategy.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// Config file explicitly specified but not found at the given path.
    #[error("configuration file not found: {}", path.display())]
    NotFound { path: PathBuf },
    /// No config file found in any of the [discovery locations](crate).
    #[error("no configuration file found. Run `rawr init` for setup")]
    NoConfigDiscovered,
    /// Failed to parse or extract configuration from the underlying
    /// [`figment`] provider chain.
    #[error("failed to load configuration")]
    Figment(#[source] Box<figment::Error>),
    /// One or more [`ConstraintViolation`]s with [`ViolationSeverity::Error`]
    /// severity were produced during post-parse validation.
    #[error("configuration validation failed")]
    Validation { errors: Vec<ConstraintViolation> },
}

/// A single validation problem found after parsing, tied to a dotted config
/// path (e.g. `"library.targets.import"`).
#[derive(Debug)]
pub struct ConstraintViolation {
    pub severity: ViolationSeverity,
    /// Dotted path into the config tree where the violation was found.
    pub path: String,
    /// Human-readable description of the problem.
    pub message: String,
}
impl ConstraintViolation {
    /// Create an [`Error`](ViolationSeverity::Error)-severity violation.
    pub fn error(path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            severity: ViolationSeverity::Error,
            path: path.into(),
            message: message.into(),
        }
    }

    /// Create a [`Warning`](ViolationSeverity::Warning)-severity violation.
    pub fn warning(path: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            severity: ViolationSeverity::Warning,
            path: path.into(),
            message: message.into(),
        }
    }

    /// Returns `true` when severity is [`ViolationSeverity::Error`], which
    /// blocks configuration loading.
    pub fn is_fatal(&self) -> bool {
        matches!(self.severity, ViolationSeverity::Error)
    }
}

/// Controls whether a [`ConstraintViolation`] blocks config loading or is
/// surfaced as a non-fatal warning.
#[derive(Debug, PartialEq)]
pub enum ViolationSeverity {
    /// Fatal — prevents the configuration from loading.
    Error,
    /// Non-fatal — returned alongside the loaded [`Config`](crate::models::Config).
    Warning,
}
