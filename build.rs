use std::env;
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");

    if let Some(rustc) = run(&env::var("RUSTC").unwrap_or_else(|_| "rustc".into()), &["--version"]) {
        emit("RAWR_RUSTC", rustc.trim_start_matches("rustc "));
    }
    emit("RAWR_TARGET", &env::var("TARGET").unwrap_or_default());
    emit("RAWR_PROFILE", &env::var("PROFILE").unwrap_or_default());

    if !inside_own_repository() {
        return;
    }
    for name in ["HEAD", "index", "packed-refs", "refs"] {
        if let Some(path) = git(&["rev-parse", "--git-path", name])
            && Path::new(&path).exists()
        {
            println!("cargo:rerun-if-changed={path}");
        }
    }
    let describe = git(&["describe", "--tags", "--always", "--dirty"]);
    let commit = git(&["log", "-1", "--format=%H %h %cs"]);
    if let (Some(describe), Some(commit)) = (describe, commit)
        && let [full, short, date] = commit.split(' ').collect::<Vec<_>>()[..]
    {
        emit("RAWR_GIT_DESCRIBE", &describe);
        emit("RAWR_GIT_COMMIT", full);
        emit("RAWR_GIT_SHORT_COMMIT", short);
        emit("RAWR_GIT_COMMIT_DATE", date);
    }
}

fn inside_own_repository() -> bool {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_default());
    git(&["rev-parse", "--show-toplevel"])
        .and_then(|toplevel| Path::new(&toplevel).canonicalize().ok())
        .is_some_and(|toplevel| manifest_dir.canonicalize().is_ok_and(|dir| dir == toplevel))
}

fn git(args: &[&str]) -> Option<String> {
    run("git", args)
}

fn run(program: &str, args: &[&str]) -> Option<String> {
    let output = Command::new(program).args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_owned())
        .filter(|stdout| !stdout.is_empty())
}

fn emit(name: &str, value: &str) {
    println!("cargo:rustc-env={name}={value}");
}
