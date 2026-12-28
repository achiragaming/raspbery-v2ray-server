use crate::{
    clash::now,
    second::{Answer, Second},
    state::write_atomic,
};
use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
};
use blake2::{Blake2s256, Digest};
use gateway_runtime::{sleep, spawn_blocking, sync::Mutex};
use serde::{Deserialize, Serialize};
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

/// Who opened a session.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Visitor {
    /// Such as "Chrome on Windows".
    pub browser: String,
    /// The internet address, when it was opened from outside.
    pub from: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(from = "Kept")]
pub struct Session {
    end: u64,
    since: u64,
    seen: u64,
    #[serde(flatten)]
    visitor: Visitor,
}

/// A session used to be only the time it ends.
#[derive(Deserialize)]
#[serde(untagged)]
enum Kept {
    End(u64),
    Whole {
        end: u64,
        since: u64,
        seen: u64,
        #[serde(flatten)]
        visitor: Visitor,
    },
}

impl From<Kept> for Session {
    fn from(kept: Kept) -> Self {
        match kept {
            Kept::End(end) => Session { end, since: 0, seen: 0, visitor: Visitor::default() },
            Kept::Whole { end, since, seen, visitor } => Session { end, since, seen, visitor },
        }
    }
}

#[derive(Serialize)]
pub struct Listed {
    id: String,
    this: bool,
    #[serde(flatten)]
    session: Session,
}

