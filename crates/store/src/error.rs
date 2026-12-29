//! What can go wrong with files. The messages are shown to the user as they are.

use crate::name::DesignName;
use magenta_core::EditError;
use std::{io, path::PathBuf};
use thiserror::Error;

/// Why a design could not be listed, opened or changed. The file on disk is as it was.
#[derive(Debug, Error)]
pub enum StoreError {
    #[error(transparent)]
    Edit(#[from] EditError),
    #[error("{0}")]
    Name(String),
    #[error("Magenta is already open. Use that window, or close it and try again.")]
    AlreadyOpen,
    #[error(
        "As a Flatpak, Magenta cannot keep designs in {path}, because that folder is not shared with it. \
         Close Magenta, run this in a terminal, and start it again: \
         flatpak override --user --filesystem=\"{shared}:create\" io.github.rahulgope45.Magenta",
        path = .0.display(),
        // What follows a colon is an option to Flatpak, and the folder before it would be shared.
        shared = .0.display().to_string().replace(':', "\\:")
    )]
    NotShared(PathBuf),
    #[error("There already is a design called \"{0}\".")]
    Exists(DesignName),
    #[error("There is no design called \"{0}\".")]
    NotFound(DesignName),
    #[error("\"{name}\" could not be opened, and the file was left as it is. {source}")]
    Damaged { name: DesignName, source: EditError },
    #[error("\"{0}\" was changed by another program, so nothing was saved. Go back to the list and open it again.")]
    ChangedOutside(DesignName),
    #[error("\"{name}\" could not be moved to the trash, so it is still here. {reason}")]
    NotDeleted { name: DesignName, reason: String },
    /// Why a picture was not kept or cannot be shown.
    #[error("{0}")]
    Picture(String),
    #[error("Could not {doing}: {source}")]
    Io { doing: String, source: io::Error },
}

impl StoreError {
    /// For `map_err`: says what was being done when the system refused.
    pub(crate) fn io(doing: impl Into<String>) -> impl FnOnce(io::Error) -> Self {
        let doing = doing.into();
        move |source| Self::Io { doing, source }
    }
}
