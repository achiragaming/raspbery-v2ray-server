//! Runs the tasks: polls the ones that were woken, then waits in the driver for the next event or deadline.

use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::future::Future;
use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::pin::{Pin, pin};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, PoisonError};
use std::task::{Context, Poll, Wake, Waker};
use std::time::Duration;

use crate::driver::{Bell, Driver};
use crate::sync::oneshot;
use crate::time::Clock;

/// Tasks polled before looking at sockets and deadlines again, so a busy task cannot starve them.
const POLLS_PER_TURN: usize = 64;

/// The slot of the future `block_on` was called with, which is not in the task table.
const MAIN: usize = usize::MAX;

/// The part other threads may use: tasks they woke, and the bell that says so.
struct Remote {
    woken: Mutex<Vec<Arc<TaskWaker>>>,
    bell: Bell,
}

struct TaskWaker {
    slot: usize,
    /// Already in a queue, so waking again changes nothing.
    queued: AtomicBool,
    remote: Arc<Remote>,
}

impl Wake for TaskWaker {
    fn wake(self: Arc<Self>) {
        if self.queued.swap(true, Ordering::AcqRel) {
            return;
        }
        let remote = Arc::clone(&self.remote);
        let Some(this) = local(&remote, self) else {
            return;
        };
        let mut woken = remote.woken.lock().unwrap_or_else(PoisonError::into_inner);
        let first = woken.is_empty();
        woken.push(this);
        drop(woken);
        if first {
            remote.bell.ring();
        }
    }
}

/// Queue the task directly when this thread runs its executor; otherwise give it back.
fn local(remote: &Arc<Remote>, waker: Arc<TaskWaker>) -> Option<Arc<TaskWaker>> {
    let mut waker = Some(waker);
    let _ = CURRENT.try_with(|current| {
        if let Ok(current) = current.try_borrow()
            && let Some(shared) = current.as_ref()
            && Arc::ptr_eq(&shared.remote, remote)
            && let Some(waker) = waker.take()
        {
            shared.ready.borrow_mut().push_back(waker);
        }
    });
    waker
}

/// The longest one step of a task may take, and whom to tell.
type SlowWatch = (Duration, fn(Duration));

type BoxedTask = Pin<Box<dyn Future<Output = ()>>>;

struct Task {
    /// Taken out while it is polled, so the task may start and stop other tasks.
    future: Option<BoxedTask>,
    waker: Arc<TaskWaker>,
}

pub(crate) struct Shared {
    pub(crate) driver: Rc<Driver>,
    pub(crate) clock: Rc<Clock>,
    remote: Arc<Remote>,
    ready: RefCell<VecDeque<Arc<TaskWaker>>>,
    tasks: RefCell<Vec<Option<Task>>>,
    free: RefCell<Vec<usize>>,
    slow: Cell<Option<SlowWatch>>,
}

thread_local! {
    static CURRENT: RefCell<Option<Rc<Shared>>> = const { RefCell::new(None) };
}

/// Use the runtime of this thread.
///
/// # Panics
///
/// Outside a runtime. That is a mistake in the program and not something that can happen later at run time.
#[allow(clippy::panic)]
#[track_caller]
pub(crate) fn context<T>(f: impl FnOnce(&Shared) -> T) -> T {
    let shared = CURRENT.with(|current| current.borrow().clone());
    match shared {
        Some(shared) => f(&shared),
        None => panic!("this only works inside a gateway runtime"),
    }
}

impl Shared {
    fn insert(&self, future: BoxedTask) -> Arc<TaskWaker> {
        let mut tasks = self.tasks.borrow_mut();
        let slot = self.free.borrow_mut().pop().unwrap_or_else(|| {
            tasks.push(None);
            tasks.len() - 1
        });
        let waker = Arc::new(TaskWaker {
            slot,
            queued: AtomicBool::new(true),
            remote: Arc::clone(&self.remote),
        });
        tasks[slot] = Some(Task {
            future: Some(future),
            waker: Arc::clone(&waker),
        });
        self.ready.borrow_mut().push_back(Arc::clone(&waker));
        waker
    }

