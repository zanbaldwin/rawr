use super::Command;
use crate::context::AppContext;
use crate::error::Result;
use clap::Args;
use miette::IntoDiagnostic;
use rawr_web::state::AppState;
use std::net::SocketAddr;
use std::process::ExitCode;

#[derive(Debug, Args)]
pub(crate) struct ServeCommand {
    /// Address to bind, eg. 0.0.0.0:8080
    #[arg(short, long, env = "RAWR_WEB_BIND", default_value = "0.0.0.0:8080")]
    bind: SocketAddr,
}

impl Command for ServeCommand {
    async fn execute(&self, ctx: &mut AppContext) -> Result<ExitCode> {
        let state = AppState::build(&ctx.config, ctx.cache.clone(), ctx.dry_run).await.into_diagnostic()?;
        rawr_web::serve::serve(self.bind, state).await.into_diagnostic()?;
        Ok(ExitCode::SUCCESS)
    }
}
