//! See `docs/ERRORS.md` for the conventions.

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

/// The summary error for a batch command in which some files failed.
pub(crate) fn batch_failed(count: u64, operation: &str) -> miette::Report {
    miette::miette!("{count} file(s) failed during {operation}")
}
