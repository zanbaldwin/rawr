//! SQLite database of AO3 work stats ("observations") that the rawr addon
//! sends.
//!
//! Unlike the cache database, this is user data: a library scan cannot
//! rebuild it, so it lives in its own file that can be backed up apart from
//! the disposable cache.

mod db;
pub mod error;
mod repo;

pub use crate::db::Database;
pub use crate::repo::{InsertSummary, Observation, Repository};
