//! Designs on disk: the folder that holds them, and the one that is open.

mod error;
mod folder;
mod name;
mod session;

pub use error::StoreError;
pub use folder::{DesignInfo, Folder, designs_folder};
pub use name::DesignName;
pub use session::Session;
