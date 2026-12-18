use crate::cli::Cli;
use crate::error::{Detailed, InvalidConfig, NoTarget, Result, chain, target_detail};
use miette::IntoDiagnostic;
use rawr_cache::{Database, Repository};
use rawr_compress::Compression;
use rawr_config::error::{ConstraintViolation, Error as ConfigError};
use rawr_config::{Config, Loader};
use rawr_library::Context as LibraryContext;
use rawr_output::{IntoLines, Line, Loudness, Output, PALETTE, Piece, Pipe};
use rawr_storage::BackendHandle;
use std::path::PathBuf;
use std::sync::Arc;

pub(crate) use rawr_app::BackendPurpose;

pub(crate) struct AppContext {
    pub config: Config,
    loaded_from: PathBuf,
    database: Database,
    pub cache: Repository,
    pub dry_run: bool,
    verbose: bool,
    pub output: Arc<dyn Output>,
}

impl AppContext {
    pub async fn build(cli: &Cli, output: Arc<dyn Output>) -> Result<(Self, Vec<ConstraintViolation>)> {
        if let Some(ref cwd) = cli.cwd {
            std::env::set_current_dir(cwd).into_diagnostic()?;
        }
        let (loaded_from, config, warnings) = match Config::load::<PathBuf>(cli.config.clone()) {
            Ok(loaded) => loaded,
            Err(ConfigError::Validation { errors }) => return Err(InvalidConfig::new(&errors).into()),
            Err(error) => return Err(error).into_diagnostic(),
        };
        let database = Database::connect(config.library.cache.relative()).await.into_diagnostic()?;
        let cache = Repository::new(database.pool().clone(), cli.dry_run);
        let ctx = Self {
            config,
            loaded_from,
            database,
            cache,
            dry_run: cli.dry_run,
            verbose: cli.verbose,
            output,
        };
        Ok((ctx, warnings))
    }

    pub async fn shutdown(&self) {
        self.database.close().await;
    }
}
impl AppContext {
    pub(crate) async fn get_backend_by_purpose(&self, purpose: BackendPurpose) -> Result<Option<BackendHandle>> {
        rawr_app::backend_by_purpose(&self.config, purpose, self.dry_run).await.map_err(|e| self.report(e))
    }

    pub(crate) async fn require_backend(&self, purpose: BackendPurpose) -> Result<BackendHandle> {
        let name = match purpose {
            BackendPurpose::Import => "import",
            BackendPurpose::Export => "export",
            BackendPurpose::Reads => "reads",
            BackendPurpose::Trash => "trash",
        };
        self.get_backend_by_purpose(purpose).await?.ok_or_else(|| NoTarget { purpose: name }.into())
    }

    pub(crate) async fn get_backend_by_name(&self, name: impl AsRef<str>) -> Result<BackendHandle> {
        rawr_app::backend_by_name(&self.config, name, self.dry_run).await.map_err(|e| self.report(e))
    }

    pub async fn get_library_context(
        &self,
        compression: impl Into<Option<Compression>>,
    ) -> Result<Arc<LibraryContext>> {
        Ok(Arc::new(
            rawr_app::library_context(&self.config, compression, self.dry_run).await.map_err(|e| self.report(e))?,
        ))
    }

    /// Converts an app error to a report. With `--verbose`, the report's help
    /// text holds the driver and root of the storage target that failed.
    fn report(&self, error: rawr_app::error::Error) -> miette::Report {
        let detail = if self.verbose {
            chain(&error)
                .filter_map(|e| match e.downcast_ref::<rawr_app::error::Error>()? {
                    rawr_app::error::Error::Backend { name, .. } => Some(target_detail(&self.config, name)),
                    _ => None,
                })
                .flatten()
                .collect()
        } else {
            Vec::new()
        };
        miette::Report::new(Detailed { error, detail })
    }

    /// Prints the driver and root of a storage target under a failed file.
    /// The lines are visible only with `--verbose`.
    pub(crate) fn print_target_detail(&self, target: &str) {
        for detail in target_detail(&self.config, target) {
            let line =
                Line::new([Piece::plain("    "), Piece::fixed(detail, &PALETTE.muted)]).with_volume(Loudness::Whisper);
            self.output.print_to(Pipe::Err, &line);
        }
    }
}

impl IntoLines for AppContext {
    fn to_lines(&self) -> Vec<Line<'_>> {
        let cache = self.config.library.cache.relative();
        let import_location = self
            .config
            .targets
            .get(&self.config.library.targets.import)
            // Safety: should already error at config stage if unset.
            .expect("Config requires import target to be defined");
        vec![
            Line::new([Piece::fixed(
                format!(
                    "Config file: {}",
                    self.loaded_from.canonicalize().unwrap_or_else(|_| self.loaded_from.clone()).display()
                ),
                &PALETTE.muted,
            )])
            .with_volume(Loudness::Whisper),
            Line::new([Piece::fixed(
                format!("Main library: {}", import_location),
                &PALETTE.muted,
            )]),
            Line::new([Piece::fixed(
                format!("Cache database: {}", cache.canonicalize().unwrap_or(cache).display()),
                &PALETTE.muted,
            )])
            .with_volume(Loudness::Whisper),
        ]
    }
}
