//! Gives memory for photos back to the system once it is free.

use std::{
    env,
    ffi::{OsStr, OsString},
    os::unix::process::CommandExt,
    path::Path,
    process::Command,
};

/// From this size on, glibc takes memory straight from the system, and returns it when it is free. Without this
/// setting it raises the size after the first large photo, and then keeps 20 to 60 MB of them.
const SETTING: &str = "MALLOC_MMAP_THRESHOLD_";

/// The size it starts with, in bytes.
const SIZE: &str = "131072";

/// Starts the app once more in place of itself, with the setting: glibc reads it only when a program starts. It takes a
/// few milliseconds, before there is a window.
pub fn keep_low() {
    let Ok(app) = env::current_exe() else { return };
    if let Some(mut again) = again(&app, env::args_os(), env::var_os(SETTING).as_deref()) {
        // It only comes back when it did not work. Then the app runs as it is.
        let _ = again.exec();
    }
}

/// None once there is a setting, which can also be the user's own.
fn again(app: &Path, mut args: impl Iterator<Item = OsString>, setting: Option<&OsStr>) -> Option<Command> {
    if setting.is_some() {
        return None;
    }
    let mut again = Command::new(app);
    if let Some(name) = args.next() {
        again.arg0(name);
    }
    again.args(args).env(SETTING, SIZE);
    Some(again)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_app_starts_again_only_once_and_with_the_same_arguments() {
        let args = || ["magenta", "--one", "two"].map(OsString::from).into_iter();
        let first = again(Path::new("/bin/magenta"), args(), None).expect("starts again");
        assert_eq!(first.get_program(), "/bin/magenta");
        assert_eq!(first.get_args().collect::<Vec<_>>(), ["--one", "two"]);
        let (name, size) = first.get_envs().next().expect("a setting");
        assert_eq!((name, size), (OsStr::new(SETTING), Some(OsStr::new(SIZE))));
        assert!(again(Path::new("/bin/magenta"), args(), size).is_none());
    }
}
