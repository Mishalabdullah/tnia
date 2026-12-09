//! Finding native provider executables.
//!
//! [`resolve`] accepts either an explicitly configured absolute path or a bare
//! executable name. Bare names are looked up in the process `PATH` first, then
//! in the common per-user and Homebrew install directories. This module never
//! invokes a shell and never reads credentials.

use std::collections::HashSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

/// Resolves a provider executable.
///
/// When `configured` is present it must be an absolute path to an executable
/// file and no lookup is performed. Otherwise `binary` must be a bare file
/// name; it is searched for in the process `PATH`, followed by
/// `~/.local/bin`, `~/.opencode/bin`, `~/.cargo/bin`, `~/bin`,
/// `/opt/homebrew/bin`, and `/usr/local/bin` on macOS and Linux.
///
/// Relative and empty `PATH` entries are ignored. On Windows only native
/// executables are accepted; `.cmd`, `.bat`, and `.ps1` shims are reported as
/// unsupported because running them requires a shell.
pub fn resolve(binary: &str, configured: Option<&str>) -> Result<PathBuf, String> {
    validate_binary_name(binary)?;

    if let Some(configured) = configured.map(str::trim).filter(|path| !path.is_empty()) {
        return resolve_configured(binary, configured);
    }

    let names = candidate_names(binary);
    find_in(binary, &names, &search_dirs())
}

pub fn command(path: &Path) -> Command {
    let mut command = Command::new(path);
    // A desktop launch may not inherit the interactive shell's PATH. CLI shims
    // and their tools should also see the standard user install directories.
    if let Ok(path) = env::join_paths(search_dirs()) {
        command.env("PATH", path);
    }
    command
}

/// A file name to try inside one search directory.
struct CandidateName {
    file: String,
    /// A Windows command or script shim that must not be executed directly.
    shim: bool,
}

fn resolve_configured(binary: &str, configured: &str) -> Result<PathBuf, String> {
    let path = Path::new(configured);

    if !path.is_absolute() {
        return Err(format!(
            "configured path for `{binary}` must be absolute: `{configured}`"
        ));
    }

    if is_windows_script(path) {
        return Err(format!(
            "configured path for `{binary}` is a Windows command or script shim, which is not \
             supported because it requires a shell: `{}`",
            path.display()
        ));
    }

    let metadata = fs::metadata(path).map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            format!(
                "configured executable for `{binary}` does not exist: `{}`",
                path.display()
            )
        } else {
            format!(
                "cannot inspect configured executable for `{binary}` at `{}`: {error}",
                path.display()
            )
        }
    })?;

    if !metadata.is_file() {
        return Err(format!(
            "configured path for `{binary}` is not a file: `{}`",
            path.display()
        ));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;

        if metadata.permissions().mode() & 0o111 == 0 {
            return Err(format!(
                "configured executable for `{binary}` is not executable: `{}`",
                path.display()
            ));
        }
    }

    Ok(path.to_path_buf())
}

fn find_in(binary: &str, names: &[CandidateName], dirs: &[PathBuf]) -> Result<PathBuf, String> {
    let mut shim = None;

    for dir in dirs {
        for name in names {
            let candidate = dir.join(&name.file);

            if name.shim {
                if is_file(&candidate) {
                    shim = Some(candidate);
                }
                continue;
            }

            if is_executable_file(&candidate) {
                return Ok(candidate);
            }
        }
    }

    if let Some(shim) = shim {
        return Err(format!(
            "found `{}`, but Windows command and script shims (.cmd, .bat, .ps1) are not \
             supported without a shell; install or configure a native .exe instead",
            shim.display()
        ));
    }

    Err(format!(
        "could not find executable `{binary}` in PATH or the common install directories"
    ))
}

fn validate_binary_name(binary: &str) -> Result<(), String> {
    if binary.trim().is_empty() {
        return Err("provider binary name must not be empty".to_owned());
    }

    if binary == "." || binary == ".." || binary.contains('/') || binary.contains('\\') {
        return Err(bare_name_error(binary));
    }

    #[cfg(windows)]
    {
        if binary.contains(':') {
            return Err(bare_name_error(binary));
        }
    }

    Ok(())
}

fn bare_name_error(binary: &str) -> String {
    format!(
        "`{binary}` must be a bare executable name; configure a full path instead of passing a path as the binary name"
    )
}

fn search_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let mut seen = HashSet::new();

    if let Some(path) = env::var_os("PATH") {
        for dir in env::split_paths(&path) {
            push_dir(&mut dirs, &mut seen, dir);
        }
    }

    #[cfg(not(windows))]
    {
        if let Some(home) = home_dir() {
            for suffix in [".local/bin", ".opencode/bin", ".cargo/bin", "bin"] {
                push_dir(&mut dirs, &mut seen, home.join(suffix));
            }
        }

        for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
            push_dir(&mut dirs, &mut seen, PathBuf::from(dir));
        }
    }

    dirs
}

fn push_dir(dirs: &mut Vec<PathBuf>, seen: &mut HashSet<PathBuf>, dir: PathBuf) {
    if dir.as_os_str().is_empty() || !dir.is_absolute() {
        return;
    }

    if seen.insert(dir.clone()) {
        dirs.push(dir);
    }
}

