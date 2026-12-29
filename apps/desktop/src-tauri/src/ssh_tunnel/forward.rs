use std::collections::VecDeque;
use std::future::{poll_fn, Future};
use std::io::{self, ErrorKind, Read, Write};
use std::net::Shutdown;
use std::pin::Pin;
use std::task::{Context, Poll};

use ssh2::{BlockDirections, Channel, Session};
use tokio::io::{Interest, ReadBuf};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;

const BUFFER: usize = 32 * 1024;

/// Carries every connection of a tunnel over its one SSH session, in a single task.
///
/// libssh2 is not concurrent below the channel level: a packet that was only partly sent has to be finished by
/// repeating the call that started it, before any other call on the session. One owner keeps that order, and the
/// session never blocks, so a slow connection cannot hold up the others.
pub(super) struct Forwarder {
    // Dropped first: with the socket closed, freeing the channels and the session cannot stop halfway to wait for it.
    _hang_up: HangUp,
    connections: Vec<Connection>,
    waiting: VecDeque<TcpStream>,
    link: Link,
    listener: Option<TcpListener>,
    dropped: oneshot::Receiver<()>,
    destination: (String, u16),
}

struct HangUp(std::net::TcpStream);

impl Drop for HangUp {
    fn drop(&mut self) {
        let _ = self.0.shutdown(Shutdown::Both);
    }
}

impl Forwarder {
    pub(super) fn new(
        session: Session,
        socket: std::net::TcpStream,
        listener: TcpListener,
        destination: (String, u16),
        dropped: oneshot::Receiver<()>,
    ) -> io::Result<Self> {
        session.set_blocking(false);
        socket.set_nonblocking(true)?;
        socket.set_nodelay(true)?;
        Ok(Self {
            _hang_up: HangUp(socket.try_clone()?),
            connections: Vec::new(),
            waiting: VecDeque::new(),
            link: Link {
                session,
                socket: TcpStream::from_std(socket)?,
            },
            listener: Some(listener),
            dropped,
            destination,
        })
    }

    pub(super) async fn run(mut self) {
        while !self.finished() {
            let mut moved = false;
            for connection in &mut self.connections {
                moved |= connection.advance(&self.link).await;
            }
            self.connections.retain(|c| c.stage != Stage::Closed);
            // Last, because an answer to it that an earlier call read off the socket is only noticed here.
            moved |= self.open_next().await;

            if moved || self.connections.iter().any(Connection::has_queued_input) {
                tokio::task::yield_now().await;
            } else {
                poll_fn(|cx| self.poll_ready(cx)).await;
            }
        }
    }

    fn finished(&self) -> bool {
        self.listener.is_none()
            && self.waiting.is_empty()
            && self.connections.iter().all(|c| c.stage == Stage::Closing)
    }

    /// libssh2 opens one channel at a time per session.
    async fn open_next(&mut self) -> bool {
        if self.waiting.is_empty() {
            return false;
        }
        let (host, port) = &self.destination;
        let session = &self.link.session;
        let opened = self
            .link
            .call(|| Ok(session.channel_direct_tcpip(host, *port, None)?))
            .await;
        if is_would_block(&opened) {
            return false;
        }
        let local = self.waiting.pop_front();
        if let (Some(local), Ok(channel)) = (local, opened) {
            self.connections.push(Connection::new(local, channel));
        }
        true
    }

    fn poll_ready(&mut self, cx: &mut Context<'_>) -> Poll<()> {
        let mut ready = false;
        if let Some(listener) = &self.listener {
            match listener.poll_accept(cx) {
                Poll::Ready(Ok((local, _))) => {
                    local.set_nodelay(true).ok();
                    self.waiting.push_back(local);
                    ready = true;
                }
                Poll::Ready(Err(_)) => {
                    self.listener = None;
                    ready = true;
                }
                Poll::Pending => {}
            }
        }
        if self.listener.is_some() && Pin::new(&mut self.dropped).poll(cx).is_ready() {
            self.listener = None;
            ready = true;
        }
        // While every connection waits for its client, unread input stays in the socket and would wake this for nothing.
        if !self.waiting.is_empty() || self.connections.iter().any(Connection::needs_link) {
            ready |= self.link.poll_input(cx).is_ready();
        }
        for connection in &self.connections {
            ready |= connection.poll_local(cx).is_ready();
        }
        if ready {
            Poll::Ready(())
        } else {
            Poll::Pending
        }
    }
}

struct Link {
    session: Session,
    /// The session's own socket, held a second time to wait on it.
    socket: TcpStream,
}

impl Link {
    /// Runs a session call, repeating it while part of its packet is unsent. `WouldBlock` then only ever means it
    /// waits for the server.
    async fn call<T>(&self, mut operation: impl FnMut() -> io::Result<T>) -> io::Result<T> {
        let mut result = operation();
        while is_would_block(&result) && self.has_unsent_output() {
            self.socket.writable().await?;
            let _ = self.socket.try_io(Interest::WRITABLE, || {
                result = operation();
                if is_would_block(&result) && self.has_unsent_output() {
                    Err(ErrorKind::WouldBlock.into())
                } else {
                    Ok(())
                }
            });
        }
        result
    }

    fn has_unsent_output(&self) -> bool {
        matches!(
            self.session.block_directions(),
            BlockDirections::Outbound | BlockDirections::Both
        )
    }

