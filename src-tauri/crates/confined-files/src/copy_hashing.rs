//! One pass over the bytes of a file: they are hashed as they are copied. It opens nothing.

use sha2::{Digest, Sha256};

use crate::hex_digest;

#[expect(
    clippy::large_stack_arrays,
    reason = "a 64 KiB read buffer fits the stack of every thread that runs it"
)]
/// 64 KiB chunks keep a 200 MB scan out of resident memory.
pub fn copy_hashing(
    input: &mut impl std::io::Read,
    output: &mut impl std::io::Write,
) -> std::io::Result<(String, u64)> {
    let mut hasher = Sha256::new();
    let mut buffer = [0_u8; 64 * 1024];
    let mut length = 0_u64;
    loop {
        let read = match input.read(&mut buffer) {
            Ok(0) => break,
            Ok(read) => read,
            Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        let chunk = buffer.get(..read).ok_or_else(|| {
            std::io::Error::other("a read returned more bytes than the buffer holds")
        })?;
        hasher.update(chunk);
        output.write_all(chunk)?;
        length += read as u64;
    }
    Ok((hex_digest(&hasher.finalize()), length))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Stored library hashes stay valid only while this digest is byte-for-byte unchanged.
    #[test]
    fn copy_hashing_keeps_the_recorded_sha256_across_chunks() {
        let input: Vec<u8> = (0..200_000_u32).map(|i| (i % 251) as u8).collect();
        let mut copied = Vec::new();
        let (hash, length) = copy_hashing(&mut input.as_slice(), &mut copied).unwrap();
        assert_eq!(
            hash,
            "e24bc62381f1224fbbb74688663f8f9743b9680b193edd666835e97b06e730eb"
        );
        assert_eq!(length, 200_000);
        assert_eq!(copied, input);
    }
}