fn home_dir() -> Option<PathBuf> {
    let home = env::var_os("HOME")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .filter(|path| path.is_absolute());

    if home.is_some() {
        return home;
    }

    #[cfg(windows)]
    {
        env::var_os("USERPROFILE")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    }

    #[cfg(not(windows))]
    {
        None
    }
}

fn candidate_names(binary: &str) -> Vec<CandidateName> {
    #[cfg(windows)]
    {
        let extension = Path::new(binary)
            .extension()
            .and_then(|extension| extension.to_str())
            .map(str::to_ascii_lowercase);

        if let Some(extension) = extension {
            return vec![CandidateName {
                file: binary.to_owned(),
                shim: matches!(extension.as_str(), "cmd" | "bat" | "ps1"),
            }];
        }

        return vec![
            CandidateName {
                file: format!("{binary}.exe"),
                shim: false,
            },
            CandidateName {
                file: binary.to_owned(),
                shim: false,
            },
            CandidateName {
                file: format!("{binary}.cmd"),
                shim: true,
            },
            CandidateName {
                file: format!("{binary}.bat"),
                shim: true,
            },
        ];
    }

    #[cfg(not(windows))]
    {
        vec![CandidateName {
            file: binary.to_owned(),
            shim: false,
        }]
    }
}

fn is_file(path: &Path) -> bool {
    fs::metadata(path)
        .map(|metadata| metadata.is_file())
        .unwrap_or(false)
}

#[cfg(unix)]
fn is_executable_file(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;

    fs::metadata(path)
        .map(|metadata| metadata.is_file() && metadata.permissions().mode() & 0o111 != 0)
        .unwrap_or(false)
}

#[cfg(not(unix))]
fn is_executable_file(path: &Path) -> bool {
    is_file(path)
}

#[cfg(windows)]
fn is_windows_script(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .map(str::to_ascii_lowercase)
        .is_some_and(|extension| matches!(extension.as_str(), "cmd" | "bat" | "ps1"))
}

#[cfg(not(windows))]
fn is_windows_script(_path: &Path) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    static NEXT_DIR: AtomicU32 = AtomicU32::new(0);

    fn temp_dir() -> PathBuf {
        let dir = env::temp_dir().join(format!(
            "tnia-discovery-test-{}-{}",
            std::process::id(),
            NEXT_DIR.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_file(path: &Path, executable: bool) {
        fs::write(path, b"#!/bin/sh\nexit 0\n").unwrap();

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;

            let mode = if executable { 0o755 } else { 0o644 };
            fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
        }

        #[cfg(not(unix))]
        let _ = executable;
    }

    fn native_file_name(binary: &str) -> String {
        candidate_names(binary)
            .into_iter()
            .find(|name| !name.shim)
            .unwrap()
            .file
    }

    #[test]
    fn rejects_bare_name_with_separator() {
        let error = resolve("bin/tool", None).unwrap_err();
        assert!(error.contains("bare executable name"));
    }

    #[test]
    fn rejects_relative_configured_path() {
        let error = resolve("tool", Some("bin/tool")).unwrap_err();
        assert!(error.contains("must be absolute"));
    }

    #[test]
    fn rejects_missing_configured_path() {
        let dir = temp_dir();
        let path = dir.join("missing");
        let error = resolve("tool", path.to_str()).unwrap_err();
        assert!(error.contains("does not exist"));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn returns_executable_configured_path() {
        let dir = temp_dir();
        let path = dir.join(native_file_name("tool"));
        write_file(&path, true);

        let resolved = resolve("tool", path.to_str()).unwrap();
        assert_eq!(resolved, path);

        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn rejects_non_executable_configured_path() {
        let dir = temp_dir();
        let path = dir.join("tool");
        write_file(&path, false);

        let error = resolve("tool", path.to_str()).unwrap_err();
        assert!(error.contains("not executable"));

        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn finds_file_in_search_directory() {
        let dir = temp_dir();
        let path = dir.join(native_file_name("tool"));
        write_file(&path, true);

        let names = candidate_names("tool");
        let resolved = find_in("tool", &names, std::slice::from_ref(&dir)).unwrap();
        assert_eq!(resolved, path);

        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn skips_non_executable_file_in_search_directory() {
        let first = temp_dir();
        let second = temp_dir();
        write_file(&first.join("tool"), false);
        let expected = second.join("tool");
        write_file(&expected, true);

        let names = candidate_names("tool");
        let dirs = vec![first.clone(), second.clone()];
        let resolved = find_in("tool", &names, &dirs).unwrap();
        assert_eq!(resolved, expected);

        fs::remove_dir_all(first).unwrap();
        fs::remove_dir_all(second).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn rejects_cmd_shim_found_in_search_directory() {
        let dir = temp_dir();
        write_file(&dir.join("tool.cmd"), true);

        let names = candidate_names("tool");
        let error = find_in("tool", &names, std::slice::from_ref(&dir)).unwrap_err();
        assert!(error.contains("not supported"));

        fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn rejects_configured_cmd_shim() {
        let dir = temp_dir();
        let path = dir.join("tool.cmd");
        write_file(&path, true);

        let error = resolve("tool", path.to_str()).unwrap_err();
        assert!(error.contains("not supported"));

        fs::remove_dir_all(dir).unwrap();
    }
}
