//! The runtime's promises: nothing leaks when futures are dropped, threads can wake tasks, a panic stays in its task.
#![cfg(target_os = "linux")]
#![allow(clippy::unwrap_used, clippy::panic, clippy::cast_possible_truncation)]

use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::time::{Duration, Instant as Real};

use gateway_runtime::net::{TcpListener, TcpStream, connect};
use gateway_runtime::sync::{Notify, Queue, oneshot};
use gateway_runtime::{
    Either, Instant, Runtime, join, join_all, race, sleep, spawn, spawn_blocking, timeout,
    yield_now,
};

fn run<F: Future>(main: F) -> F::Output {
    let runtime = Runtime::new(64).unwrap();
    runtime.block_on(main).unwrap()
}

fn local() -> TcpListener {
    TcpListener::bind("127.0.0.1:0".parse().unwrap()).unwrap()
}

async fn echo(stream: TcpStream) {
    loop {
        let (count, bytes) = stream.read(Vec::with_capacity(8192)).await;
        if !matches!(count, Ok(n) if n > 0) || stream.write_all(bytes).await.0.is_err() {
            return;
        }
    }
}

#[test]
fn two_hundred_connections_echo_a_megabyte_each_at_once() {
    run(async {
        let listener = local();
        let port = listener.local_addr().port();
        spawn(async move {
            while let Ok(stream) = listener.accept().await {
                spawn(echo(stream));
            }
        });
        let clients = (0..200u32).map(|seed| {
            spawn(async move {
                let stream = connect("localhost", port).await.unwrap();
                let sent: Vec<u8> = (0..1 << 20u32)
                    .map(|i: u32| (i.wrapping_mul(seed + 7) >> 8) as u8)
                    .collect();
                let writer = stream.clone();
                let copy = sent.clone();
                spawn(async move { writer.write_all(copy).await.0.unwrap() });
                let mut got = Vec::with_capacity(sent.len());
                while got.len() < sent.len() {
                    let (count, buffer) = stream.read(got).await;
                    assert_ne!(count.unwrap(), 0);
                    got = buffer;
                }
                assert!(got == sent, "connection {seed} got other bytes back");
            })
        });
        for client in join_all(clients).await {
            client.unwrap();
        }
    });
}

#[test]
fn a_hundred_thousand_cancelled_reads_leave_nothing_behind() {
    let runtime = Runtime::new(256).unwrap();
    runtime
        .block_on(async {
            let listener = local();
            let address = listener.local_addr();
            let (client, server) = join(TcpStream::connect(address), listener.accept()).await;
            let (client, server) = (client.unwrap(), server.unwrap());
            for round in 0..1000 {
                let reads =
                    (0..100).map(|_| timeout(Duration::ZERO, client.read(Vec::with_capacity(64))));
                assert!(
                    join_all(reads).await.iter().all(Result::is_err),
                    "round {round}"
                );
                yield_now().await;
            }
            // The connection survived all of it, and the next read gets every byte.
            server.write_all(b"still here".to_vec()).await.0.unwrap();
            let (count, bytes) = client.read(Vec::with_capacity(64)).await;
            assert_eq!(
                (count.unwrap(), bytes.as_slice()),
                (10, b"still here".as_slice())
            );
            sleep(Duration::from_millis(20)).await;
        })
        .unwrap();
    assert_eq!(runtime.load(), (0, 0));
}

#[test]
fn a_connection_accepted_for_nobody_is_closed() {
    run(async {
        let listener = local();
        let address = listener.local_addr();
        for _ in 0..200 {
            let accept = listener.accept();
            let client = race(accept, async { TcpStream::connect(address).await.unwrap() }).await;
            let client = match client {
                Either::Right(client) => client,
                Either::Left(_) => continue,
            };
            // Whether the accept took it or was cancelled first, somebody closes or takes the connection.
            let next = timeout(Duration::from_millis(5), listener.accept()).await;
            drop(next);
            let (count, _) = timeout(Duration::from_secs(5), client.read(Vec::new()))
                .await
                .unwrap();
            assert!(!matches!(count, Ok(n) if n > 0));
        }
    });
}

