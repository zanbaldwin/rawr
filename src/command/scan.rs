use super::Command;
use crate::context::{AppContext, BackendPurpose};
use crate::error::{Result, batch_failed, one_line};
use crate::output::{Reason, format_error, format_pair_line};
use clap::Args;
use futures::StreamExt;
use miette::IntoDiagnostic;
use rawr_library::error::MetadataError;
use rawr_library::scan::error::ScanError;
use rawr_library::scan::{ScanEffort, ScanEvent, scan};
use rawr_output::Pipe;
use rawr_storage::BackendHandle;
use rawr_storage::backend::HtmlOnlyBackend;
use std::pin::pin;
use std::process::ExitCode;
use std::sync::Arc;

/// Discover HTML files in the import target and extract AO3 metadata.
///
/// Walks the configured import backend, identifies HTML files, extracts
/// work metadata (title, authors, fandoms, chapters, word count), and
/// caches the results in the local database. Previously scanned files
/// are skipped unless their content has changed.
#[derive(Debug, Args)]
pub(crate) struct ScanCommand {}
impl Command for ScanCommand {
    async fn execute(&self, ctx: &mut AppContext) -> Result<ExitCode> {
        let import_backend = ctx.get_backend_by_purpose(BackendPurpose::Import).await?.ok_or_else(|| {
            miette::miette!(
                "No import target configured. Define one in your config file under `library.targets.import`."
            )
        })?;
        let backend: BackendHandle = Arc::new(HtmlOnlyBackend::new(import_backend));
        let mut stream = pin!(scan(&backend, &ctx.cache, None::<&str>).into_diagnostic()?);

        let discovery = ctx.output.spinner("Discovering…");
        let bar = ctx.output.progress_bar("Scanning");

        let mut error_count: u64 = 0;

        while let Some(event) = stream.next().await {
            match event {
                Ok(ScanEvent::Started) => {},
                Ok(ScanEvent::FileDiscovered(_)) => discovery.inc(1),
                Ok(ScanEvent::DiscoveryComplete(total)) => {
                    discovery.finish_with_message(format!("Discovered {total} files"));
                    bar.set_length(total);
                },
                Ok(ScanEvent::Scanned(scan)) => {
                    let scan = scan.as_ref();
                    let reason = match scan.effort {
                        ScanEffort::Cached => Reason::Unchanged,
                        ScanEffort::Processed | ScanEffort::Recalculated => Reason::Added,
                    };
                    let line = format_pair_line(reason, &scan.file, &scan.version, &ctx.config.fandoms);
                    ctx.output.print_to(Pipe::Out, &line);
                    bar.inc(1);
                },
                Ok(ScanEvent::Complete) => {
                    discovery.finish_and_clear();
                    bar.finish();
                },
                Err(error) => {
                    error_count += 1;
                    let reason = match &error.source {
                        ScanError::Metadata(MetadataError::Extract(_)) => Reason::InvalidFile,
                        _ => Reason::Failed,
                    };
                    ctx.output.print_to(Pipe::Err, &format_error(reason, error.path.as_str(), one_line(&error.source)));
                    bar.inc(1);
                },
            }
        }

        if error_count > 0 {
            return Err(batch_failed(error_count, "scan"));
        }
        Ok(ExitCode::SUCCESS)
    }
}
