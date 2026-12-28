//! The io_uring side: submits operations, keeps what the kernel may touch alive, and wakes the tasks that wait.

use std::cell::RefCell;
use std::future::Future;
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::pin::Pin;
use std::rc::Rc;
use std::sync::Arc;
use std::task::{Context, Poll, Waker};
use std::time::Duration;

use io_uring::{IoUring, cqueue, opcode, squeue, types};

/// Completions of cancel requests, which nobody waits for.
const TAG_IGNORED: u64 = u64::MAX;
/// Another thread rang the bell.
const TAG_BELL: u64 = u64::MAX - 1;

/// Calls into the kernel in one turn to collect finished operations, before the tasks get their turn.
const MAX_ENTERS: usize = 32;

/// Lets another thread interrupt a driver that waits in the kernel.
#[derive(Clone)]
pub(crate) struct Bell(Arc<OwnedFd>);

impl Bell {
    fn new() -> io::Result<Self> {
        // SAFETY: eventfd takes two scalars and returns a new descriptor or -1.
        let fd = unsafe { libc::eventfd(0, libc::EFD_CLOEXEC | libc::EFD_NONBLOCK) };
        Ok(Self(Arc::new(owned(fd)?)))
    }

    pub(crate) fn ring(&self) {
        let one = 1u64;
        // SAFETY: the descriptor is live and `one` is readable for its eight bytes. The only failure is a full
        // counter, which means the bell already rings.
        unsafe { libc::write(self.0.as_raw_fd(), (&raw const one).cast(), 8) };
    }

    fn silence(&self) {
        let mut count = 0u64;
        // SAFETY: the descriptor is live and `count` is writable for eight bytes.
        unsafe { libc::read(self.0.as_raw_fd(), (&raw mut count).cast(), 8) };
    }
}

/// Take ownership of a descriptor a system call just returned.
pub(crate) fn owned(fd: RawFd) -> io::Result<OwnedFd> {
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: callers pass only the result of a call that creates a descriptor.
    Ok(unsafe { OwnedFd::from_raw_fd(fd) })
}

/// What the kernel may read or write until the operation completes.
pub(crate) enum Payload {
    Nothing,
    Bytes(Vec<u8>),
    Address(Box<(libc::sockaddr_storage, libc::socklen_t)>),
}

pub(crate) enum Kind {
    Accept,
    Connect,
    /// Receive into the spare capacity of the payload.
    Receive,
    /// Send the payload from this offset on.
    Send(usize),
}

enum State {
    Waiting(Option<Waker>),
    Done(i32),
    /// The future was dropped: nobody wants the result, but the kernel still owns the payload.
    Orphan,
}

struct Slot {
    state: State,
    payload: Payload,
    /// Keeps the descriptor open, and its number from being reused, while the kernel works on it.
    _socket: Rc<OwnedFd>,
    accepts: bool,
}

struct Slab {
    slots: Vec<Option<Slot>>,
    free: Vec<u32>,
    live: usize,
}

impl Slab {
    fn insert(&mut self, slot: Slot) -> u32 {
        self.live += 1;
        if let Some(index) = self.free.pop() {
            self.slots[index as usize] = Some(slot);
            return index;
        }
        self.slots.push(Some(slot));
        u32::try_from(self.slots.len() - 1).unwrap_or(u32::MAX)
    }

    fn remove(&mut self, index: u32) -> Option<Slot> {
        let slot = self.slots.get_mut(index as usize)?.take()?;
        self.live -= 1;
        self.free.push(index);
        Some(slot)
    }

    fn get(&mut self, index: u32) -> Option<&mut Slot> {
        self.slots.get_mut(index as usize)?.as_mut()
    }
}

struct Inner {
    ring: IoUring,
    slab: Slab,
}

pub(crate) struct Driver {
    inner: RefCell<Inner>,
    bell: Bell,
}

/// Name the likely cause when the kernel refuses a ring: it is nearly always the container.
fn explain(error: &io::Error) -> io::Error {
    let hint = match error.raw_os_error() {
        Some(libc::EPERM | libc::ENOSYS | libc::EACCES) => {
            "io_uring is blocked here. Docker's default seccomp profile does that: start the container with this \
             project's seccomp.json, or check the sysctl kernel.io_uring_disabled"
        }
        Some(libc::EINVAL) => "this needs Linux 6.1 or newer",
        _ => "cannot set up io_uring",
    };
    io::Error::new(error.kind(), format!("{hint} ({error})"))
}

impl Driver {
    pub(crate) fn new(entries: u32) -> io::Result<Self> {
        let ring = IoUring::builder()
            .setup_single_issuer()
            .setup_defer_taskrun()
            .setup_taskrun_flag()
            .setup_cqsize(entries.saturating_mul(4))
            .build(entries)
            .map_err(|e| explain(&e))?;
        let driver = Self {
            inner: RefCell::new(Inner {
                ring,
                slab: Slab {
                    slots: Vec::new(),
                    free: Vec::new(),
                    live: 0,
                },
            }),
            bell: Bell::new()?,
        };
        driver.arm_bell()?;
        Ok(driver)
    }

