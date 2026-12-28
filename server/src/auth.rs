use crate::{clash::now, state::write_atomic};
use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
};
use blake2::{Blake2s256, Digest};
use gateway_runtime::{sleep, spawn_blocking, sync::Mutex};
use std::{
    cell::RefCell,
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    time::Duration,
};

/// Kept instead of a hash when the dashboard is used without a password.
const NO_PASSWORD: &str = "none";
/// The longest that browsers keep a cookie. Each visit starts it over.
pub const SESSION_SECS: u64 = 400 * 24 * 3600;

pub struct Auth {
    file: PathBuf,
    hash: RefCell<Option<String>>,
    code: RefCell<Option<String>>,
    /// When each session ends, by the hash of its token, so that the file can't be used to sign in.
    sessions: RefCell<HashMap<String, u64>>,
    /// One password check at a time, so guessing is slow and can't eat the CPU.
    gate: Mutex<()>,
    /// The same for guesses from the internet, so they never keep anyone at home waiting.
    outside: Mutex<()>,
    /// Wrong passwords by internet address, and when the last one was.
    guesses: RefCell<HashMap<String, (u32, u64)>>,
}

/// Wrong passwords an address on the internet may try before it has to wait.
const GUESSES: u32 = 5;
const WAIT_SECS: u64 = 15 * 60;

