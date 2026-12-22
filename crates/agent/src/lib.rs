//! The way in for coding agents: MCP, and the private socket to the open app.

mod socket;
mod wire;

pub use socket::{Listening, ask, listen, socket_path};
pub use wire::{Reply, Request};