    pub(crate) fn bell(&self) -> Bell {
        self.bell.clone()
    }

    /// Operations the kernel has not finished yet.
    pub(crate) fn in_flight(&self) -> usize {
        self.inner.borrow().slab.live
    }

    fn arm_bell(&self) -> io::Result<()> {
        let fd = types::Fd(self.bell.0.as_raw_fd());
        let entry = opcode::PollAdd::new(fd, libc::POLLIN.unsigned_abs().into())
            .build()
            .user_data(TAG_BELL);
        // SAFETY: a poll points at no memory, and the descriptor lives as long as the driver.
        unsafe { push(&mut self.inner.borrow_mut().ring, &entry) }
    }

    /// Queue an operation. It reaches the kernel with the next [`turn`](Self::turn).
    fn start(&self, socket: &Rc<OwnedFd>, kind: &Kind, mut payload: Payload) -> io::Result<u32> {
        let fd = types::Fd(socket.as_raw_fd());
        let entry = match (kind, &mut payload) {
            (Kind::Accept, _) => {
                opcode::Accept::new(fd, std::ptr::null_mut(), std::ptr::null_mut())
                    .flags(libc::SOCK_CLOEXEC)
                    .build()
            }
            (Kind::Connect, Payload::Address(address)) => {
                opcode::Connect::new(fd, (&raw const address.0).cast(), address.1).build()
            }
            (Kind::Receive, Payload::Bytes(buffer)) => {
                let room = buffer.spare_capacity_mut();
                let len = u32::try_from(room.len()).unwrap_or(u32::MAX);
                opcode::Recv::new(fd, room.as_mut_ptr().cast(), len).build()
            }
            (Kind::Send(from), Payload::Bytes(buffer)) => {
                let rest = buffer.get(*from..).unwrap_or_default();
                let len = u32::try_from(rest.len()).unwrap_or(u32::MAX);
                opcode::Send::new(fd, rest.as_ptr(), len)
                    .flags(libc::MSG_NOSIGNAL)
                    .build()
            }
            _ => return Err(io::ErrorKind::InvalidInput.into()),
        };
        let inner = &mut *self.inner.borrow_mut();
        let index = inner.slab.insert(Slot {
            state: State::Waiting(None),
            payload,
            _socket: Rc::clone(socket),
            accepts: matches!(kind, Kind::Accept),
        });
        // SAFETY: the entry points into the heap memory of the payload and at the descriptor. Both stay in the slab,
        // untouched, until the completion arrives; moving the payload does not move its heap memory.
        let pushed = unsafe { push(&mut inner.ring, &entry.user_data(u64::from(index))) };
        if let Err(error) = pushed {
            inner.slab.remove(index);
            return Err(error);
        }
        Ok(index)
    }

    fn poll(&self, index: u32, waker: &Waker) -> Poll<(i32, Payload)> {
        let slab = &mut self.inner.borrow_mut().slab;
        let Some(slot) = slab.get(index) else {
            return Poll::Ready((-libc::EIO, Payload::Nothing));
        };
        match &mut slot.state {
            State::Done(result) => {
                let result = *result;
                let payload = slab
                    .remove(index)
                    .map_or(Payload::Nothing, |slot| slot.payload);
                Poll::Ready((result, payload))
            }
            State::Waiting(waiting) => {
                if !waiting.as_ref().is_some_and(|w| w.will_wake(waker)) {
                    *waiting = Some(waker.clone());
                }
                Poll::Pending
            }
            State::Orphan => Poll::Pending,
        }
    }

    /// The future is gone. Cancel the operation; the slot is freed once the kernel lets go of it.
    fn abandon(&self, index: u32) {
        let inner = &mut *self.inner.borrow_mut();
        let Some(slot) = inner.slab.get(index) else {
            return;
        };
        if matches!(slot.state, State::Done(_)) {
            if let Some(slot) = inner.slab.remove(index) {
                discard(&slot);
            }
            return;
        }
        slot.state = State::Orphan;
        let entry = opcode::AsyncCancel::new(u64::from(index))
            .build()
            .user_data(TAG_IGNORED);
        // SAFETY: a cancel request points at no memory. If it cannot be queued, the operation ends on its own or when
        // the driver is dropped.
        let _ = unsafe { push(&mut inner.ring, &entry) };
    }

