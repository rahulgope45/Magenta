//! The pictures that designs show. The originals are never changed, and nothing here is ever deleted:
//! undo and other designs may need it.

use crate::{
    error::StoreError,
    folder::{Temporary, save},
};
use magenta_core::is_picture_name;
use std::{
    fs, io,
    io::Read,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard, PoisonError},
};

const MAX_BYTES: u64 = 50 * 1024 * 1024;

/// In bytes. Leaves room for a number and the end of a file name.
const LONGEST_NAME: usize = 200;

/// The folder with the originals, and one in it with small copies that can be made again.
#[derive(Debug)]
pub struct Pictures {
    folder: PathBuf,
    /// One at a time: two could get the same name, and each needs much memory while it is made smaller.
    turn: Mutex<()>,
}

impl Pictures {
    /// In the designs folder. Nothing is made there before the first picture.
    pub fn new(designs: &Path) -> Self {
        Self {
            folder: designs.join("pictures"),
            turn: Mutex::new(()),
        }
    }

    /// Keeps a picture and gives back its name, which is that of the same picture if it was already here.
    /// `shrink` makes the small copy of a file, or says why it cannot be read.
    ///
    /// # Errors
    /// When it is not a picture, or cannot be saved. Then nothing is kept.
    pub fn keep(
        &self,
        name: &str,
        bytes: &[u8],
        shrink: impl FnOnce(&Path) -> Result<Vec<u8>, String>,
    ) -> Result<String, StoreError> {
        let kind = kind(bytes)
            .ok_or_else(|| StoreError::Picture(format!("\"{name}\" is not a JPEG, PNG or WebP picture.")))?;
        if bytes.len() as u64 > MAX_BYTES {
            return Err(too_large(name));
        }
        let failed = || StoreError::io(format!("keep \"{name}\""));
        let _turn = self.wait();
        fs::create_dir_all(&self.folder).map_err(failed())?;
        if let Some(same) = self.same(bytes).map_err(failed())? {
            return Ok(same);
        }
        let new = Temporary::write(&self.folder.join("new"), bytes, None).map_err(failed())?;
        let small = shrink(new.path()).map_err(|reason| unreadable(name, &reason))?;
        let stem = stem(name);
        let mut number = 1;
        let kept = loop {
            let kept = match number {
                1 => format!("{stem}.{kind}"),
                _ => format!("{stem} {number}.{kind}"),
            };
            match new.link(&self.folder.join(&kept)) {
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => number += 1,
                linked => {
                    linked.map_err(failed())?;
                    break kept;
                }
            }
        };
        // It is made again when it is needed, so failing here is not an error.
        let _ = self.save_small(&kept, &small);
        Ok(kept)
    }

    /// The copy for the canvas. `shrink` makes it if it is gone.
    ///
    /// # Errors
    /// When there is no such picture, or it cannot be read.
    pub fn small(
        &self,
        name: &str,
        shrink: impl FnOnce(&Path) -> Result<Vec<u8>, String>,
    ) -> Result<Vec<u8>, StoreError> {
        if !is_picture_name(name) {
            return Err(StoreError::Picture(format!("\"{name}\" is not the name of a picture.")));
        }
        let path = self.folder.join("small").join(name);
        if let Ok(small) = fs::read(&path) {
            return Ok(small);
        }
        let _turn = self.wait();
        // Someone else may have made it meanwhile.
        if let Ok(small) = fs::read(&path) {
            return Ok(small);
        }
        let original = self.folder.join(name);
        if !original.is_file() {
            return Err(StoreError::Picture(format!("There is no picture called \"{name}\".")));
        }
        let small = shrink(&original).map_err(|reason| unreadable(name, &reason))?;
        // On a full disk, it can still be shown.
        let _ = self.save_small(name, &small);
        Ok(small)
    }

    /// True when a design can use this name.
    pub fn has(&self, name: &str) -> bool {
        is_picture_name(name) && self.folder.join(name).is_file()
    }

    fn save_small(&self, name: &str, small: &[u8]) -> Result<(), StoreError> {
        let folder = self.folder.join("small");
        fs::create_dir_all(&folder).map_err(StoreError::io("make the folder for small pictures"))?;
        save(&folder.join(name), small, || Ok(()))
    }

    /// The name of a picture with exactly these bytes.
    fn same(&self, bytes: &[u8]) -> io::Result<Option<String>> {
        for entry in fs::read_dir(&self.folder)? {
            let entry = entry?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let same_length = entry
                .metadata()
                .is_ok_and(|data| data.is_file() && data.len() == bytes.len() as u64);
            if same_length && is_picture_name(&name) && fs::read(entry.path()).is_ok_and(|other| other == bytes) {
                return Ok(Some(name));
            }
        }
        Ok(None)
    }

    /// Nothing is left half done by a panic: a file gets its name when it is whole.
    fn wait(&self) -> MutexGuard<'_, ()> {
        self.turn.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Reads a file from anywhere on this computer, to keep it.
///
/// # Errors
/// When it cannot be read, is not a file, or is too large.
pub fn read_picture(path: &Path) -> Result<Vec<u8>, StoreError> {
    let failed = || StoreError::io(format!("read \"{}\"", path.display()));
    // Asked before it is opened, because opening a pipe waits until something writes to it.
    if !fs::metadata(path).map_err(failed())?.is_file() {
        return Err(StoreError::Picture(format!("\"{}\" is not a file.", path.display())));
    }
    let mut bytes = Vec::new();
    let file = fs::File::open(path).map_err(failed())?;
    file.take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(failed())?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(too_large(&path.display().to_string()));
    }
    Ok(bytes)
}

fn too_large(name: &str) -> StoreError {
    StoreError::Picture(format!("\"{name}\" is larger than 50 MB."))
}

fn unreadable(name: &str, reason: &str) -> StoreError {
    StoreError::Picture(format!("\"{name}\" could not be read. {reason}"))
}

/// How the name of such a file ends, by what it starts with.
fn kind(bytes: &[u8]) -> Option<&'static str> {
    match bytes {
        [0xff, 0xd8, 0xff, ..] => Some("jpg"),
        [0x89, b'P', b'N', b'G', b'\r', b'\n', 0x1a, b'\n', ..] => Some("png"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        _ => None,
    }
}

/// The name of a file without its end, as far as it can be used in the folder.
fn stem(name: &str) -> String {
    let last = name.rsplit('/').next().unwrap_or_default();
    let stem = match last.rsplit_once('.') {
        Some((stem, end)) if end.len() <= 4 => stem,
        _ => last,
    };
    let mut plain: String = stem.chars().filter(|c| !c.is_control()).collect();
    while plain.len() > LONGEST_NAME {
        plain.pop();
    }
    let plain = plain.trim().trim_start_matches('.');
    if plain.is_empty() { "picture" } else { plain }.to_owned()
}