    fn poll_input(&self, cx: &mut Context<'_>) -> Poll<io::Result<usize>> {
        let mut byte = [0; 1];
        self.socket.poll_peek(cx, &mut ReadBuf::new(&mut byte))
    }
}

#[derive(PartialEq)]
enum Stage {
    Open,
    /// The server has sent everything; the client has not taken all of it yet.
    Draining,
    Closing,
    Closed,
}

struct Connection {
    local: TcpStream,
    channel: Channel,
    to_server: Buffer,
    to_client: Buffer,
    stage: Stage,
}

impl Connection {
    fn new(local: TcpStream, channel: Channel) -> Self {
        Self {
            local,
            channel,
            to_server: Buffer::new(),
            to_client: Buffer::new(),
            stage: Stage::Open,
        }
    }

    async fn advance(&mut self, link: &Link) -> bool {
        let moved = match self.stage {
            Stage::Open => self.send(link).await | self.receive(link).await,
            Stage::Draining => self.deliver(),
            Stage::Closing | Stage::Closed => false,
        };
        if self.stage == Stage::Draining && self.to_client.is_empty() {
            self.stage = Stage::Closing;
        }
        if self.stage == Stage::Closing {
            let channel = &mut self.channel;
            let closed = link.call(|| Ok(channel.close()?)).await;
            if !is_would_block(&closed) {
                self.stage = Stage::Closed;
            }
        }
        moved
    }

    async fn send(&mut self, link: &Link) -> bool {
        let mut moved = false;
        if self.to_server.is_empty() {
            match self.to_server.fill(|space| self.local.try_read(space)) {
                Ok(0) => {
                    self.stage = Stage::Closing;
                    return true;
                }
                Ok(_) => moved = true,
                Err(error) if error.kind() == ErrorKind::WouldBlock => return false,
                Err(_) => {
                    self.stage = Stage::Closing;
                    return true;
                }
            }
        }
        let channel = &mut self.channel;
        let bytes = self.to_server.filled();
        match link.call(|| channel.write(bytes)).await {
            Ok(sent) => {
                self.to_server.consume(sent);
                moved |= sent > 0;
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => {}
            // What the server already sent, such as the error that made it hang up, is still delivered.
            Err(_) => {
                self.stage = Stage::Draining;
                moved = true;
            }
        }
        moved
    }

    async fn receive(&mut self, link: &Link) -> bool {
        let mut moved = self.deliver();
        if self.stage != Stage::Open || !self.to_client.is_empty() {
            return moved;
        }
        let channel = &mut self.channel;
        let mut buffer = std::mem::take(&mut self.to_client.bytes);
        let received = link.call(|| channel.read(&mut buffer)).await;
        self.to_client.bytes = buffer;
        match received {
            Err(error) if error.kind() == ErrorKind::WouldBlock => {}
            Ok(0) | Err(_) => {
                self.stage = Stage::Draining;
                moved = true;
            }
            Ok(count) => {
                self.to_client.hold(count);
                self.deliver();
                moved = true;
            }
        }
        moved
    }

    fn deliver(&mut self) -> bool {
        if self.to_client.is_empty() {
            return false;
        }
        match self.local.try_write(self.to_client.filled()) {
            Ok(written) => {
                self.to_client.consume(written);
                written > 0
            }
            Err(error) if error.kind() == ErrorKind::WouldBlock => false,
            Err(_) => {
                self.stage = Stage::Closing;
                true
            }
        }
    }

    /// Input for this channel that a call for another one took off the socket, which will not become readable for it
    /// again.
    fn has_queued_input(&self) -> bool {
        self.stage == Stage::Open
            && ((self.to_client.is_empty()
                && (self.channel.read_window().available > 0 || self.channel.eof()))
                || (!self.to_server.is_empty() && self.channel.write_window().remaining > 0))
    }

    fn needs_link(&self) -> bool {
        match self.stage {
            Stage::Open => self.to_client.is_empty() || !self.to_server.is_empty(),
            Stage::Closing => true,
            Stage::Draining | Stage::Closed => false,
        }
    }

    fn poll_local(&self, cx: &mut Context<'_>) -> Poll<()> {
        let reads = self.stage == Stage::Open
            && self.to_server.is_empty()
            && self.local.poll_read_ready(cx).is_ready();
        let writes = !self.to_client.is_empty()
            && self.stage != Stage::Closing
            && self.local.poll_write_ready(cx).is_ready();
        if reads || writes {
            Poll::Ready(())
        } else {
            Poll::Pending
        }
    }
}

struct Buffer {
    bytes: Vec<u8>,
    start: usize,
    end: usize,
}

impl Buffer {
    fn new() -> Self {
        Self {
            bytes: vec![0; BUFFER],
            start: 0,
            end: 0,
        }
    }

    fn is_empty(&self) -> bool {
        self.start == self.end
    }

    fn filled(&self) -> &[u8] {
        &self.bytes[self.start..self.end]
    }

    fn fill(&mut self, read: impl FnOnce(&mut [u8]) -> io::Result<usize>) -> io::Result<usize> {
        let count = read(&mut self.bytes)?;
        self.hold(count);
        Ok(count)
    }

    fn hold(&mut self, count: usize) {
        self.start = 0;
        self.end = count;
    }

    fn consume(&mut self, count: usize) {
        self.start += count;
    }
}

fn is_would_block<T>(result: &io::Result<T>) -> bool {
    matches!(result, Err(error) if error.kind() == ErrorKind::WouldBlock)
}
