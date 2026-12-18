//! Application Wiring Error Types
//!
//! See `docs/ERRORS.md` for the conventions.

/// Result type alias for wiring operations.
pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// The named target has no entry in the config's `targets` map.
    #[error("storage target `{0}` is not defined under `targets` in your config")]
    UnknownTarget(String),
    /// The target is configured, but this binary was compiled without the
    /// feature needed to talk to it.
    #[error("target `{target}` needs the `{feature}` feature; recompile with `--features {feature}`")]
    UnavailableBackend { target: String, feature: &'static str },
    /// The backend exists in config but could not be opened.
    #[error("storage backend `{name}` could not be opened")]
    Backend {
        name: String,
        #[source]
        source: rawr_storage::error::Error,
    },
    /// A `library.path_templates` entry failed to compile.
    #[error("`library.path_templates` could not be compiled")]
    Template(#[from] rawr_library::error::TemplateError),
    /// A `library.styles` entry failed to load.
    #[cfg(feature = "render")]
    #[error("a stylesheet in `library.styles` could not be loaded")]
    Style(#[from] rawr_render::error::Error),
}
