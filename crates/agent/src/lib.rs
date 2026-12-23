//! The way in for coding agents: MCP, and the private socket to the open app.

mod mcp;
mod socket;
mod tools;
mod wire;

pub use magenta_core::Part;
pub use mcp::serve;
pub use socket::{Listening, ask, listen, socket_path};
pub use wire::{Answer, Reply, Request};
