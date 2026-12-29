//! The folder that holds the designs, one file each.

use crate::{error::StoreError, name::DesignName};
use serde::Serialize;
use std::{
    env,
    ffi::OsString,
    fs::{self, File, TryLockError},
    io::{self, Write},
    os::unix::fs::MetadataExt,
    path::{self, Component, Path, PathBuf},
    time::SystemTime,
};

/// Hidden, and so never listed as a design.
const LOCK: &str = ".lock";

/// Holds the small pictures of the designs. Hidden, because they can all be drawn again.
const PREVIEWS: &str = ".previews";

/// The latest date JavaScript can show. It throws an error for a later one.
const LAST_DATE: u128 = 8_640_000_000_000_000;

/// A design in the list, without opening it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DesignInfo {
    pub name: DesignName,
    /// When the file last changed, in milliseconds since 1970.
    pub modified: u64,
    pub preview: Preview,
}

/// The small picture of a design in the list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Preview {
    None,
    /// The design has changed since it was drawn.
    Old,
    New,
}

/// `~/Magenta`, or the folder in `MAGENTA_DIR`, for trying things out without touching real designs.
///
/// # Errors
/// When the system does not say where the user's files are.
pub fn designs_folder() -> Result<PathBuf, StoreError> {
    choose_folder(env::var_os("MAGENTA_DIR"), env::home_dir())
}

fn choose_folder(chosen: Option<OsString>, home: Option<PathBuf>) -> Result<PathBuf, StoreError> {
    let folder = match (chosen.filter(|folder| !folder.is_empty()), home) {
        (Some(chosen), _) => Ok(PathBuf::from(chosen)),
        (None, Some(home)) if !home.as_os_str().is_empty() => Ok(home.join("Magenta")),
        (None, _) => Err(io::Error::new(io::ErrorKind::NotFound, "HOME is not set")),
    };
    // The app and `magenta-mcp` can be started in different places.
    folder
        .and_then(path::absolute)
        .map(|folder| without_up(&folder))
        .map_err(StoreError::io("find the designs folder"))
}

/// The same folder without `..` in its path. Flatpak refuses to share one with it, and in its sandbox the folder before
/// the `..` may be missing.
fn without_up(folder: &Path) -> PathBuf {
    let mut clean = PathBuf::new();
    for part in folder.components() {
        if part == Component::ParentDir {
            // From a link, the way up starts where it leads.
            clean = fs::canonicalize(&clean).unwrap_or(clean);
            clean.pop();
        } else {
            clean.push(part);
        }
    }
    clean
}

/// Whether the sandbox of a Flatpak keeps this folder only until Magenta closes. Then it could be made and written to,
/// and everything in it would be lost.
fn is_passing(folder: &Path) -> bool {
    // Not `FLATPAK_ID`, which programs outside can inherit.
    if !Path::new("/.flatpak-info").exists() {
        return false;
    }
    // Everything in there that comes from outside is on a disk of its own, except for `/tmp`. That one is with the
    // files of running programs.
    let running = env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).unwrap_or_default();
    is_on(folder, &[Path::new("/"), &running])
}

/// Whether a folder is on the same disk as one of these places, or will be once it is made.
fn is_on(folder: &Path, places: &[&Path]) -> bool {
    let disk = |path: &Path| fs::metadata(path).ok().map(|data| data.dev());
    let Some(own) = folder.ancestors().find_map(disk) else {
        return false;
    };
    places.iter().any(|place| disk(place) == Some(own))
}

/// The designs folder, held by this copy of Magenta until it is dropped.
#[derive(Debug)]
pub struct Folder {
    path: PathBuf,
    /// The system lets go of the lock when this file closes, even after a crash.
    lock: File,
}

impl Folder {
    /// Opens the folder, and creates it the first time.
    ///
    /// # Errors
    /// Fails when another copy of Magenta has it open, when it cannot be created, or when it would be gone after closing.
    pub fn open(path: PathBuf) -> Result<Self, StoreError> {
        if is_passing(&path) {
            return Err(StoreError::NotShared(path));
        }
        let doing = || format!("open the designs folder {}", path.display());
        fs::create_dir_all(&path).map_err(StoreError::io(doing()))?;
        let lock = File::options()
            .create(true)
            .write(true)
            .truncate(false)
            .open(path.join(LOCK));
        let lock = lock.map_err(StoreError::io(doing()))?;
        match lock.try_lock() {
            Ok(()) => Ok(Self { path, lock }),
            Err(TryLockError::WouldBlock) => Err(StoreError::AlreadyOpen),
            Err(TryLockError::Error(source)) => Err(StoreError::Io { doing: doing(), source }),
        }
    }