#[test]
fn other_threads_wake_tasks_and_run_blocking_work_side_by_side() {
    run(async {
        let started = Real::now();
        let naps = (0..8u32).map(|i| {
            spawn_blocking(move || {
                std::thread::sleep(Duration::from_millis(100));
                i * i
            })
        });
        let got: Vec<u32> = join_all(naps)
            .await
            .into_iter()
            .map(Result::unwrap)
            .collect();
        assert_eq!(got, [0, 1, 4, 9, 16, 25, 36, 49]);
        assert!(
            started.elapsed() < Duration::from_millis(600),
            "they ran one after another"
        );
        assert!(spawn_blocking(|| panic!("expected")).await.is_err());
        let (send, receive) = oneshot::channel();
        let thread = std::thread::spawn(move || send.send("from a thread"));
        assert_eq!(receive.await, Ok("from a thread"));
        thread.join().unwrap().unwrap();
    });
}

#[test]
fn a_panic_ends_its_task_only_and_an_aborted_task_is_dropped_at_once() {
    run(async {
        let failed = spawn(async { panic!("expected") });
        assert!(failed.await.is_err());
        struct Flag(Rc<Cell<bool>>);
        impl Drop for Flag {
            fn drop(&mut self) {
                self.0.set(true);
            }
        }
        let dropped = Rc::new(Cell::new(false));
        let flag = Flag(Rc::clone(&dropped));
        let task = spawn(async move {
            let _flag = flag;
            sleep(Duration::from_secs(60)).await;
        });
        yield_now().await;
        assert!(!dropped.get());
        task.abort();
        assert!(dropped.get());
        assert!(task.await.is_err());
        assert_eq!(spawn(async { 7 }).await, Ok(7));
    });
}

#[test]
fn virtual_time_runs_a_day_in_no_time_and_wakes_in_order() {
    let runtime = Runtime::simulated().unwrap();
    let real = Real::now();
    let order = Rc::new(RefCell::new(Vec::new()));
    let seen = Rc::clone(&order);
    runtime
        .block_on(async move {
            let begin = Instant::now();
            let tasks = [3u64, 1, 2, 1].map(|hours| {
                let seen = Rc::clone(&seen);
                spawn(async move {
                    sleep(Duration::from_secs(hours * 3600)).await;
                    seen.borrow_mut().push(hours);
                })
            });
            for task in tasks {
                task.await.unwrap();
            }
            sleep(Duration::from_secs(21 * 3600)).await;
            assert_eq!(begin.elapsed(), Duration::from_secs(24 * 3600));
            assert!(
                timeout(Duration::from_secs(5), std::future::pending::<()>())
                    .await
                    .is_err()
            );
        })
        .unwrap();
    assert_eq!(*order.borrow(), [1, 1, 2, 3]);
    assert!(real.elapsed() < Duration::from_secs(2));
}

#[test]
fn a_queue_keeps_order_refuses_what_is_too_much_and_ends_when_closed() {
    run(async {
        let queue = Rc::new(Queue::new(3));
        let reader = Rc::clone(&queue);
        let read = spawn(async move {
            let mut got = Vec::new();
            while let Some(item) = reader.pop().await {
                got.push(item);
            }
            got
        });
        assert_eq!(
            [1, 2, 3, 4].map(|n| queue.push(n)),
            [Ok(()), Ok(()), Ok(()), Err(4)]
        );
        yield_now().await;
        queue.push(5).unwrap();
        queue.close();
        assert_eq!(queue.push(6), Err(6));
        assert_eq!(read.await, Ok(vec![1, 2, 3, 5]));
        let notify = Notify::default();
        let early = notify.notified();
        notify.notify();
        early.await;
    });
}

#[test]
fn an_idle_runtime_uses_no_cpu() {
    let cpu = || {
        let stat = std::fs::read_to_string("/proc/thread-self/schedstat").unwrap();
        stat.split_whitespace()
            .next()
            .unwrap()
            .parse::<u64>()
            .unwrap()
    };
    run(async {
        let listener = local();
        let waiting = spawn(async move { listener.accept().await.is_ok() });
        yield_now().await;
        let before = cpu();
        sleep(Duration::from_millis(500)).await;
        let used = Duration::from_nanos(cpu() - before);
        assert!(used < Duration::from_millis(2), "used {used:?}");
        waiting.abort();
    });
}

#[test]
fn a_mutex_lets_one_task_in_at_a_time() {
    let runtime = Runtime::simulated().unwrap();
    runtime.block_on(async {
        let lock = Rc::new(gateway_runtime::sync::Mutex::new((0, 0)));
        join_all((0..50).map(|_| {
            let lock = Rc::clone(&lock);
            async move {
                let mut held = lock.lock().await;
                held.0 += 1;
                assert_eq!(held.0, 1);
                sleep(Duration::from_millis(1)).await;
                held.0 -= 1;
                held.1 += 1;
            }
        })).await;
        assert_eq!(*lock.lock().await, (0, 50));
    }).unwrap();
}
