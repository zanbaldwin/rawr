//! See `docs/ERRORS.md` for the conventions.

use rawr_config::error::ConstraintViolation;
use std::error::Error;

pub(crate) type Result<T> = miette::Result<T>;
/// An erased cause, for one failed file in a batch.
pub(crate) type BoxError = Box<dyn Error + Send + Sync>;

/// Each error in the chain, outermost first.
pub(crate) fn chain<'a>(error: &'a (dyn Error + 'static)) -> impl Iterator<Item = &'a (dyn Error + 'static)> {
    std::iter::successors(Some(error), |e| (*e).source())
}

/// The chain on one line, for one failed file in a batch.
pub(crate) fn one_line(error: &(dyn Error + 'static)) -> String {
    chain(error).map(ToString::to_string).collect::<Vec<_>>().join(": ")
}

/// A command needs a storage target that the config does not define.
#[derive(Debug, thiserror::Error, miette::Diagnostic)]
#[error("no {purpose} target is configured")]
#[diagnostic(
    code(rawr::config::no_target),
    help("define one in your config file under `library.targets.{purpose}`")
)]
pub(crate) struct NoTarget {
    pub(crate) purpose: &'static str,
}

/// The config file parsed, but some values break its rules. Lists each one.
#[derive(Debug, thiserror::Error, miette::Diagnostic)]
#[error("configuration validation failed")]
#[diagnostic(code(rawr::config::invalid))]
pub(crate) struct InvalidConfig {
    #[help]
    pub(crate) violations: Option<String>,
}

impl InvalidConfig {
    pub(crate) fn new(violations: &[ConstraintViolation]) -> Self {
        let lines: Vec<String> = violations.iter().map(|v| format!("{}: {}", v.path, v.message)).collect();
        Self { violations: Some(lines.join("\n")) }
    }
}

/// The summary error for a batch command in which some files failed.
pub(crate) fn batch_failed(count: u64, operation: &str) -> miette::Report {
    miette::miette!("{count} file(s) failed during {operation}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invalid_config_lists_each_violation() {
        let report: miette::Report = InvalidConfig::new(&[
            ConstraintViolation::error("library.targets.import", "target `nas` is not defined"),
            ConstraintViolation::error("targets.s3.bucket", "cannot be empty"),
        ])
        .into();
        assert_eq!(
            report.help().unwrap().to_string(),
            "library.targets.import: target `nas` is not defined\ntargets.s3.bucket: cannot be empty"
        );
    }

    #[test]
    fn no_target_keeps_its_code_and_help() {
        let report: miette::Report = NoTarget { purpose: "export" }.into();
        assert_eq!(report.to_string(), "no export target is configured");
        assert_eq!(report.code().unwrap().to_string(), "rawr::config::no_target");
        assert_eq!(report.help().unwrap().to_string(), "define one in your config file under `library.targets.export`");
    }
}
