//! Finds line ends in the streams from Clash and Docker, which every log line and traffic sample goes through.

#[cfg(target_arch = "x86_64")]
std::arch::global_asm!(include_str!("newline.s"));

#[cfg(target_arch = "x86_64")]
unsafe extern "sysv64" {
    fn gateway_find_newline(text: *const u8, length: usize) -> usize;
}

pub fn find(text: &[u8]) -> Option<usize> {
    #[cfg(target_arch = "x86_64")]
    // SAFETY: it reads only the `length` bytes from `text`, keeps to the calling convention and changes nothing.
    let at = unsafe { gateway_find_newline(text.as_ptr(), text.len()) };
    #[cfg(not(target_arch = "x86_64"))]
    let at = text.iter().position(|b| *b == b'\n').unwrap_or(text.len());
    (at < text.len()).then_some(at)
}

#[cfg(test)]
mod tests {
    use super::find;

    #[test]
    fn agrees_with_the_plain_way() {
        for length in 0..70 {
            for end in 0..=length {
                // At every alignment, with a line end just outside that must not be seen.
                for start in 0..16 {
                    let mut all = vec![b'\n'; start + length + 16];
                    all[start..start + length].fill(b'x');
                    if end < length {
                        all[start + end..start + length].fill(b'\n');
                    }
                    let text = &all[start..start + length];
                    assert_eq!(find(text), text.iter().position(|b| *b == b'\n'));
                }
            }
        }
    }
}
