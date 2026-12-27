//! Designs on disk: the folder that holds them, the one that is open, and their pictures.

mod error;
mod folder;
mod manage;
mod name;
mod pictures;
mod session;

pub use error::StoreError;
pub use folder::{DesignInfo, Folder, Preview, designs_folder, save_export};
pub use name::DesignName;
pub use pictures::{Pictures, read_picture};
pub use session::Session;