pub struct Auth {
    file: PathBuf,
    hash: RefCell<Option<String>>,
    code: RefCell<Option<String>>,
    /// By the hash of their token, so that the file can't be used to sign in.
    sessions: RefCell<HashMap<String, Session>>,
    second: RefCell<Option<Second>>,
    /// Shown, but not proven to work yet.
    offered: RefCell<Option<Second>>,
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
/// Codes count together wherever they come from: whoever gets to one knows the password.
const CODES: &str = "codes";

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
        // Better locked than silently without its second step.
        let second = match fs::read(file.with_extension("second")) {
            Ok(bytes) => Some(serde_json::from_slice(&bytes).map_err(|e| format!("login.second: {e}"))?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(e) => return Err(e.to_string()),
        };
        Ok(Auth {
            file,
            second: RefCell::new(second),
            offered: RefCell::default(),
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

    fn open_session(&self, visitor: Visitor) -> String {
        let (t, now) = (random_token(32), now());
        self.sessions.borrow_mut().insert(digest(&t), Session { end: now + SESSION_SECS, since: now, seen: now, visitor });
        self.keep_sessions();
        t
    }

    fn keep_sessions(&self) {
        let mut all = self.sessions.borrow_mut();
        all.retain(|_, s| s.end > now());
        let text = serde_json::to_vec(&*all).unwrap_or_default();
        if let Err(e) = write_atomic(&self.file.with_extension("sessions"), &text) {
            eprintln!("[dashboard] couldn't save the sessions: {e}");
        }
    }

    pub fn valid(&self, token: &str) -> bool {
        let now = now();
        self.sessions.borrow_mut().get_mut(&digest(token)).filter(|s| s.end > now).map(|s| s.seen = now).is_some()
    }

    /// Start the session's time over, at most once a day. Says whether it did.
    pub fn renew(&self, token: &str, visitor: Visitor) -> bool {
        let (now, end) = (now(), now() + SESSION_SECS);
        let due = match self.sessions.borrow_mut().get_mut(&digest(token)) {
            Some(s) if s.end > now && (s.end + 24 * 3600 < end || s.visitor.browser.is_empty()) => {
                (s.end, s.seen, s.visitor) = (end, now, visitor);
                true
            }
            _ => false,
        };
        if due {
            self.keep_sessions();
        }
        due
    }

    pub fn logout(&self, token: &str) {
        self.sign_out(&digest(token));
    }

    /// The browsers that are signed in, the last one used first.
    pub fn sessions(&self, token: &str) -> Vec<Listed> {
        let (mine, now) = (digest(token), now());
        let all = self.sessions.borrow();
        let mut list: Vec<Listed> = all
            .iter()
            .filter(|(_, s)| s.end > now)
            .map(|(id, s)| Listed { id: id.clone(), this: *id == mine, session: s.clone() })
            .collect();
        list.sort_by_key(|l| (std::cmp::Reverse((l.this, l.session.seen, l.session.since)), l.id.clone()));
        list
    }

    pub fn sign_out(&self, id: &str) {
        self.sessions.borrow_mut().remove(id);
        self.keep_sessions();
    }

    pub fn sign_out_others(&self, token: &str) {
        let mine = digest(token);
        self.sessions.borrow_mut().retain(|id, _| *id == mine);
        self.keep_sessions();
    }

    /// Whether signing in takes a code, and how many recovery codes are left.
    pub fn second(&self) -> Option<usize> {
        self.second.borrow().as_ref().map(Second::left)
    }

    /// The secret and the link of a new second step. It counts once a code from it came back.
    pub async fn offer_second(&self, password: &str) -> Result<(String, String), String> {
        if self.is_open() {
            return Err("Set a password first".into());
        }
        if self.second().is_some() {
            return Err("Two-step sign-in is already on".into());
        }
        self.confirm(password).await?;
        let new = Second::new();
        let shown = (new.secret(), new.link());
        *self.offered.borrow_mut() = Some(new);
        Ok(shown)
    }

    /// The recovery codes, when the code is right.
    pub fn accept_second(&self, code: &str) -> Result<Vec<String>, String> {
        let mut new = self.offered.borrow().clone().ok_or("Start over")?;
        if new.take(code, now()) != Answer::Right {
            return Err("That code is wrong. If it keeps failing, check the time on your phone".into());
        }
        let codes = new.issue();
        self.keep_second(&new)?;
        *self.second.borrow_mut() = Some(new);
        *self.offered.borrow_mut() = None;
        Ok(codes)
    }

    pub async fn drop_second(&self, password: &str, code: &str) -> Result<(), String> {
        let _g = self.gate.lock().await;
        self.check(password).await?;
        self.prove(code).await?;
        fs::remove_file(self.file.with_extension("second")).map_err(|e| e.to_string())?;
        *self.second.borrow_mut() = None;
        Ok(())
    }

    fn keep_second(&self, second: &Second) -> Result<(), String> {
        let text = serde_json::to_vec(second).map_err(|e| e.to_string())?;
        write_atomic(&self.file.with_extension("second"), &text).map_err(|e| e.to_string())
    }

    fn wrong(&self, who: &str) -> u32 {
        let mut all = self.guesses.borrow_mut();
        all.retain(|_, (_, last)| *last + WAIT_SECS > now());
        all.get(who).map_or(0, |(n, _)| *n)
    }

    async fn prove(&self, code: &str) -> Result<(), String> {
        let before = self.wrong(CODES);
        if before >= GUESSES {
            return Err("Too many wrong codes. Try again in 15 minutes".into());
        }
        let Some(mut second) = self.second.borrow().clone() else { return Ok(()) };
        match second.take(code, now()) {
            Answer::Right | Answer::Recovered(_) => {
                // Written down first, or a restart would let the code in again.
                self.keep_second(&second)?;
                *self.second.borrow_mut() = Some(second);
                self.guesses.borrow_mut().remove(CODES);
                Ok(())
            }
            Answer::Again => Err("That code was used already. Wait for the next one".into()),
            Answer::Wrong => {
                self.guesses.borrow_mut().insert(CODES.into(), (before + 1, now()));
                sleep(Duration::from_secs(1)).await;
                Err("That code is wrong".into())
            }
        }
    }

    /// A session, or nothing when only the code is missing.
    async fn enter(&self, password: &str, code: &str, visitor: Visitor) -> Result<Option<String>, String> {
        self.check(password).await?;
        if self.second().is_some() {
            if code.trim().is_empty() {
                return Ok(None);
            }
            self.prove(code).await?;
        }
        Ok(Some(self.open_session(visitor)))
    }

    pub async fn setup(&self, code: &str, password: &str, visitor: Visitor) -> Result<String, String> {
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
        // A new login doesn't ask for the old one's phone.
        if self.second.take().is_some() {
            fs::remove_file(self.file.with_extension("second")).map_err(|e| e.to_string())?;
        }
        Ok(self.open_session(visitor))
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
    pub async fn login_from(&self, address: &str, password: &str, code: &str, visitor: Visitor) -> (Result<Option<String>, String>, bool) {
        let _g = self.outside.lock().await;
        let before = self.wrong(address);
        if before >= GUESSES {
            return (Err("Too many wrong passwords. Try again in 15 minutes".into()), false);
        }
        let result = self.enter(password, code, visitor).await;
        match result {
            Ok(Some(_)) => _ = self.guesses.borrow_mut().remove(address),
            Ok(None) => {}
            Err(_) => _ = self.guesses.borrow_mut().insert(address.into(), (before + 1, now())),
        }
        let waits = result.is_err() && before + 1 == GUESSES;
        (result, waits)
    }

    pub async fn login(&self, password: &str, code: &str, visitor: Visitor) -> Result<Option<String>, String> {
        let _g = self.gate.lock().await;
        self.enter(password, code, visitor).await
    }

    /// Signs every other browser out. An empty new password turns the login off.
    pub async fn change(&self, old: &str, new: &str, visitor: Visitor) -> Result<String, String> {
        let _g = self.gate.lock().await;
        if new.is_empty() && self.second().is_some() {
            return Err("Turn off two-step sign-in first".into());
        }
        if !self.is_open() {
            self.check(old).await?;
        }
        if new.is_empty() {
            self.keep(NO_PASSWORD.into())?;
        } else {
            self.store(new).await?;
        }
        self.sessions.borrow_mut().clear();
        Ok(self.open_session(visitor))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn me() -> Visitor {
        Visitor { browser: "Firefox on Linux".into(), from: None }
    }

    #[test]
    fn a_code_is_needed_once_the_second_step_is_on() {
        gateway_runtime::Runtime::simulated().unwrap().block_on(two_steps()).unwrap();
    }

    async fn two_steps() {
        let f = std::env::temp_dir().join(random_token(8));
        fs::write(&f, hash("longenough".into()).unwrap()).unwrap();
        // From before a session was more than its end.
        fs::write(f.with_extension("sessions"), json!({digest("old"): now() + SESSION_SECS}).to_string()).unwrap();
        let a = Auth::new(f.clone()).unwrap();
        assert!(a.valid("old") && a.renew("old", me()) && !a.renew("old", me()));
        assert!(a.accept_second("000000").is_err() && a.offer_second("nope").await.is_err());
        let (secret, link) = a.offer_second("longenough").await.unwrap();
        assert!(link.contains(&secret) && a.accept_second("nope").is_err() && a.second().is_none());
        let code = |shift| a.offered.borrow().as_ref().or(a.second.borrow().as_ref()).unwrap().now(now() + shift);
        let recovery = a.accept_second(&code(0)).unwrap();
        // The code that turned it on is spent, and a restart doesn't bring it back.
        let a = Auth::new(f.clone()).unwrap();
        let code = |shift| a.second.borrow().as_ref().unwrap().now(now() + shift);
        assert_eq!((a.second(), a.login("longenough", "", me()).await), (Some(8), Ok(None)));
        assert!(a.login("longenough", &code(0), me()).await.is_err() && a.login("nope", &code(30), me()).await.is_err());
        let t = a.login("longenough", &code(30), me()).await.unwrap().unwrap();
        let (outside, _) = a.login_from("1.2.3.4", "longenough", &recovery[0], me()).await;
        assert!(outside.unwrap().is_some() && a.second() == Some(7));
        assert!(a.change("longenough", "", me()).await.is_err());

        let list = a.sessions(&t);
        assert!(list.len() == 3 && list[0].this && !list[1].this);
        a.sign_out(&list[1].id);
        assert!(a.sessions(&t).len() == 2 && a.valid(&t));
        a.sign_out_others(&t);
        assert!(a.sessions(&t).len() == 1 && a.valid(&t) && !a.valid("old"));

        for _ in 0..GUESSES {
            assert!(a.login("longenough", "nope", me()).await.is_err());
        }
        assert!(a.login("longenough", &recovery[1], me()).await.unwrap_err().contains("15 minutes"));
        a.guesses.borrow_mut().clear();
        let kept = fs::read(f.with_extension("second")).unwrap();
        fs::remove_file(&f).unwrap();
        let b = Auth::new(f.clone()).unwrap();
        assert!(b.setup(&b.setup_code().unwrap(), "longenough", me()).await.is_ok() && b.second().is_none());
        assert!(!f.with_extension("second").exists());
        fs::write(f.with_extension("second"), kept).unwrap();
        assert!(a.drop_second("longenough", "").await.is_err() && a.drop_second("longenough", &recovery[1]).await.is_ok());
        let a = Auth::new(f.clone()).unwrap();
        assert!(a.second().is_none() && a.login("longenough", "", me()).await.unwrap().is_some());
        let _ = (fs::remove_file(f.with_extension("sessions")), fs::remove_file(f));
    }

    #[test]
    fn setup_once_then_login_and_change() {
        gateway_runtime::Runtime::simulated().unwrap().block_on(walk_through()).unwrap();
    }

    async fn walk_through() {
        let f = std::env::temp_dir().join(random_token(8));
        let a = Auth::new(f.clone()).unwrap();
        let code = a.setup_code().unwrap();
        assert!(a.login("anything", "", me()).await.is_err());
        assert!(a.setup("WRONG", "longenough", me()).await.is_err());
        assert!(a.setup(&code, "short", me()).await.is_err());
        let t = a.setup(&code, "longenough", me()).await.unwrap();
        assert!(a.valid(&t) && !a.valid("") && a.setup_code().is_none());
        assert!(a.setup(&code, "takeover1", me()).await.is_err());
        assert!(!a.renew(&t, me()) && !a.renew("", me()));
        a.sessions.borrow_mut().get_mut(&digest(&t)).unwrap().end = now() + 9;
        assert!(a.renew(&t, me()) && a.sessions.borrow()[&digest(&t)].end > now() + 9);
        let b = Auth::new(f.clone()).unwrap();
        assert!(
            b.valid(&t) && !b.needs_setup() && b.login("longenough", "", me()).await.is_ok() && b.login("nope", "", me()).await.is_err()
        );
        for i in 1..=GUESSES {
            let (result, waits) = b.login_from("1.2.3.4", "nope", "", me()).await;
            assert!(result.is_err() && waits == (i == GUESSES));
        }
        assert!(
            b.login_from("1.2.3.4", "longenough", "", me()).await.0.is_err()
                && b.login_from("5.6.7.8", "longenough", "", me()).await.0.is_ok()
        );
        assert!(b.login("longenough", "", me()).await.is_ok());
        let t2 = a.change("longenough", "another-one", me()).await.unwrap();
        assert!(!a.valid(&t) && a.valid(&t2));
        assert!(a.change("wrong", "", me()).await.is_err() && !a.is_open());
        a.change("another-one", "", me()).await.unwrap();
        let c = Auth::new(f.clone()).unwrap();
        assert!(c.is_open() && !c.needs_setup() && c.login("none", "", me()).await.is_err());
        c.change("", "back-again", me()).await.unwrap();
        assert!(!c.is_open() && c.login("back-again", "", me()).await.is_ok());
        let _ = (fs::remove_file(f.with_extension("sessions")), fs::remove_file(&f));
        fs::write(f.with_extension("first-password"), "from-the-installer\n").unwrap();
        let d = Auth::new(f.clone()).unwrap();
        assert!(!d.needs_setup() && d.login("from-the-installer", "", me()).await.is_ok() && !f.with_extension("first-password").exists());
        let _ = (fs::remove_file(f.with_extension("sessions")), fs::remove_file(f));
    }
}