    /// False once the folder or its lock file was moved or deleted. Then another copy of Magenta could take it.
    pub fn is_current(&self) -> bool {
        let same = |held: fs::Metadata, now: fs::Metadata| (held.dev(), held.ino()) == (now.dev(), now.ino());
        match (self.lock.metadata(), fs::metadata(self.path.join(LOCK))) {
            (Ok(held), Ok(now)) => same(held, now),
            _ => false,
        }
    }

    pub(crate) fn path_of(&self, name: &DesignName) -> PathBuf {
        self.path.join(name.file_name())
    }

    pub(crate) fn previews(&self) -> PathBuf {
        self.path.join(PREVIEWS)
    }

    pub(crate) fn preview_of(&self, name: &DesignName) -> PathBuf {
        self.previews().join(format!("{name}.png"))
    }

    /// Every design, the last changed first. Damaged ones too: they are only found out when opened.
    ///
    /// # Errors
    /// Fails when the folder itself cannot be read.
    pub fn list(&self) -> Result<Vec<DesignInfo>, StoreError> {
        let doing = || StoreError::io(format!("read the designs folder {}", self.path.display()));
        let mut designs = Vec::new();
        for entry in fs::read_dir(&self.path).map_err(doing())? {
            designs.extend(self.design_info(&entry.map_err(doing())?.path()));
        }
        designs.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
        Ok(designs)
    }

    /// Nothing for a file that is not a design, or that went away while the list was made.
    fn design_info(&self, path: &Path) -> Option<DesignInfo> {
        let name = path.file_name()?.to_str()?.strip_suffix(".json")?;
        let name = DesignName::try_from(name.to_owned()).ok()?;
        let data = fs::metadata(path).ok().filter(fs::Metadata::is_file)?;
        let modified = data.modified().ok()?;
        // See `save_preview`.
        let preview = match fs::metadata(self.preview_of(&name)).and_then(|data| data.modified()) {
            Ok(drawn) if drawn == modified => Preview::New,
            Ok(_) => Preview::Old,
            Err(_) => Preview::None,
        };
        let modified = modified.duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default();
        Some(DesignInfo {
            name,
            modified: modified.as_millis().min(LAST_DATE) as u64,
            preview,
        })
    }
}

/// Replaces the file in one step. After a crash or on a full disk, the old file is still whole.
/// `check` runs when only the swap is left, and can still refuse it.
///
/// # Errors
/// Then the file has not changed.
pub(crate) fn save(
    path: &Path,
    bytes: impl AsRef<[u8]>,
    check: impl FnOnce() -> Result<(), StoreError>,
) -> Result<(), StoreError> {
    let failed = || StoreError::io(format!("save {}", path.display()));
    // The new file takes the place of the old one, so it also needs its permissions.
    let permissions = fs::metadata(path).ok().map(|old| old.permissions());
    if permissions.as_ref().is_some_and(fs::Permissions::readonly) {
        return Err(failed()(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "the file is read-only",
        )));
    }
    let temporary = Temporary::write(path, bytes.as_ref(), permissions).map_err(failed())?;
    check()?;
    fs::rename(&temporary.0, path).map_err(failed())?;
    flush_folder(path);
    Ok(())
}

/// Saves something that the user exports, where they want it. What was there is replaced.
///
/// # Errors
/// Then the file has not changed.
pub fn save_export(path: &Path, bytes: &[u8]) -> Result<(), StoreError> {
    save(path, bytes, || Ok(()))
}

/// Makes a new file in one step: it is either whole or not there.
///
/// # Errors
/// Fails with `AlreadyExists` when the name is taken, also by a link that leads nowhere.
pub(crate) fn save_new(path: &Path, text: &str) -> io::Result<()> {
    let temporary = Temporary::write(path, text.as_bytes(), None)?;
    temporary.link(path)
}

/// New text or a picture, on the disk under a hidden name. Removed when dropped, which also frees the space on a full disk.
pub(crate) struct Temporary(PathBuf);

impl Temporary {
    pub(crate) fn write(path: &Path, bytes: &[u8], permissions: Option<fs::Permissions>) -> io::Result<Self> {
        let name = path.file_name().ok_or(io::ErrorKind::InvalidFilename)?;
        let temporary = Self(path.with_file_name(format!(".{}.tmp", name.display())));
        // Always a new file. One left by a crash can be the design itself under a second name: see `save_new`.
        match fs::remove_file(&temporary.0) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
        let mut file = File::create_new(&temporary.0)?;
        if let Some(permissions) = permissions {
            file.set_permissions(permissions)?;
        }
        file.write_all(bytes)?;
        file.sync_all()?;
        Ok(temporary)
    }