    /// End a task from outside. Its future is dropped here, unless it is the one being polled right now.
    fn remove(&self, waker: &Arc<TaskWaker>) {
        let task = {
            let mut tasks = self.tasks.borrow_mut();
            let Some(place) = tasks.get_mut(waker.slot) else {
                return;
            };
            if !place.as_ref().is_some_and(|t| Arc::ptr_eq(&t.waker, waker)) {
                return;
            }
            place.take()
        };
        self.free.borrow_mut().push(waker.slot);
        // Dropping runs foreign code, which may use the task table.
        drop(task);
    }

    fn poll(&self, waker: &Arc<TaskWaker>) {
        if waker.slot == MAIN {
            // `block_on` polls it, and reads the mark this leaves in place.
            return;
        }
        waker.queued.store(false, Ordering::Release);
        let future = {
            let mut tasks = self.tasks.borrow_mut();
            match tasks.get_mut(waker.slot).and_then(Option::as_mut) {
                Some(task) if Arc::ptr_eq(&task.waker, waker) => task.future.take(),
                _ => return,
            }
        };
        let Some(mut future) = future else { return };
        let std_waker = Waker::from(Arc::clone(waker));
        let mut cx = Context::from_waker(&std_waker);
        let watch = self
            .slow
            .get()
            .map(|slow| (slow, std::time::Instant::now()));
        let outcome = catch_unwind(AssertUnwindSafe(|| future.as_mut().poll(&mut cx)));
        if let Some(((limit, report), started)) = watch {
            let took = started.elapsed();
            if took > limit {
                report(took);
            }
        }
        if matches!(outcome, Ok(Poll::Pending)) {
            let mut tasks = self.tasks.borrow_mut();
            if let Some(task) = tasks.get_mut(waker.slot).and_then(Option::as_mut)
                && Arc::ptr_eq(&task.waker, waker)
            {
                task.future = Some(future);
                return;
            }
            // It was ended while it ran.
            drop(tasks);
            drop(future);
            return;
        }
        // Finished, or it panicked: the panic ends this task only. Dropping its result channel tells whoever waits.
        drop(future);
        self.remove(waker);
    }

    fn take_remote(&self) {
        let mut woken = self
            .remote
            .woken
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if !woken.is_empty() {
            self.ready.borrow_mut().extend(woken.drain(..));
        }
    }

    fn run_ready(&self) {
        self.take_remote();
        for _ in 0..POLLS_PER_TURN {
            let next = self.ready.borrow_mut().pop_front();
            let Some(waker) = next else { return };
            self.poll(&waker);
        }
    }

    /// Wait for the next event, or only look for one while tasks are ready.
    fn wait(&self, main_is_ready: bool) -> io::Result<()> {
        let busy = main_is_ready || !self.ready.borrow().is_empty();
        let wait = if busy {
            Some(Duration::ZERO)
        } else if self.clock.is_simulated() && self.driver.in_flight() == 0 && !self.blocking_work()
        {
            self.clock.skip();
            Some(Duration::ZERO)
        } else if self.clock.is_simulated() {
            // Real sockets and threads take real time, so virtual time stands still while one is in use.
            None
        } else {
            self.clock.until_next()
        };
        self.driver.turn(wait)?;
        self.clock.wake_due();
        Ok(())
    }

    fn blocking_work(&self) -> bool {
        crate::blocking::pending() > 0
    }
}

/// Puts the runtime into the thread and takes it out again, also when a task panics out of `block_on`.
struct Entered(Option<Rc<Shared>>);

impl Entered {
    fn new(shared: &Rc<Shared>) -> Self {
        Self(CURRENT.with(|c| c.borrow_mut().replace(Rc::clone(shared))))
    }
}

impl Drop for Entered {
    fn drop(&mut self) {
        let before = self.0.take();
        CURRENT.with(|c| *c.borrow_mut() = before);
    }
}

pub struct Runtime {
    shared: Rc<Shared>,
}