pub fn random_token(bytes: usize) -> String {
    let mut b = vec![0u8; bytes];
    getrandom::fill(&mut b).expect("system randomness");
    b.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn digest(token: &str) -> String {
    Blake2s256::digest(token.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

fn hash(password: String) -> Result<String, String> {
    let mut salt = [0u8; 16];
    getrandom::fill(&mut salt).map_err(|e| e.to_string())?;
    let salt = SaltString::encode_b64(&salt).map_err(|e| e.to_string())?;
    Ok(Argon2::default().hash_password(password.as_bytes(), &salt).map_err(|e| e.to_string())?.to_string())
}

fn verify(password: String, hash: &str) -> bool {
    PasswordHash::new(hash).is_ok_and(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok())
}

pub fn check_strength(p: &str) -> Result<(), String> {
    if p.chars().count() < 8 { Err("Use at least 8 characters".into()) } else { Ok(()) }
}

/// The password that was chosen in the installer.
fn given(file: &Path) -> Result<Option<String>, String> {
    let note = file.with_extension("first-password");
    let Ok(password) = fs::read_to_string(&note) else { return Ok(None) };
    let password = password.trim_end_matches(['\r', '\n']);
    check_strength(password)?;
    let hash = hash(password.to_string())?;
    write_atomic(file, hash.as_bytes()).map_err(|e| e.to_string())?;
    fs::remove_file(note).map_err(|e| e.to_string())?;
    Ok(Some(hash))
}

impl Auth {
    pub fn new(file: PathBuf) -> Result<Self, String> {
        let hash = match fs::read_to_string(&file) {
            Ok(h) => Some(h.trim().to_string()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => given(&file)?,
            Err(e) => return Err(e.to_string()),
        };
        // Without a code, whoever opened the page first on the LAN could claim it.
        let code = hash.is_none().then(|| random_token(4).to_uppercase());
        let sessions = fs::read(file.with_extension("sessions")).ok().and_then(|s| serde_json::from_slice(&s).ok()).unwrap_or_default();
        Ok(Auth {
            file,
            hash: RefCell::new(hash),
            code: RefCell::new(code),
            sessions: RefCell::new(sessions),
            gate: Mutex::default(),
            outside: Mutex::default(),
            guesses: RefCell::default(),
        })
    }

    pub fn setup_code(&self) -> Option<String> {
        self.code.borrow().clone()
    }

    pub fn is_open(&self) -> bool {
        self.hash.borrow().as_deref() == Some(NO_PASSWORD)
    }

    pub fn needs_setup(&self) -> bool {
        self.hash.borrow().is_none()
    }

    fn open_session(&self) -> String {
        let t = random_token(32);
        self.sessions.borrow_mut().insert(digest(&t), now() + SESSION_SECS);
        self.keep_sessions();
        t
    }

    fn keep_sessions(&self) {
        let mut all = self.sessions.borrow_mut();
        all.retain(|_, end| *end > now());
        let text = serde_json::to_vec(&*all).unwrap_or_default();
        if let Err(e) = write_atomic(&self.file.with_extension("sessions"), &text) {
            eprintln!("[dashboard] couldn't save the sessions: {e}");
        }
    }

    pub fn valid(&self, token: &str) -> bool {
        self.sessions.borrow().get(&digest(token)).is_some_and(|end| *end > now())
    }

    /// Start the session's time over, at most once a day. Says whether it did.
    pub fn renew(&self, token: &str) -> bool {
        let end = now() + SESSION_SECS;
        let due = self.sessions.borrow().get(&digest(token)).is_some_and(|old| *old > now() && *old + 24 * 3600 < end);
        if due {
            self.sessions.borrow_mut().insert(digest(token), end);
            self.keep_sessions();
        }
        due
    }

    pub fn logout(&self, token: &str) {
        self.sessions.borrow_mut().remove(&digest(token));
        self.keep_sessions();
    }

    pub async fn setup(&self, code: &str, password: &str) -> Result<String, String> {
        let _g = self.gate.lock().await;
        if !self.needs_setup() {
            return Err("The login already exists".into());
        }
        if self.setup_code().is_none_or(|c| c != code.trim().to_uppercase()) {
            sleep(Duration::from_secs(1)).await;
            return Err("That setup code is wrong".into());
        }
        self.store(password).await?;
        *self.code.borrow_mut() = None;
        Ok(self.open_session())
    }

    async fn store(&self, password: &str) -> Result<(), String> {
        check_strength(password)?;
        let password = password.to_string();
        self.keep(spawn_blocking(move || hash(password)).await.map_err(|e| e.to_string())??)
    }

    fn keep(&self, h: String) -> Result<(), String> {
        write_atomic(&self.file, h.as_bytes()).map_err(|e| e.to_string())?;
        *self.hash.borrow_mut() = Some(h);
        Ok(())
    }

    async fn check(&self, password: &str) -> Result<(), String> {
        let h = self.hash.borrow().clone().ok_or("Create your login first")?;
        let password = password.to_string();
        if spawn_blocking(move || verify(password, &h)).await.map_err(|e| e.to_string())? {
            return Ok(());
        }
        sleep(Duration::from_secs(1)).await;
        Err("Wrong password".into())
    }

    /// The password again, before something that matters.
    pub async fn confirm(&self, password: &str) -> Result<(), String> {
        let _g = self.gate.lock().await;
        self.check(password).await
    }

    /// From an address on the internet. Says as well whether that address has to wait from now on.
    pub async fn login_from(&self, address: &str, password: &str) -> (Result<String, String>, bool) {
        let _g = self.outside.lock().await;
        self.guesses.borrow_mut().retain(|_, (_, last)| *last + WAIT_SECS > now());
        let before = self.guesses.borrow().get(address).map_or(0, |(n, _)| *n);
        if before >= GUESSES {
            return (Err("Too many wrong passwords. Try again in 15 minutes".into()), false);
        }
        if let Err(e) = self.check(password).await {
            self.guesses.borrow_mut().insert(address.into(), (before + 1, now()));
            return (Err(e), before + 1 == GUESSES);
        }
        self.guesses.borrow_mut().remove(address);
        (Ok(self.open_session()), false)
    }

    pub async fn login(&self, password: &str) -> Result<String, String> {
        let _g = self.gate.lock().await;
        self.check(password).await?;
        Ok(self.open_session())
    }

    /// Signs every other browser out. An empty new password turns the login off.
    pub async fn change(&self, old: &str, new: &str) -> Result<String, String> {
        let _g = self.gate.lock().await;
        if !self.is_open() {
            self.check(old).await?;
        }
        if new.is_empty() {
            self.keep(NO_PASSWORD.into())?;
        } else {
            self.store(new).await?;
        }
        self.sessions.borrow_mut().clear();
        Ok(self.open_session())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn setup_once_then_login_and_change() {
        gateway_runtime::Runtime::simulated().unwrap().block_on(walk_through()).unwrap();
    }

    async fn walk_through() {
        let f = std::env::temp_dir().join(random_token(8));
        let a = Auth::new(f.clone()).unwrap();
        let code = a.setup_code().unwrap();
        assert!(a.login("anything").await.is_err());
        assert!(a.setup("WRONG", "longenough").await.is_err());
        assert!(a.setup(&code, "short").await.is_err());
        let t = a.setup(&code, "longenough").await.unwrap();
        assert!(a.valid(&t) && !a.valid("") && a.setup_code().is_none());
        assert!(a.setup(&code, "takeover1").await.is_err());
        assert!(!a.renew(&t) && !a.renew(""));
        a.sessions.borrow_mut().insert(digest(&t), now() + 9);
        assert!(a.renew(&t) && a.sessions.borrow()[&digest(&t)] > now() + 9);
        let b = Auth::new(f.clone()).unwrap();
        assert!(b.valid(&t) && !b.needs_setup() && b.login("longenough").await.is_ok() && b.login("nope").await.is_err());
        for i in 1..=GUESSES {
            let (result, waits) = b.login_from("1.2.3.4", "nope").await;
            assert!(result.is_err() && waits == (i == GUESSES));
        }
        assert!(b.login_from("1.2.3.4", "longenough").await.0.is_err() && b.login_from("5.6.7.8", "longenough").await.0.is_ok());
        assert!(b.login("longenough").await.is_ok());
        let t2 = a.change("longenough", "another-one").await.unwrap();
        assert!(!a.valid(&t) && a.valid(&t2));
        assert!(a.change("wrong", "").await.is_err() && !a.is_open());
        a.change("another-one", "").await.unwrap();
        let c = Auth::new(f.clone()).unwrap();
        assert!(c.is_open() && !c.needs_setup() && c.login("none").await.is_err());
        c.change("", "back-again").await.unwrap();
        assert!(!c.is_open() && c.login("back-again").await.is_ok());
        let _ = (fs::remove_file(f.with_extension("sessions")), fs::remove_file(&f));
        fs::write(f.with_extension("first-password"), "from-the-installer\n").unwrap();
        let d = Auth::new(f.clone()).unwrap();
        assert!(!d.needs_setup() && d.login("from-the-installer").await.is_ok() && !f.with_extension("first-password").exists());
        let _ = (fs::remove_file(f.with_extension("sessions")), fs::remove_file(f));
    }
}
