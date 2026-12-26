//! What the list of designs can do with one: rename, copy or delete it, and keep a small picture of it.

use crate::{
    error::StoreError,
    folder::{Folder, move_new, save, save_new},
    name::{DesignName, MAX_CHARS},
};
use std::{
    fs::{self, File},
    io,
    path::Path,
    time::SystemTime,
};

impl Folder {
    /// When a design last changed.
    ///
    /// # Errors
    /// Fails when there is no such design.
    pub fn modified(&self, name: &DesignName) -> Result<SystemTime, StoreError> {
        let modified = fs::metadata(self.path_of(name)).and_then(|data| data.modified());
        modified.map_err(problem("read", name))
    }

    /// Gives a design another name. Its picture goes with it.
    ///
    /// # Errors
    /// Fails when the new name is taken or there is no such design. Then nothing has changed.
    pub fn rename_design(&self, name: &DesignName, to: &DesignName) -> Result<(), StoreError> {
        if name == to {
            return Ok(());
        }
        move_new(&self.path_of(name), &self.path_of(to)).map_err(|source| match source.kind() {
            io::ErrorKind::AlreadyExists => StoreError::Exists(to.clone()),
            _ => problem("rename", name)(source),
        })?;
        // It is drawn again if it is missing. One of another design, now gone, can still have the new name.
        if fs::rename(self.preview_of(name), self.preview_of(to)).is_err() {
            self.forget_preview(to);
        }
        Ok(())
    }

    /// Copies a design, and gives back the name of the copy.
    ///
    /// # Errors
    /// Fails when the design cannot be read or the copy cannot be written.
    pub fn duplicate_design(&self, name: &DesignName) -> Result<DesignName, StoreError> {
        let text = fs::read_to_string(self.path_of(name)).map_err(problem("copy", name))?;
        let mut number = 1;
        loop {
            let copy = copy_name(name, number)?;
            match save_new(&self.path_of(&copy), &text) {
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => number += 1,
                saved => {
                    saved.map_err(problem("copy", name))?;
                    self.forget_preview(&copy);
                    return Ok(copy);
                }
            }
        }
    }

    /// Deletes a design. `trash` moves the file to where the user can still get it back. Its photos stay, because other
    /// designs can use them too.
    ///
    /// # Errors
    /// Fails when there is no such design, or with the reason that `trash` gives. Then it is still there.
    pub fn delete_design(
        &self,
        name: &DesignName,
        trash: impl FnOnce(&Path) -> Result<(), String>,
    ) -> Result<(), StoreError> {
        let path = self.path_of(name);
        // Not what a link leads to: one that leads nowhere can be deleted too.
        fs::symlink_metadata(&path).map_err(problem("delete", name))?;
        trash(&path).map_err(|reason| StoreError::NotDeleted {
            name: name.clone(),
            reason,
        })?;
        self.forget_preview(name);
        Ok(())
    }

    /// The small picture of a design, as a PNG.
    ///
    /// # Errors
    /// Fails when it was not drawn yet.
    pub fn preview(&self, name: &DesignName) -> Result<Vec<u8>, StoreError> {
        fs::read(self.preview_of(name)).map_err(StoreError::io(format!("read the picture of \"{name}\"")))
    }

    /// Keeps the picture of a design. `modified` is when the design had last changed before it was read, so that a
    /// change since then makes the picture an old one.
    ///
    /// # Errors
    /// Fails when it cannot be written.
    pub fn save_preview(&self, name: &DesignName, png: &[u8], modified: SystemTime) -> Result<(), StoreError> {
        let path = self.preview_of(name);
        let failed = || StoreError::io(format!("save the picture of \"{name}\""));
        fs::create_dir_all(self.previews()).map_err(failed())?;
        save(&path, png, || Ok(()))?;
        // The date is what says which version of the design it shows.
        let file = File::options().write(true).open(&path).map_err(failed())?;
        file.set_modified(modified).map_err(failed())
    }

    /// For a design that has nothing in it any more, or a new one with the name of one that is gone.
    pub fn forget_preview(&self, name: &DesignName) {
        // Most often there is none.
        let _ = fs::remove_file(self.preview_of(name));
    }
}

fn problem(doing: &str, name: &DesignName) -> impl FnOnce(io::Error) -> StoreError {
    move |source| match source.kind() {
        io::ErrorKind::NotFound => StoreError::NotFound(name.clone()),
        _ => StoreError::Io {
            doing: format!("{doing} \"{name}\""),
            source,
        },
    }
}

/// "Brand copy", and then "Brand copy 2", also for a copy of a copy.
fn copy_name(name: &DesignName, number: usize) -> Result<DesignName, StoreError> {
    const COPY: &str = " copy";
    let text = name.as_str();
    let unnumbered = text.trim_end_matches(|c: char| c.is_ascii_digit()).trim_end();
    let base = [text, unnumbered].into_iter().find_map(|text| text.strip_suffix(COPY));
    let base = base.filter(|base| !base.is_empty()).unwrap_or(text);
    let end = if number == 1 {
        COPY.to_owned()
    } else {
        format!("{COPY} {number}")
    };
    let room = MAX_CHARS.saturating_sub(end.chars().count());
    let start: String = base.chars().take(room).collect();
    DesignName::try_from(format!("{}{end}", start.trim_end()))
}
