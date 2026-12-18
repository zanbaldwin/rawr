mod context;
#[cfg(feature = "epub")]
mod epub;
#[cfg(feature = "pdf")]
mod pdf;

use self::context::{ExportContext, WorkRef};
#[cfg(feature = "epub")]
use self::epub::export as export_epub;
#[cfg(feature = "pdf")]
use self::pdf::export as export_pdf;
use super::Command;
use crate::context::AppContext;
use crate::error::{Result, one_line};
use crate::output::{Picker, Reason, format_error};
use clap::Args;
use rawr_config::models::StyleFormat;
use rawr_extract::models::Version;
use rawr_output::Pipe;
use rawr_storage::file::{FileInfo, Processed};
use std::process::ExitCode;
use std::sync::Arc;

type File = FileInfo<Processed>;

const DEFAULT_LIMIT: usize = 25;

#[derive(Debug, Clone, clap::ValueEnum)]
enum ExportFormat {
    /// Render works to PDF using Chrome/Chromium
    #[cfg(feature = "pdf")]
    Pdf,
    /// Render works to EPUB
    #[cfg(feature = "epub")]
    Epub,
}

impl ExportFormat {
    /// Which `library.styles` list the format uses.
    fn styles(&self) -> StyleFormat {
        match self {
            #[cfg(feature = "pdf")]
            Self::Pdf => StyleFormat::Pdf,
            #[cfg(feature = "epub")]
            Self::Epub => StyleFormat::Epub,
        }
    }
}

/// Render works to PDF or EPUB.
#[derive(Debug, Args)]
pub(crate) struct ExportCommand {
    format: ExportFormat,
    /// Works to export. Accepts work IDs, work_id@hash, or file paths.
    /// If omitted, launches interactive picker.
    works: Vec<WorkRef>,
    /// Number of recent works to show in interactive mode.
    #[arg(long, default_value = "25")]
    show: Option<usize>,
}
impl Command for ExportCommand {
    async fn execute(&self, ctx: &mut AppContext) -> Result<ExitCode> {
        let ctx = ExportContext::try_from_app(ctx, self.format.styles()).await?;
        let limit = self.show.unwrap_or(DEFAULT_LIMIT);

        let (selections, unresolved) = if self.works.is_empty() {
            let picked =
                Picker::interact(ctx.load.name(), Arc::clone(&ctx.cache), Arc::clone(&ctx.output), ctx.fandoms, limit)
                    .await?;
            (picked, 0)
        } else {
            resolve_work_refs(&ctx, &self.works).await
        };

        match self.format {
            #[cfg(feature = "pdf")]
            ExportFormat::Pdf => export_pdf(ctx, selections, unresolved).await,
            #[cfg(feature = "epub")]
            ExportFormat::Epub => export_epub(ctx, selections, unresolved).await,
        }
    }
}

/// Returns the works found, and how many could not be found.
async fn resolve_work_refs(ctx: &ExportContext<'_>, works: &[WorkRef]) -> (Vec<(Version, Vec<File>)>, u64) {
    let mut resolved = Vec::new();
    let mut unresolved = 0;
    for work_ref in works {
        match resolve_one(ctx, work_ref).await {
            Ok(pair) => resolved.push(pair),
            Err(error) => {
                unresolved += 1;
                ctx.output.print_to(Pipe::Err, &format_error(Reason::Failed, None, one_line(&error)));
            },
        }
    }
    (resolved, unresolved)
}

/// A requested work that export could not find.
#[derive(Debug, thiserror::Error)]
enum ResolveError {
    #[error("work {0} is not in the library")]
    WorkNotFound(u64),
    #[error("work {id} has no version with CRC32 {crc:08x}")]
    VersionNotFound { id: u64, crc: u32 },
    #[error("\"{path}\" is not in target \"{target}\"")]
    PathNotFound { path: String, target: String },
    #[error("could not look up {work} in the library cache")]
    Cache {
        work: String,
        #[source]
        source: rawr_cache::error::Error,
    },
}

async fn resolve_one(
    ctx: &ExportContext<'_>,
    work_ref: &WorkRef,
) -> std::result::Result<(Version, Vec<File>), ResolveError> {
    match work_ref {
        WorkRef::BestWork(id) => ctx
            .cache
            .get_best_for_work_id(*id)
            .await
            .map_err(|source| ResolveError::Cache { work: format!("work {id}"), source })?
            .ok_or(ResolveError::WorkNotFound(*id)),
        WorkRef::WorkVersion(id, crc) => ctx
            .cache
            .get_by_work_id(*id)
            .await
            .map_err(|source| ResolveError::Cache { work: format!("work {id}"), source })?
            .into_iter()
            .find(|(version, _)| version.crc32 == *crc)
            .ok_or(ResolveError::VersionNotFound { id: *id, crc: *crc }),
        WorkRef::FilePath(path) => {
            let target = ctx.load.name();
            ctx.cache
                .get_by_target_path(target, path.as_str())
                .await
                .map_err(|source| ResolveError::Cache { work: format!("\"{path}\""), source })?
                .map(|(file, version)| (version, vec![file]))
                .ok_or_else(|| ResolveError::PathNotFound {
                    path: path.clone(),
                    target: target.to_string(),
                })
        },
    }
}
