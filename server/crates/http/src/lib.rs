//! An HTTP/1.1 server and client on the runtime next to it.
//!
//! Every size a peer can choose has a limit, and nothing a peer sends can panic: this code faces the network.

#![cfg(target_os = "linux")]

pub mod body;
pub mod client;
mod head;
pub mod server;
pub mod url;

pub use head::Headers;
