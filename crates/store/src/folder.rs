//! The folder that holds the designs, one file each.

use crate::{error::StoreError, name::DesignName};
use serde::Serialize;
use std::{
    fs::{self, File, TryLockError},
    io::{self, Write},
    path::{Path, PathBuf},
    time::SystemTime,
};

/// A design in the list, without opening it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DesignInfo {
    pub name: DesignName,
    /// When the file last changed, in milliseconds since 1970.
    pub modified: u64,
}

/// The designs folder, held by this copy of Magenta until it is dropped.
#[derive(Debug)]
pub struct Folder {
    path: PathBuf,
    /// The system lets go of the lock when this file closes, even after a crash.
    _lock: File,
}

impl Folder {
    /// Opens the folder, and creates it the first time.
    ///
    /// # Errors
    /// Fails when another copy of Magenta has it open, or when it cannot be created.
    pub fn open(path: PathBuf) -> Result<Self, StoreError> {
        let doing = || format!("open the designs folder {}", path.display());
        fs::create_dir_all(&path).map_err(StoreError::io(doing()))?;
        let lock = File::options()
            .create(true)
            .write(true)
            .truncate(false)
            .open(path.join(".lock"));
        let lock = lock.map_err(StoreError::io(doing()))?;
        match lock.try_lock() {
            Ok(()) => Ok(Self { path, _lock: lock }),
            Err(TryLockError::WouldBlock) => Err(StoreError::AlreadyOpen),
            Err(TryLockError::Error(source)) => Err(StoreError::Io { doing: doing(), source }),
        }
    }

    pub(crate) fn path_of(&self, name: &DesignName) -> PathBuf {
        self.path.join(name.file_name())
    }

    /// Every design, the last changed first. Damaged ones too: they are only found out when opened.
    ///
    /// # Errors
    /// Fails when the folder itself cannot be read.
    pub fn list(&self) -> Result<Vec<DesignInfo>, StoreError> {
        let doing = || StoreError::io(format!("read the designs folder {}", self.path.display()));
        let mut designs = Vec::new();
        for entry in fs::read_dir(&self.path).map_err(doing())? {
            designs.extend(design_info(&entry.map_err(doing())?.path()));
        }
        designs.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
        Ok(designs)
    }
}

/// Nothing for a file that is not a design, or that went away while the list was made.
fn design_info(path: &Path) -> Option<DesignInfo> {
    let name = path.file_name()?.to_str()?.strip_suffix(".json")?;
    let name = DesignName::try_from(name.to_owned()).ok()?;
    let data = fs::metadata(path).ok().filter(fs::Metadata::is_file)?;
    let modified = data
        .modified()
        .ok()?
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default();
    Some(DesignInfo {
        name,
        modified: u64::try_from(modified.as_millis()).unwrap_or(u64::MAX),
    })
}

/// Replaces the file in one step. After a crash or on a full disk, the old file is still whole.
pub(crate) fn save(path: &Path, text: &str) -> Result<(), StoreError> {
    let failed = || StoreError::io(format!("save {}", path.display()));
    let (Some(folder), Some(file_name)) = (path.parent(), path.file_name()) else {
        return Err(failed()(io::ErrorKind::InvalidFilename.into()));
    };
    let temporary = folder.join(format!(".{}.tmp", file_name.display()));
    let write = || {
        let mut file = File::create(&temporary)?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        fs::rename(&temporary, path)?;
        // Without this, a power cut could undo the rename.
        File::open(folder)?.sync_all()
    };
    write().map_err(|error| {
        // Frees the space on a full disk. The first error is the one worth showing.
        let _ = fs::remove_file(&temporary);
        failed()(error)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_save_leaves_the_old_file_whole() {
        let folder = std::env::temp_dir().join(format!("magenta-test-{}-save", std::process::id()));
        fs::create_dir_all(folder.join(".Brand.json.tmp")).expect("a folder where the temporary file should go");
        let path = folder.join("Brand.json");
        fs::write(&path, "old").expect("writes");
        let error = save(&path, "new")
            .expect_err("cannot write the temporary file")
            .to_string();
        assert!(
            error.starts_with("Could not save ") && error.contains("Brand.json"),
            "{error}"
        );
        assert_eq!(fs::read_to_string(&path).expect("reads"), "old");

        fs::remove_dir(folder.join(".Brand.json.tmp")).expect("clears the way");
        save(&path, "new").expect("saves");
        assert_eq!(fs::read_to_string(&path).expect("reads"), "new");
        assert!(!folder.join(".Brand.json.tmp").exists());
        fs::remove_dir_all(folder).expect("cleans up");
    }
}
