//! Threads for work that would stop every task: name lookups, disk access, long computations.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::Duration;

use crate::JoinError;
use crate::sync::oneshot;

/// A few slow lookups must not hold up the others.
const MAX_THREADS: usize = 16;
const IDLE: Duration = Duration::from_secs(10);

type Job = Box<dyn FnOnce() + Send>;

#[derive(Default)]
struct Pool {
    jobs: VecDeque<Job>,
    threads: usize,
    idle: usize,
}

static POOL: Mutex<Pool> = Mutex::new(Pool {
    jobs: VecDeque::new(),
    threads: 0,
    idle: 0,
});
static MORE: Condvar = Condvar::new();

thread_local! {
    /// Jobs this runtime waits for. A simulated clock must not run past them.
    static PENDING: std::rc::Rc<AtomicUsize> = std::rc::Rc::new(AtomicUsize::new(0));
}

pub(crate) fn pending() -> usize {
    PENDING.with(|p| p.load(Ordering::Relaxed))
}

struct Pending(std::rc::Rc<AtomicUsize>);

impl Pending {
    fn new() -> Self {
        let count = PENDING.with(std::rc::Rc::clone);
        count.fetch_add(1, Ordering::Relaxed);
        Self(count)
    }
}

impl Drop for Pending {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

/// Run `work` on another thread. It finishes there even when nobody waits for it any more.
pub async fn spawn_blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, JoinError> {
    let (send, result) = oneshot::channel();
    let _pending = Pending::new();
    submit(Box::new(move || {
        let _ = send.send(work());
    }))?;
    result.await.map_err(|_| JoinError)
}

fn submit(job: Job) -> Result<(), JoinError> {
    let mut pool = POOL.lock().unwrap_or_else(PoisonError::into_inner);
    pool.jobs.push_back(job);
    if pool.idle >= pool.jobs.len() || pool.threads >= MAX_THREADS {
        MORE.notify_one();
        return Ok(());
    }
    let started = std::thread::Builder::new()
        .name("bl-blocking".to_owned())
        .stack_size(512 << 10)
        .spawn(work_loop);
    if started.is_ok() {
        pool.threads += 1;
    } else if pool.threads == 0 {
        pool.jobs.pop_back();
        return Err(JoinError);
    }
    Ok(())
}

fn work_loop() {
    let mut pool = POOL.lock().unwrap_or_else(PoisonError::into_inner);
    loop {
        if let Some(job) = pool.jobs.pop_front() {
            drop(pool);
            // The one who waits learns of a panic because the result is never sent.
            let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(job));
            pool = POOL.lock().unwrap_or_else(PoisonError::into_inner);
            continue;
        }
        pool.idle += 1;
        let (woken, wait) = MORE
            .wait_timeout(pool, IDLE)
            .unwrap_or_else(PoisonError::into_inner);
        pool = woken;
        pool.idle -= 1;
        if wait.timed_out() && pool.jobs.is_empty() {
            pool.threads -= 1;
            return;
        }
    }
}