    pub(crate) fn path(&self) -> &Path {
        &self.0
    }

    /// Gives the file its name, if nothing has that name yet.
    pub(crate) fn link(&self, path: &Path) -> io::Result<()> {
        move_new(&self.0, path)
    }
}

/// Gives a file another name in the same folder, if nothing has that name yet.
///
/// # Errors
/// Fails with `AlreadyExists` when the name is taken, also by a link that leads nowhere.
pub(crate) fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    // Unlike a rename, a second name for the same file never replaces anything.
    match fs::hard_link(from, to) {
        Err(error) if error.kind() != io::ErrorKind::AlreadyExists => {
            // Some file systems, such as those on USB sticks, have no second names. Looking first is the best left.
            if fs::symlink_metadata(to).is_ok() {
                return Err(io::ErrorKind::AlreadyExists.into());
            }
            fs::rename(from, to)?;
        }
        linked => linked?,
    }
    // Before the flush, so that a power cut later does not bring the old name back.
    let _ = fs::remove_file(from);
    flush_folder(to);
    Ok(())
}

impl Drop for Temporary {
    fn drop(&mut self) {
        // Already gone after a rename.
        let _ = fs::remove_file(&self.0);
    }
}

/// Without this, a power cut could undo the last step. The file is saved by now, so failing here is not an error.
fn flush_folder(path: &Path) {
    let _ = path
        .parent()
        .map(|folder| File::open(folder).and_then(|folder| folder.sync_all()));
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs::Permissions, os::unix::fs::PermissionsExt};

    #[test]
    fn designs_are_in_the_home_folder_or_the_one_chosen() {
        let choose = |chosen: &str, home: Option<&str>| choose_folder(Some(chosen.into()), home.map(PathBuf::from));
        let home = Some("/home/me");
        assert_eq!(
            choose_folder(None, home.map(PathBuf::from)).expect("home"),
            Path::new("/home/me/Magenta")
        );
        assert_eq!(choose("", home).expect("home"), Path::new("/home/me/Magenta"));
        assert_eq!(choose("/tmp/try", None).expect("chosen"), Path::new("/tmp/try"));
        let here = env::current_dir().expect("is somewhere");
        assert_eq!(choose("try", home).expect("chosen"), here.join("try"));
        assert!(choose("", None).expect_err("nowhere").to_string().contains("HOME"));
    }

    /// Flatpak refuses to share a path with `..`, and in its sandbox the folder before that may be missing.
    #[test]
    fn a_folder_is_named_without_going_back_up() {
        let choose = |chosen: &Path| choose_folder(Some(chosen.into()), None).expect("chosen");
        assert_eq!(
            choose(Path::new("/nowhere/work/../designs")),
            Path::new("/nowhere/designs")
        );
        assert_eq!(choose(Path::new("/../designs")), Path::new("/designs"));

        // The way back up from a link starts where it leads.
        let folder = scratch("back-up");
        fs::create_dir_all(folder.join("far/away")).expect("creates");
        std::os::unix::fs::symlink(folder.join("far/away"), folder.join("link")).expect("links");
        let real = fs::canonicalize(&folder).expect("is there");
        assert_eq!(choose(&folder.join("link/../designs")), real.join("far/designs"));
        assert_eq!(
            choose(&folder.join("link/designs")),
            folder.join("link/designs"),
            "as it was given"
        );
        fs::remove_dir_all(folder).expect("cleans up");
    }

    /// The sandbox of a Flatpak has disks of its own, and a folder that is not shared can only be made on one of those.
    #[test]
    fn a_folder_on_a_passing_disk_is_found_also_before_it_is_there() {
        let folder = scratch("passing");
        let (own, elsewhere) = (folder.as_path(), Path::new("/proc"));
        assert!(is_on(&folder, &[elsewhere, own]));
        assert!(is_on(&folder.join("work/designs"), &[own]), "not there yet");
        assert!(!is_on(&folder.join("work/designs"), &[elsewhere]));
        assert!(!is_on(&folder, &[Path::new("/nowhere")]), "a disk that is not there");
        fs::remove_dir_all(folder).expect("cleans up");
    }

    #[test]
    fn a_folder_that_is_not_shared_says_how_to_share_it() {
        let error = StoreError::NotShared("/home/me/my designs".into()).to_string();
        assert!(
            error.contains("--filesystem=\"/home/me/my designs:create\" io.github.rahulgope45.Magenta"),
            "{error}"
        );
        // Flatpak takes what follows a colon for an option, and would share "/home/me/a".
        let error = StoreError::NotShared("/home/me/a:b".into()).to_string();
        assert!(error.contains("keep designs in /home/me/a:b,"), "{error}");
        assert!(error.contains(r#"--filesystem="/home/me/a\:b:create""#), "{error}");
    }

    #[test]
    fn a_failed_save_leaves_the_old_file_whole() {
        let folder = std::env::temp_dir().join(format!("magenta-test-{}-save", std::process::id()));
        fs::create_dir_all(folder.join(".Brand.json.tmp")).expect("a folder where the temporary file should go");
        let path = folder.join("Brand.json");
        fs::write(&path, "old").expect("writes");
        let error = save(&path, "new", || Ok(()))
            .expect_err("cannot write the temporary file")
            .to_string();
        assert!(
            error.starts_with("Could not save ") && error.contains("Brand.json"),
            "{error}"
        );
        assert_eq!(fs::read_to_string(&path).expect("reads"), "old");

        fs::remove_dir(folder.join(".Brand.json.tmp")).expect("clears the way");
        save(&path, "new", || Ok(())).expect("saves");
        assert_eq!(fs::read_to_string(&path).expect("reads"), "new");
        assert!(!folder.join(".Brand.json.tmp").exists());
        fs::remove_dir_all(folder).expect("cleans up");
    }

    /// A folder of its own for one test.
    fn scratch(test: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("magenta-test-{}-{test}", std::process::id()));
        fs::create_dir_all(&folder).expect("creates");
        folder
    }

    /// The new file is in place by then, so an error would say something false.
    #[test]
    fn a_folder_that_cannot_be_flushed_is_not_a_failed_save() {
        let folder = scratch("flush");
        let path = folder.join("Brand.json");
        fs::write(&path, "old").expect("writes");
        fs::set_permissions(&folder, Permissions::from_mode(0o300)).expect("files can be written, not listed");
        let saved = save(&path, "new", || Ok(()));
        fs::set_permissions(&folder, Permissions::from_mode(0o700)).expect("restores");
        assert_eq!(fs::read_to_string(&path).expect("reads"), "new");
        saved.expect("the file is saved");
        fs::remove_dir_all(folder).expect("cleans up");
    }

    #[test]
    fn saving_keeps_the_permissions_and_refuses_a_read_only_file() {
        let folder = scratch("permissions");
        let path = folder.join("Brand.json");
        fs::write(&path, "old").expect("writes");
        fs::set_permissions(&path, Permissions::from_mode(0o600)).expect("private");
        save(&path, "new", || Ok(())).expect("saves");
        assert_eq!(fs::metadata(&path).expect("exists").permissions().mode() & 0o777, 0o600);

        fs::set_permissions(&path, Permissions::from_mode(0o444)).expect("read only");
        assert!(save(&path, "newer", || Ok(())).is_err());
        assert_eq!(fs::read_to_string(&path).expect("reads"), "new");
        fs::remove_dir_all(folder).expect("cleans up");
    }

    /// A crash while a design is made can leave its hidden name behind, for the same file as the design.
    #[test]
    fn a_name_left_by_a_crash_is_never_written_through() {
        let folder = scratch("leftover");
        let path = folder.join("Brand.json");
        save_new(&path, "old").expect("creates");
        fs::hard_link(&path, folder.join(".Brand.json.tmp")).expect("as after a crash");
        save(&path, "new", || {
            assert_eq!(fs::read_to_string(&path).expect("reads"), "old", "whole until the swap");
            Ok(())
        })
        .expect("saves");
        assert_eq!(fs::read_to_string(&path).expect("reads"), "new");
        assert!(!folder.join(".Brand.json.tmp").exists());
        fs::remove_dir_all(folder).expect("cleans up");
    }

    /// Another program can write while the new text goes to the disk, which takes time.
    #[test]
    fn the_last_check_comes_when_only_the_swap_is_left() {
        let folder = scratch("check");
        let (path, temporary) = (folder.join("Brand.json"), folder.join(".Brand.json.tmp"));
        fs::write(&path, "old").expect("writes");
        let refused = save(&path, "new", || {
            assert_eq!(fs::read_to_string(&temporary).expect("already written"), "new");
            fs::write(&path, "from outside").expect("writes");
            Err(StoreError::AlreadyOpen)
        });
        assert!(
            matches!(refused, Err(StoreError::AlreadyOpen)),
            "gives the reason of the check"
        );
        assert_eq!(fs::read_to_string(&path).expect("reads"), "from outside");
        assert!(!temporary.exists());
        fs::remove_dir_all(folder).expect("cleans up");
    }
}