    /// Hand queued operations to the kernel, wait for at most `wait` (forever for `None`), and wake whoever has a result.
    pub(crate) fn turn(&self, wait: Option<Duration>) -> io::Result<()> {
        let mut wakers = Vec::new();
        let mut rung = false;
        {
            let inner = &mut *self.inner.borrow_mut();
            enter(&mut inner.ring, wait)?;
            // The kernel finishes only about twenty operations per call, so a burst would pile up.
            for _ in 0..MAX_ENTERS {
                if !inner.ring.submission().taskrun() {
                    break;
                }
                ignore_interrupts(inner.ring.submit())?;
            }
            let Inner { ring, slab } = inner;
            for completion in ring.completion() {
                match completion.user_data() {
                    TAG_IGNORED => {}
                    TAG_BELL => rung = true,
                    _ => wakers.extend(finish(slab, &completion)),
                }
            }
        }
        if rung {
            self.bell.silence();
            self.arm_bell()?;
        }
        // Waking runs foreign code, so nothing is borrowed by now.
        for waker in wakers {
            waker.wake();
        }
        Ok(())
    }
}

fn finish(slab: &mut Slab, completion: &cqueue::Entry) -> Option<Waker> {
    let index = u32::try_from(completion.user_data()).ok()?;
    let slot = slab.get(index)?;
    match std::mem::replace(&mut slot.state, State::Done(completion.result())) {
        State::Waiting(waker) => waker,
        State::Orphan => {
            if let Some(slot) = slab.remove(index) {
                discard(&slot);
            }
            None
        }
        State::Done(_) => None,
    }
}

/// Close what a result nobody took would leak: the connection of a finished accept.
fn discard(slot: &Slot) {
    if let State::Done(fd) = slot.state
        && slot.accepts
        && fd >= 0
    {
        // SAFETY: a successful accept hands over a new descriptor, and this result was never given out.
        drop(unsafe { OwnedFd::from_raw_fd(fd) });
    }
}

fn enter(ring: &mut IoUring, wait: Option<Duration>) -> io::Result<()> {
    if !ring.completion().is_empty() || wait == Some(Duration::ZERO) {
        let queue = ring.submission();
        let idle = queue.is_empty() && !queue.taskrun() && !queue.cq_overflow();
        drop(queue);
        if idle {
            return Ok(());
        }
        return ignore_interrupts(ring.submit());
    }
    ignore_interrupts(match wait {
        None => ring.submit_and_wait(1),
        Some(wait) => {
            let time = types::Timespec::from(wait);
            ring.submitter()
                .submit_with_args(1, &types::SubmitArgs::new().timespec(&time))
        }
    })
}

fn ignore_interrupts(result: io::Result<usize>) -> io::Result<()> {
    match result {
        Ok(_) => Ok(()),
        // Timed out, interrupted by a signal, or completions must be taken out first.
        Err(e)
            if matches!(
                e.raw_os_error(),
                Some(libc::ETIME | libc::EINTR | libc::EBUSY | libc::EAGAIN)
            ) =>
        {
            Ok(())
        }
        Err(e) => Err(e),
    }
}

/// # Safety
///
/// What the entry points at must stay valid until its completion.
unsafe fn push(ring: &mut IoUring, entry: &squeue::Entry) -> io::Result<()> {
    if ring.submission().is_full() {
        ignore_interrupts(ring.submit())?;
    }
    // SAFETY: passed on to the caller.
    unsafe { ring.submission().push(entry) }
        .map_err(|_| io::Error::other("the io_uring submission queue is full"))
}

impl Drop for Driver {
    fn drop(&mut self) {
        let inner = self.inner.get_mut();
        if inner.slab.live == 0 {
            return;
        }
        let stopped = loop {
            match inner
                .ring
                .submitter()
                .register_sync_cancel(None, types::CancelBuilder::any())
            {
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(e) if e.raw_os_error() == Some(libc::ENOENT) => break true,
                result => break result.is_ok(),
            }
        };
        if !stopped {
            // The kernel may still write into these buffers, so leaking them is the only safe way out.
            std::mem::forget(std::mem::take(&mut inner.slab.slots));
        }
    }
}

/// An operation in progress. Dropping it cancels the operation.
pub(crate) struct Operation {
    driver: Rc<Driver>,
    index: Option<u32>,
}

impl Operation {
    pub(crate) fn start(
        driver: &Rc<Driver>,
        socket: &Rc<OwnedFd>,
        kind: &Kind,
        payload: Payload,
    ) -> io::Result<Self> {
        let index = driver.start(socket, kind, payload)?;
        Ok(Self {
            driver: Rc::clone(driver),
            index: Some(index),
        })
    }
}

impl Future for Operation {
    type Output = (io::Result<u32>, Payload);

    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
        let Some(index) = self.index else {
            return Poll::Pending;
        };
        self.driver
            .poll(index, cx.waker())
            .map(|(result, payload)| {
                self.index = None;
                let result =
                    u32::try_from(result).map_err(|_| io::Error::from_raw_os_error(-result));
                (result, payload)
            })
    }
}

impl Drop for Operation {
    fn drop(&mut self) {
        if let Some(index) = self.index {
            self.driver.abandon(index);
        }
    }
}
