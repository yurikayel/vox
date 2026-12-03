//! Thread-safe peer registry with non-blocking bounded fan-out (LAN-09 mitigation).

use std::collections::hash_map::RandomState;
use std::collections::HashMap;
use std::hash::{BuildHasher, Hasher};
use std::io::Write;
use std::net::{Shutdown, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, RwLock};
use std::thread;

use crate::json::JsonValue;
use crate::relay_store::sha256_hex;
use crate::ws::{make_frame, OP_TEXT};

/// Default per-peer outbound frame queue capacity (`VOX_SIGNAL_MAX_OUTBOUND_QUEUE`).
pub const DEFAULT_MAX_OUTBOUND_QUEUE: usize = 256;

/// Shared immutable WebSocket frame bytes for O(1) fan-out across peers.
pub type SharedFrame = Arc<Vec<u8>>;

/// Outbound handle to a connected peer's non-blocking writer queue.
#[derive(Clone)]
pub struct PeerSender {
    tx: SyncSender<SharedFrame>,
}

impl PeerSender {
    /// Spawns a dedicated writer thread draining a bounded channel onto `stream`.
    pub fn spawn(stream: TcpStream, capacity: usize) -> Self {
        let (tx, rx) = mpsc::sync_channel::<SharedFrame>(capacity.max(1));
        let _ = thread::Builder::new()
            .name("vox-ws-writer".to_string())
            .spawn(move || writer_loop(stream, rx));
        Self { tx }
    }

    /// Enqueues a pre-encoded WebSocket frame without blocking the caller.
    ///
    /// Returns `false` if the peer disconnected or its bounded queue overflowed.
    pub fn try_send_frame(&self, frame: SharedFrame) -> bool {
        match self.tx.try_send(frame) {
            Ok(()) => true,
            Err(TrySendError::Full(_) | TrySendError::Disconnected(_)) => false,
        }
    }

    /// Encodes a JSON value into a text WebSocket frame and enqueues it without blocking.
    pub fn send_json(&self, value: &JsonValue) -> bool {
        let raw = value.to_json_string();
        self.try_send_frame(Arc::new(make_frame(raw.as_bytes(), OP_TEXT)))
    }
}

fn writer_loop(mut stream: TcpStream, rx: Receiver<SharedFrame>) {
    while let Ok(first) = rx.recv() {
        if stream.write_all(&first).is_err() {
            break;
        }
        while let Ok(next) = rx.try_recv() {
            if stream.write_all(&next).is_err() {
                let _ = stream.shutdown(Shutdown::Both);
                return;
            }
        }
        if stream.flush().is_err() {
            break;
        }
    }
    let _ = stream.shutdown(Shutdown::Both);
}

struct PeerEntry {
    conn_id: u64,
    sender: PeerSender,
    address: String,
    dm_pub: Option<JsonValue>,
    resume_token: String,
}

/// Outcome of an accepted registration.
#[derive(Debug, Clone, PartialEq)]
pub struct Registered {
    /// Peer IDs that were already connected.
    pub existing: Vec<String>,
    /// Token the owner must present to take this `peerId` over from another connection.
    pub resume_token: String,
    /// Address the relay actually holds for the peer (empty if none was accepted).
    pub address: String,
    /// Public DM key the relay actually holds for the peer.
    pub dm_pub: Option<JsonValue>,
}

/// Why a registration was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RegisterError {
    /// A live connection already owns the `peerId` and no valid token was given.
    PeerIdInUse,
    /// The registry lock was poisoned: an internal fault, not a claim on the `peerId`.
    Poisoned,
}

/// Builds a fresh 128-bit hex token: OS CSPRNG when readable, mixed through SHA-256 with
/// OS-keyed hasher state, a clock reading and a process-wide counter.
fn new_resume_token() -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let mut seed = Vec::with_capacity(96);
    #[cfg(unix)]
    {
        use std::io::Read;
        let mut os = [0u8; 32];
        if std::fs::File::open("/dev/urandom")
            .and_then(|mut f| f.read_exact(&mut os))
            .is_ok()
        {
            seed.extend_from_slice(&os);
        }
    }
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    for i in 0u64..4 {
        let mut hasher = RandomState::new().build_hasher();
        hasher.write_u64(i ^ n);
        hasher.write_u128(now);
        seed.extend_from_slice(&hasher.finish().to_le_bytes());
    }
    seed.extend_from_slice(&n.to_le_bytes());
    seed.extend_from_slice(&std::process::id().to_le_bytes());
    sha256_hex(&seed)[..32].to_string()
}