impl Runtime {
    /// A runtime whose submission queue holds `entries` operations between two trips to the kernel.
    pub fn new(entries: u32) -> io::Result<Self> {
        Self::build(entries, false)
    }

    /// A runtime with virtual time: when every task sleeps, the clock jumps to the next deadline. For tests.
    pub fn simulated() -> io::Result<Self> {
        Self::build(64, true)
    }

    fn build(entries: u32, simulated: bool) -> io::Result<Self> {
        let driver = Driver::new(entries)?;
        let bell = driver.bell();
        Ok(Self {
            shared: Rc::new(Shared {
                driver: Rc::new(driver),
                clock: Rc::new(Clock::new(simulated)),
                remote: Arc::new(Remote {
                    woken: Mutex::new(Vec::new()),
                    bell,
                }),
                ready: RefCell::new(VecDeque::new()),
                tasks: RefCell::new(Vec::new()),
                free: RefCell::new(Vec::new()),
                slow: Cell::new(None),
            }),
        })
    }

    /// Call `report` whenever one step of a task takes longer than `limit`, because every other task waits meanwhile.
    pub fn watch_slow_tasks(&self, limit: Duration, report: fn(Duration)) {
        self.shared.slow.set(Some((limit, report)));
    }

    /// Run `main` to its end, along with every task it starts. Tasks that are left keep their state for the next call.
    pub fn block_on<F: Future>(&self, main: F) -> io::Result<F::Output> {
        let _entered = Entered::new(&self.shared);
        let mut main = pin!(main);
        let root = Arc::new(TaskWaker {
            slot: MAIN,
            queued: AtomicBool::new(true),
            remote: Arc::clone(&self.shared.remote),
        });
        let waker = Waker::from(Arc::clone(&root));
        let mut cx = Context::from_waker(&waker);
        loop {
            if root.queued.swap(false, Ordering::AcqRel)
                && let Poll::Ready(output) = main.as_mut().poll(&mut cx)
            {
                return Ok(output);
            }
            self.shared.run_ready();
            self.shared.wait(root.queued.load(Ordering::Acquire))?;
        }
    }

    /// Tasks and kernel operations that are not finished. Both are zero when nothing leaked.
    #[must_use]
    pub fn load(&self) -> (usize, usize) {
        let tasks = self.shared.tasks.borrow().iter().flatten().count();
        (tasks, self.shared.driver.in_flight())
    }
}

impl Drop for Runtime {
    fn drop(&mut self) {
        // Tasks hold sockets and operations of the driver, so they go first, with the runtime still in place.
        let _entered = Entered::new(&self.shared);
        loop {
            let task = self.shared.tasks.borrow_mut().pop();
            let Some(task) = task else { break };
            drop(task);
        }
        self.shared.ready.borrow_mut().clear();
    }
}

/// The task panicked or was aborted.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct JoinError;

impl std::fmt::Display for JoinError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the task ended without a result")
    }
}

impl std::error::Error for JoinError {}

/// The result of a task. Dropping it leaves the task running.
pub struct JoinHandle<T> {
    result: oneshot::Receiver<T>,
    waker: Arc<TaskWaker>,
}

impl<T> JoinHandle<T> {
    /// Stop the task at its next await, by dropping it. A finished task is left alone.
    pub fn abort(&self) {
        context(|c| c.remove(&self.waker));
    }
}

impl<T> Future for JoinHandle<T> {
    type Output = Result<T, JoinError>;

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        Pin::new(&mut self.result).poll(cx).map_err(|_| JoinError)
    }
}

/// Start a task on this thread's runtime.
pub fn spawn<F>(future: F) -> JoinHandle<F::Output>
where
    F: Future + 'static,
    F::Output: 'static,
{
    let (send, result) = oneshot::channel();
    let waker = context(|c| {
        c.insert(Box::pin(async move {
            // The handle may be gone; the task runs for its effects then.
            let _ = send.send(future.await);
        }))
    });
    JoinHandle { result, waker }
}
