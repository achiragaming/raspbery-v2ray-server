//! Deadlines. They wait in a map that the executor asks for the next one, so a sleeping task needs no operation of
//! its own and an idle server sleeps in the kernel until there is something to do.

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::rc::Rc;
use std::task::{Context, Poll, Waker};
use std::time::Duration;

use crate::executor::context;

/// A moment on the runtime's clock, which is virtual in a simulated run.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Instant(Duration);

impl Instant {
    /// Now, on the clock of the runtime this is called in.
    #[must_use]
    pub fn now() -> Self {
        context(|c| c.clock.now())
    }

    #[must_use]
    pub fn elapsed(self) -> Duration {
        Self::now().since(self)
    }

    /// How long after `earlier` this is; zero when it is before it.
    #[must_use]
    pub fn since(self, earlier: Self) -> Duration {
        self.0.saturating_sub(earlier.0)
    }
}

impl std::ops::Add<Duration> for Instant {
    type Output = Self;
    fn add(self, duration: Duration) -> Self {
        Self(self.0.saturating_add(duration))
    }
}

pub(crate) struct Clock {
    origin: std::time::Instant,
    /// The virtual time, in a simulated run.
    simulated: Option<Cell<Duration>>,
    waiting: RefCell<BTreeMap<(Instant, u64), Waker>>,
    next_id: Cell<u64>,
}

impl Clock {
    pub(crate) fn new(simulated: bool) -> Self {
        Self {
            origin: std::time::Instant::now(),
            simulated: simulated.then(|| Cell::new(Duration::ZERO)),
            waiting: RefCell::new(BTreeMap::new()),
            next_id: Cell::new(0),
        }
    }

    fn now(&self) -> Instant {
        Instant(match &self.simulated {
            Some(time) => time.get(),
            None => self.origin.elapsed(),
        })
    }

    /// How long the executor may sleep: `None` when no task waits for the time.
    pub(crate) fn until_next(&self) -> Option<Duration> {
        let waiting = self.waiting.borrow();
        let (at, _) = *waiting.first_key_value()?.0;
        Some(at.since(self.now()))
    }

    /// In a simulated run with nothing else to do, jump to the next deadline. Returns whether there was one.
    pub(crate) fn skip(&self) -> bool {
        let (Some(time), Some(wait)) = (&self.simulated, self.until_next()) else {
            return false;
        };
        time.set(time.get() + wait);
        true
    }

    pub(crate) fn is_simulated(&self) -> bool {
        self.simulated.is_some()
    }

    pub(crate) fn wake_due(&self) {
        if self.waiting.borrow().is_empty() {
            return;
        }
        let now = self.now();
        loop {
            let due = {
                let mut waiting = self.waiting.borrow_mut();
                match waiting.first_entry() {
                    Some(entry) if entry.key().0 <= now => entry.remove(),
                    _ => return,
                }
            };
            due.wake();
        }
    }
}

/// Wait until `at`.
#[must_use]
pub fn sleep_until(at: Instant) -> Sleep {
    Sleep { at, entry: None }
}

/// Wait for `duration`.
#[must_use]
pub fn sleep(duration: Duration) -> Sleep {
    sleep_until(Instant::now() + duration)
}

pub struct Sleep {
    at: Instant,
    entry: Option<(Rc<Clock>, u64)>,
}

impl Future for Sleep {
    type Output = ();

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        let at = self.at;
        let (clock, id) = self.entry.get_or_insert_with(|| {
            let clock = context(|c| Rc::clone(&c.clock));
            let id = clock.next_id.replace(clock.next_id.get() + 1);
            (clock, id)
        });
        if clock.now() >= at {
            clock.waiting.borrow_mut().remove(&(at, *id));
            self.entry = None;
            return Poll::Ready(());
        }
        clock
            .waiting
            .borrow_mut()
            .entry((at, *id))
            .and_modify(|w| w.clone_from(cx.waker()))
            .or_insert_with(|| cx.waker().clone());
        Poll::Pending
    }
}

impl Drop for Sleep {
    fn drop(&mut self) {
        if let Some((clock, id)) = &self.entry {
            clock.waiting.borrow_mut().remove(&(self.at, *id));
        }
    }
}

/// The time was up before the future was done.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Elapsed;

impl std::fmt::Display for Elapsed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("timed out")
    }
}

impl std::error::Error for Elapsed {}

/// Drop `future`, which cancels it, when it is not done after `limit`.
pub async fn timeout<F: Future>(limit: Duration, future: F) -> Result<F::Output, Elapsed> {
    match crate::race(future, sleep(limit)).await {
        crate::Either::Left(output) => Ok(output),
        crate::Either::Right(()) => Err(Elapsed),
    }
}
