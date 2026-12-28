//! Ways for tasks to tell each other things.

/// One value, from any thread to a task.
pub mod oneshot {
    use std::future::Future;
    use std::pin::Pin;
    use std::sync::{Arc, Mutex, PoisonError};
    use std::task::{Context, Poll, Waker};

    enum State<T> {
        Empty(Option<Waker>),
        Sent(T),
        Closed,
    }

    pub struct Sender<T>(Arc<Mutex<State<T>>>);
    pub struct Receiver<T>(Arc<Mutex<State<T>>>);

    /// The sender was dropped without sending.
    #[derive(Clone, Copy, Debug, PartialEq, Eq)]
    pub struct Closed;

    #[must_use]
    pub fn channel<T>() -> (Sender<T>, Receiver<T>) {
        let state = Arc::new(Mutex::new(State::Empty(None)));
        (Sender(Arc::clone(&state)), Receiver(state))
    }

    fn settle<T>(state: &Mutex<State<T>>, with: State<T>) {
        let before = std::mem::replace(
            &mut *state.lock().unwrap_or_else(PoisonError::into_inner),
            with,
        );
        if let State::Empty(Some(waker)) = before {
            waker.wake();
        }
    }

    impl<T> Sender<T> {
        /// Gives the value back when nobody waits for it any more.
        pub fn send(self, value: T) -> Result<(), T> {
            if Arc::strong_count(&self.0) == 1 {
                return Err(value);
            }
            settle(&self.0, State::Sent(value));
            Ok(())
        }
    }

    impl<T> Drop for Sender<T> {
        fn drop(&mut self) {
            let empty = matches!(
                *self.0.lock().unwrap_or_else(PoisonError::into_inner),
                State::Empty(_)
            );
            if empty {
                settle(&self.0, State::Closed);
            }
        }
    }

    impl<T> Future for Receiver<T> {
        type Output = Result<T, Closed>;

        fn poll(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Self::Output> {
            let mut state = self.0.lock().unwrap_or_else(PoisonError::into_inner);
            match &mut *state {
                State::Empty(waker) => {
                    *waker = Some(cx.waker().clone());
                    Poll::Pending
                }
                State::Closed => Poll::Ready(Err(Closed)),
                State::Sent(_) => match std::mem::replace(&mut *state, State::Closed) {
                    State::Sent(value) => Poll::Ready(Ok(value)),
                    State::Empty(_) | State::Closed => Poll::Ready(Err(Closed)),
                },
            }
        }
    }
}

/// Wakes the tasks of this thread that wait for something to change.
#[derive(Default)]
pub struct Notify {
    round: std::cell::Cell<u64>,
    waiting: std::cell::RefCell<Vec<std::task::Waker>>,
}

impl Notify {
    /// Wake everybody who waits now.
    pub fn notify(&self) {
        self.round.set(self.round.get().wrapping_add(1));
        for waker in self.waiting.take() {
            waker.wake();
        }
    }

    /// Wait for the next `notify` after this call, also when it comes before the first poll.
    pub fn notified(&self) -> impl Future<Output = ()> + '_ {
        let round = self.round.get();
        std::future::poll_fn(move |cx| {
            if self.round.get() != round {
                return std::task::Poll::Ready(());
            }
            let mut waiting = self.waiting.borrow_mut();
            if !waiting.iter().any(|w| w.will_wake(cx.waker())) {
                waiting.push(cx.waker().clone());
            }
            std::task::Poll::Pending
        })
    }
}

/// A queue between tasks of this thread that refuses more than its limit, so a slow reader cannot fill the memory.
pub struct Queue<T> {
    items: std::cell::RefCell<std::collections::VecDeque<T>>,
    limit: usize,
    closed: std::cell::Cell<bool>,
    changed: Notify,
}

impl<T> Queue<T> {
    #[must_use]
    pub fn new(limit: usize) -> Self {
        Self {
            items: std::cell::RefCell::default(),
            limit,
            closed: std::cell::Cell::new(false),
            changed: Notify::default(),
        }
    }

    /// Gives the item back when the queue is full or closed.
    pub fn push(&self, item: T) -> Result<(), T> {
        if self.closed.get() || self.items.borrow().len() >= self.limit {
            return Err(item);
        }
        self.items.borrow_mut().push_back(item);
        self.changed.notify();
        Ok(())
    }

    /// The next item; `None` once the queue is closed and empty.
    pub async fn pop(&self) -> Option<T> {
        loop {
            let changed = self.changed.notified();
            if let Some(item) = self.items.borrow_mut().pop_front() {
                return Some(item);
            }
            if self.closed.get() {
                return None;
            }
            changed.await;
        }
    }

    /// Take no more items. What is queued can still be read.
    pub fn close(&self) {
        self.closed.set(true);
        self.changed.notify();
    }
}

/// Lets one task at a time in, across awaits.
#[derive(Default)]
pub struct Mutex<T> {
    value: std::cell::RefCell<T>,
    freed: Notify,
}

pub struct Guard<'a, T> {
    value: Option<std::cell::RefMut<'a, T>>,
    freed: &'a Notify,
}

impl<T> Mutex<T> {
    pub fn new(value: T) -> Self {
        Self { value: std::cell::RefCell::new(value), freed: Notify::default() }
    }

    pub async fn lock(&self) -> Guard<'_, T> {
        loop {
            let freed = self.freed.notified();
            if let Ok(value) = self.value.try_borrow_mut() {
                return Guard { value: Some(value), freed: &self.freed };
            }
            freed.await;
        }
    }
}

impl<T> std::ops::Deref for Guard<'_, T> {
    type Target = T;
    fn deref(&self) -> &T {
        self.value.as_deref().unwrap_or_else(|| unreachable!())
    }
}

impl<T> std::ops::DerefMut for Guard<'_, T> {
    fn deref_mut(&mut self) -> &mut T {
        self.value.as_deref_mut().unwrap_or_else(|| unreachable!())
    }
}

impl<T> Drop for Guard<'_, T> {
    fn drop(&mut self) {
        self.value = None;
        self.freed.notify();
    }
}
