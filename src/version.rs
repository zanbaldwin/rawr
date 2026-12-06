use std::fmt::Write;
use std::sync::LazyLock;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const DESCRIBE: Option<&str> = option_env!("RAWR_GIT_DESCRIBE");
const COMMIT: Option<&str> = option_env!("RAWR_GIT_COMMIT");
const SHORT_COMMIT: Option<&str> = option_env!("RAWR_GIT_SHORT_COMMIT");
const COMMIT_DATE: Option<&str> = option_env!("RAWR_GIT_COMMIT_DATE");
const TARGET: &str = env!("RAWR_TARGET");
const PROFILE: &str = env!("RAWR_PROFILE");
const RUSTC: Option<&str> = option_env!("RAWR_RUSTC");

const FEATURES: [(&str, bool); 8] = [
    ("epub", cfg!(feature = "epub")),
    ("pdf", cfg!(feature = "pdf")),
    ("s3", cfg!(feature = "s3")),
    ("web", cfg!(feature = "web")),
    ("brotli", cfg!(feature = "brotli")),
    ("bzip3", cfg!(feature = "bzip3")),
    ("xz", cfg!(feature = "xz")),
    ("zstd", cfg!(feature = "zstd")),
];

pub(crate) static SHORT: LazyLock<String> = LazyLock::new(|| match (SHORT_COMMIT, COMMIT_DATE) {
    (Some(commit), Some(date)) => format!("{VERSION} ({commit}{} {date})", dirty_suffix()),
    _ => VERSION.to_owned(),
});

pub(crate) static LONG: LazyLock<String> = LazyLock::new(|| {
    let mut long = format!("{VERSION}\n");
    if let (Some(describe), Some(commit), Some(date)) = (DESCRIBE, COMMIT, COMMIT_DATE) {
        let _ = writeln!(long, "git:      {describe}");
        let _ = writeln!(long, "commit:   {commit} ({date})");
    }
    let _ = writeln!(long, "target:   {TARGET} ({PROFILE})");
    if let Some(rustc) = RUSTC {
        let _ = writeln!(long, "rustc:    {rustc}");
    }
    let features: Vec<String> =
        FEATURES.iter().map(|(name, enabled)| format!("{}{name}", if *enabled { '+' } else { '-' })).collect();
    let _ = write!(long, "features: {}", features.join(" "));
    long
});

fn dirty_suffix() -> &'static str {
    if DESCRIBE.is_some_and(|describe| describe.ends_with("-dirty")) { "-dirty" } else { "" }
}