/// Compares two tokens without stopping at the first differing byte.
fn tokens_match(a: &str, b: &str) -> bool {
    a.len() == b.len()
        && a.bytes()
            .zip(b.bytes())
            .fold(0u8, |acc, (x, y)| acc | (x ^ y))
            == 0
}

/// Tells whether a peer other than `peer_id` is connected and already answers for `address`.
fn address_held_by_other(peers: &HashMap<String, PeerEntry>, address: &str, peer_id: &str) -> bool {
    !address.is_empty()
        && peers
            .iter()
            .any(|(pid, entry)| pid != peer_id && entry.address == address)
}

/// Thread-safe registry of active signaling peers.
#[derive(Default)]
pub struct PeerRegistry {
    peers: RwLock<HashMap<String, PeerEntry>>,
}

impl PeerRegistry {
    /// Creates an empty peer registry.
    pub fn new() -> Self {
        Self::default()
    }

    /// Returns the number of currently registered peers.
    pub fn peer_count(&self) -> usize {
        self.peers.read().map(|g| g.len()).unwrap_or(0)
    }

    /// Registers a peer; a `peer_id` live on another connection is taken over only with its token.
    pub fn register(
        &self,
        peer_id: String,
        conn_id: u64,
        sender: PeerSender,
        address: String,
        dm_pub: Option<JsonValue>,
        resume_token: Option<&str>,
    ) -> Result<Registered, RegisterError> {
        let Ok(mut guard) = self.peers.write() else {
            return Err(RegisterError::Poisoned);
        };
        if let Some(current) = guard.get(&peer_id) {
            let proven = resume_token.is_some_and(|t| tokens_match(t, &current.resume_token));
            if current.conn_id != conn_id && !proven {
                return Err(RegisterError::PeerIdInUse);
            }
        }
        let existing: Vec<String> = guard.keys().cloned().collect();
        let (address, dm_pub) = if address_held_by_other(&guard, &address, &peer_id) {
            // The connected owner keeps the address and key; the newcomer still joins the room.
            guard
                .get(&peer_id)
                .map(|entry| (entry.address.clone(), entry.dm_pub.clone()))
                .unwrap_or_default()
        } else {
            (address, dm_pub)
        };
        let resume_token = new_resume_token();
        guard.insert(
            peer_id,
            PeerEntry {
                conn_id,
                sender,
                address: address.clone(),
                dm_pub: dm_pub.clone(),
                resume_token: resume_token.clone(),
            },
        );
        Ok(Registered {
            existing,
            resume_token,
            address,
            dm_pub,
        })
    }

    /// Removes `peer_id` only if it is still owned by `conn_id`.
    pub fn unregister(&self, peer_id: &str, conn_id: u64) -> bool {
        let Ok(mut guard) = self.peers.write() else {
            return false;
        };
        if guard
            .get(peer_id)
            .is_some_and(|entry| entry.conn_id == conn_id)
        {
            guard.remove(peer_id);
            return true;
        }
        false
    }

    /// Returns a cloned sender for `peer_id`, if registered.
    pub fn get_sender(&self, peer_id: &str) -> Option<PeerSender> {
        self.peers
            .read()
            .ok()
            .and_then(|guard| guard.get(peer_id).map(|e| e.sender.clone()))
    }

    /// Builds the `addressMap` JSON object excluding `exclude_peer` and empty addresses.
    pub fn address_map_json(&self, exclude_peer: &str) -> JsonValue {
        let Ok(guard) = self.peers.read() else {
            return JsonValue::Object(Vec::new());
        };
        let mut entries = Vec::new();
        for (pid, entry) in guard.iter() {
            if pid != exclude_peer && !entry.address.is_empty() {
                let info = JsonValue::Object(vec![
                    ("peerId".to_string(), JsonValue::String(pid.clone())),
                    (
                        "dmPub".to_string(),
                        entry.dm_pub.clone().unwrap_or(JsonValue::Null),
                    ),
                ]);
                entries.push((entry.address.clone(), info));
            }
        }
        JsonValue::Object(entries)
    }

    /// Broadcasts a pre-encoded WebSocket frame to all peers except `sender_id` without blocking.
    pub fn broadcast_others(&self, sender_id: &str, frame: SharedFrame) {
        let targets: Vec<PeerSender> = match self.peers.read() {
            Ok(guard) => guard
                .iter()
                .filter(|(pid, _)| pid.as_str() != sender_id)
                .map(|(_, entry)| entry.sender.clone())
                .collect(),
            Err(_) => return,
        };
        for target in targets {
            let _ = target.try_send_frame(Arc::clone(&frame));
        }
    }
}
