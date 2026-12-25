use std::io::Write;
use std::pin::Pin;
use std::task::{Context, Poll};

/// A plain writer in the place of an agent's stdin: a write that waits holds the runtime's thread,
/// which is what a test of a write that waits is for.
pub(crate) struct AtOnce<W>(pub(crate) W);

impl<W: Write + Unpin> tokio::io::AsyncWrite for AtOnce<W> {
    fn poll_write(
        mut self: Pin<&mut Self>,
        _: &mut Context<'_>,
        bytes: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        Poll::Ready(self.0.write(bytes))
    }

    fn poll_flush(mut self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Poll::Ready(self.0.flush())
    }

    fn poll_shutdown(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Poll::Ready(Ok(()))
    }
}
