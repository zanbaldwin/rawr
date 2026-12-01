#[cfg(feature = "_render")]
mod export;
mod import;
mod init;
mod organize;
mod scan;
#[cfg(feature = "web")]
mod serve;
mod stats;

#[cfg(feature = "_render")]
pub(crate) use self::export::ExportCommand;
pub(crate) use self::import::ImportCommand;
pub(crate) use self::init::InitCommand;
pub(crate) use self::organize::OrganizeCommand;
pub(crate) use self::scan::ScanCommand;
#[cfg(feature = "web")]
pub(crate) use self::serve::ServeCommand;
pub(crate) use self::stats::StatsCommand;
use crate::context::AppContext;
use crate::error::Result;
use std::process::ExitCode;

pub(crate) trait Command {
    async fn execute(&self, ctx: &mut AppContext) -> Result<ExitCode>;
}
