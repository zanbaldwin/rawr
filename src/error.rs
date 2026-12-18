//! See `docs/ERRORS.md` for the conventions.

use miette::Diagnostic;
use rawr_config::Config;
use rawr_config::error::ConstraintViolation;
use rawr_config::models::TargetConfig;
use std::error::Error;
use std::fmt;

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

/// The driver and root of a storage target, shown with `--verbose`. Never
/// includes credentials. Empty for a name that is not in the config.
pub(crate) fn target_detail(config: &Config, name: &str) -> Vec<String> {
    match config.targets.get(name) {
        Some(TargetConfig::Local { directory, .. }) => vec![
            format!("storage target `{name}` using \"local\" driver"),
            directory.relative().display().to_string(),
        ],
        Some(TargetConfig::S3 { bucket, region, endpoint, .. }) => vec![
            format!("storage target `{name}` using \"s3\" driver"),
            match endpoint {
                Some(endpoint) => format!("s3://{bucket} in {region} at {endpoint}"),
                None => format!("s3://{bucket} in {region}"),
            },
        ],
        None => Vec::new(),
    }
}

/// An error with adjacent detail, which miette prints as help text.
#[derive(Debug)]
pub(crate) struct Detailed<E> {
    pub(crate) error: E,
    pub(crate) detail: Vec<String>,
}

impl<E: fmt::Display> fmt::Display for Detailed<E> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.error.fmt(f)
    }
}

impl<E: Error> Error for Detailed<E> {
    fn source(&self) -> Option<&(dyn Error + 'static)> {
        self.error.source()
    }
}

impl<E: Error> Diagnostic for Detailed<E> {
    fn help<'a>(&'a self) -> Option<Box<dyn fmt::Display + 'a>> {
        if self.detail.is_empty() { None } else { Some(Box::new(self.detail.join("\n"))) }
    }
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
    fn detailed_shows_its_detail_as_help_and_keeps_the_chain() {
        let error = std::io::Error::other("disk full");
        let report = miette::Report::new(Detailed {
            error: rawr_storage::error::Error::Io(error),
            detail: vec![
                "storage target `nas` using \"local\" driver".into(),
                "/srv/books".into(),
            ],
        });
        assert_eq!(report.help().unwrap().to_string(), "storage target `nas` using \"local\" driver\n/srv/books");
        let chain: Vec<String> = report.chain().map(ToString::to_string).collect();
        assert_eq!(chain, ["could not read or write the data", "disk full"]);
    }

    #[test]
    fn no_target_keeps_its_code_and_help() {
        let report: miette::Report = NoTarget { purpose: "export" }.into();
        assert_eq!(report.to_string(), "no export target is configured");
        assert_eq!(report.code().unwrap().to_string(), "rawr::config::no_target");
        assert_eq!(report.help().unwrap().to_string(), "define one in your config file under `library.targets.export`");
    }
}
