#![allow(dead_code)]

mod cli;
mod command;
mod context;
mod error;
mod output;
mod version;

use crate::cli::{Cli, Commands};
use crate::command::Command;
use crate::context::AppContext;
use crate::error::Result;
use clap::{CommandFactory, Parser};
use console::Term;
use miette::IntoDiagnostic;
use rawr_config::error::ConstraintViolation;
use rawr_output::{IntoLines, Line, Loudness, PALETTE, Piece, Pipe, PrintingOutput};
use std::process::ExitCode;
use std::sync::Arc;

#[global_allocator]
static GLOBAL: tikv_jemallocator::Jemalloc = tikv_jemallocator::Jemalloc;

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();
    init_tracing(is_server(&cli));
    match run(cli).await {
        Ok(exit) => exit,
        Err(report) => {
            eprintln!("Error: {report:?}");
            ExitCode::FAILURE
        },
    }
}

async fn run(cli: Cli) -> Result<ExitCode> {
    let output = Arc::new(PrintingOutput::new(cli.color, cli.verbose, cli.quiet));

    // Init runs before context building (no config required).
    if let Some(Commands::Init(command)) = &cli.command {
        return command.execute(output.as_ref()).await;
    }

    let (mut context, warnings) = AppContext::build(&cli, output).await?;
    print_context(&context, &warnings);

    // Allow the subcommand to be optional, so that we can print the context and
    // config warnings above, before defaulting back to printing the help screen
    // when no subcommand is specified.
    let Some(command) = cli.command else {
        let printed = Cli::command().print_help().into_diagnostic();
        context.shutdown().await;
        return printed.map(|()| ExitCode::from(2));
    };

    let exit = match command {
        Commands::Init(_) => unreachable!(),
        Commands::Scan(command) => command.execute(&mut context).await,
        Commands::Import(command) => command.execute(&mut context).await,
        Commands::Organize(command) => command.execute(&mut context).await,
        #[cfg(feature = "_render")]
        Commands::Export(command) => command.execute(&mut context).await,
        Commands::Stats(command) => command.execute(&mut context).await,
        #[cfg(feature = "web")]
        Commands::Serve(command) => command.execute(&mut context).await,
    };

    context.shutdown().await;
    exit
}

fn print_context(ctx: &AppContext, warnings: &[ConstraintViolation]) {
    let warning_lines = warnings.iter().map(|warning| {
        Line::new([
            Piece::fixed("WARN: ", &PALETTE.warning),
            Piece::fixed(&warning.path, &PALETTE.highlight),
            Piece::space(),
            Piece::plain(&warning.message),
        ])
        .with_volume(Loudness::Shout)
    });
    for line in ctx.to_lines().into_iter().chain(warning_lines) {
        ctx.output.print_to(Pipe::Err, &line);
    }
    ctx.output.print_to(Pipe::Err, &Line::empty());
}

#[cfg(feature = "web")]
fn is_server(cli: &Cli) -> bool {
    matches!(cli.command, Some(Commands::Serve(_)))
}

#[cfg(not(feature = "web"))]
fn is_server(_: &Cli) -> bool {
    false
}

/// A long-running server keeps timestamps and its own info logs: "when"
/// matters there.
fn init_tracing(server: bool) {
    let mut filter = tracing_subscriber::EnvFilter::builder()
        .with_default_directive("error".parse().unwrap())
        .from_env_lossy()
        .add_directive("rawr=warn".parse().unwrap())
        .add_directive("html5ever=warn".parse().unwrap());
    if server {
        filter = filter.add_directive("rawr_web=info".parse().unwrap());
    }
    let with_ansi = PrintingOutput::term_has_colour(&Term::stderr(), &clap::ColorChoice::Auto);
    let subscriber = tracing_subscriber::fmt()
        .with_ansi(with_ansi)
        .with_writer(std::io::stderr)
        .with_env_filter(filter)
        .with_target(true);
    if server {
        subscriber.init();
    } else {
        subscriber.without_time().init();
    }
}
