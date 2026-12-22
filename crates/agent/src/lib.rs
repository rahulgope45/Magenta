//! The way in for coding agents: MCP, and the private socket to the open app.

mod mcp;
mod socket;
mod tools;
mod wire;

pub use mcp::serve;
pub use socket::{Listening, ask, listen, socket_path};
pub use wire::{Reply, Request};
