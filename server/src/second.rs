//! The second step of signing in: a code from an app (RFC 6238), or a recovery code when the phone is gone.
use crate::auth::{digest, random_token};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};

const STEP_SECS: u64 = 30;
const RECOVERY_CODES: usize = 8;
const LETTERS: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

#[derive(Serialize, Deserialize, Clone)]
pub struct Second {
    secret: Vec<u8>,
    /// By hash, and gone once used.
    recovery: Vec<String>,
    /// A code works once, so one that was seen or caught on the way is worth nothing.
    used: u64,
}

#[derive(Debug, PartialEq)]
pub enum Answer {
    Right,
    /// Right, with this many recovery codes left.
    Recovered(usize),
    Again,
    Wrong,
}

fn sha1(parts: &[&[u8]]) -> [u8; 20] {
    parts.iter().fold(Sha1::new(), |h, part| h.chain_update(part)).finalize().into()
}

fn hmac(key: &[u8; 20], message: &[u8]) -> [u8; 20] {
    let pad = |with: u8| {
        let mut block = [with; 64];
        block.iter_mut().zip(key).for_each(|(b, k)| *b ^= k);
        block
    };
    sha1(&[&pad(0x5c), &sha1(&[&pad(0x36), message])])
}

fn code(key: &[u8; 20], step: u64) -> String {
    let h = hmac(key, &step.to_be_bytes());
    let at = usize::from(h[19] & 15);
    let number = u32::from_be_bytes([h[at] & 0x7f, h[at + 1], h[at + 2], h[at + 3]]);
    format!("{:06}", number % 1_000_000)
}

fn base32(bytes: &[u8]) -> String {
    let bit = |i: usize| bytes.get(i / 8).map_or(0, |b| b >> (7 - i % 8) & 1);
    (0..(bytes.len() * 8).div_ceil(5)).map(|c| LETTERS[(0..5).fold(0, |n, i| n << 1 | usize::from(bit(c * 5 + i)))] as char).collect()
}

fn plain(typed: &str) -> String {
    typed.chars().filter(char::is_ascii_alphanumeric).collect::<String>().to_lowercase()
}

impl Second {
    pub fn new() -> Self {
        let mut secret = vec![0; 20];
        getrandom::fill(&mut secret).expect("system randomness");
        Second { secret, recovery: vec![], used: 0 }
    }

    fn key(&self) -> [u8; 20] {
        self.secret.as_slice().try_into().unwrap_or_default()
    }

    pub fn secret(&self) -> String {
        base32(&self.secret)
    }

    pub fn link(&self) -> String {
        format!("otpauth://totp/Gateway?secret={}&issuer=Gateway", self.secret())
    }

    pub fn left(&self) -> usize {
        self.recovery.len()
    }

    /// New recovery codes. Only now can they be read.
    pub fn issue(&mut self) -> Vec<String> {
        let codes: Vec<String> = (0..RECOVERY_CODES).map(|_| random_token(5)).collect();
        self.recovery = codes.iter().map(|c| digest(c)).collect();
        codes.iter().map(|c| format!("{}-{}", &c[..5], &c[5..])).collect()
    }

    pub fn take(&mut self, typed: &str, now: u64) -> Answer {
        let typed = plain(typed);
        let (key, step) = (self.key(), now / STEP_SECS);
        // Phones are up to half a minute off.
        if let Some(step) = (step.saturating_sub(1)..=step + 1).find(|s| code(&key, *s) == typed) {
            if step <= self.used {
                return Answer::Again;
            }
            self.used = step;
            return Answer::Right;
        }
        let typed = digest(&typed);
        match self.recovery.iter().position(|c| *c == typed) {
            Some(i) => {
                self.recovery.remove(i);
                Answer::Recovered(self.left())
            }
            None => Answer::Wrong,
        }
    }

    #[cfg(test)]
    pub fn now(&self, now: u64) -> String {
        code(&self.key(), now / STEP_SECS)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known() -> Second {
        Second { secret: b"12345678901234567890".to_vec(), recovery: vec![], used: 0 }
    }

    /// From RFC 6238 and RFC 4648.
    #[test]
    fn matches_the_standard() {
        let key = known().key();
        for (time, expected) in [(59, "287082"), (1111111109, "081804"), (1234567890, "005924"), (20000000000, "353130")] {
            assert_eq!(code(&key, time / STEP_SECS), expected);
        }
        assert_eq!(known().secret(), "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        assert_eq!((base32(b"foobar"), base32(b"f")), ("MZXW6YTBOI".into(), "MY".into()));
    }

    #[test]
    fn every_code_works_once() {
        let mut s = known();
        assert_eq!((s.take("287 082", 59 + 30), s.take("287082", 59)), (Answer::Right, Answer::Again));
        assert_eq!((s.take("287082", 59 + 60), s.take("", 59), s.take("000000", 59)), (Answer::Wrong, Answer::Wrong, Answer::Wrong));
        let codes = s.issue();
        assert_eq!(codes.len(), RECOVERY_CODES);
        assert_eq!((s.take(&codes[3].to_uppercase(), 0), s.take(&codes[3], 0)), (Answer::Recovered(7), Answer::Wrong));
    }
}
