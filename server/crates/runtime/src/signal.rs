//! SIGTERM and SIGINT as something to await.

use std::io;

use crate::sync::oneshot;

pub struct Shutdown(libc::sigset_t);

impl Shutdown {
    /// Hold the signals back. Call this before any thread starts: threads inherit it.
    pub fn block() -> io::Result<Self> {
        // SAFETY: the set is initialised by sigemptyset before anything reads it.
        let (set, result) = unsafe {
            let mut set: libc::sigset_t = std::mem::zeroed();
            libc::sigemptyset(&raw mut set);
            libc::sigaddset(&raw mut set, libc::SIGTERM);
            libc::sigaddset(&raw mut set, libc::SIGINT);
            (set, libc::pthread_sigmask(libc::SIG_BLOCK, &raw const set, std::ptr::null_mut()))
        };
        if result == 0 { Ok(Self(set)) } else { Err(io::Error::from_raw_os_error(result)) }
    }

    pub async fn requested(self) -> io::Result<()> {
        let (send, signal) = oneshot::channel();
        std::thread::Builder::new().name("signals".to_owned()).stack_size(64 << 10).spawn(move || {
            let mut number = 0;
            // SAFETY: both pointers are valid for the call.
            unsafe { libc::sigwait(&raw const self.0, &raw mut number) };
            let _ = send.send(());
        })?;
        signal.await.map_err(|_| io::Error::other("the signal thread ended"))
    }
}
