//! A single-threaded async runtime on io_uring, for a server whose state lives on one thread.
//!
//! - Tasks need not be `Send`, so state is shared with `Rc` and `RefCell` instead of locks.
//! - The kernel owns a buffer until its operation completes. Every operation therefore keeps its buffer and its
//!   socket in the driver, and dropping a future only cancels: nothing is freed or reused too early.
//! - Any thread can wake a task. Work that blocks goes to [`spawn_blocking`].
//! - Time can be virtual ([`Runtime::simulated`]): sleeping tasks then cost nothing and runs repeat exactly.
//!
//! The ring setup and the eventfd wake follow faststate's `crates/io` (MIT OR Apache-2.0).

#![cfg(target_os = "linux")]

mod blocking;
mod combine;
mod driver;
mod executor;
pub mod net;
pub mod signal;
pub mod sync;
mod time;

pub use blocking::spawn_blocking;
pub use combine::{Either, join, join_all, race, yield_now};
pub use executor::{JoinError, JoinHandle, Runtime, spawn};
pub use time::{Elapsed, Instant, sleep, sleep_until, timeout};
