use std::path::PathBuf;

use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD};
use base64::Engine;
use db_core::{SshHostKeyInfo, SshHostKeyQuestion};
use sha2::{Digest, Sha256};
use ssh2::{CheckResult, KnownHostFileKind, MethodType, Session};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HostKey {
    algorithm: String,
    blob: Vec<u8>,
}

impl HostKey {
    /// The wire form of a public key starts with the length and name of its algorithm.
    fn from_blob(blob: &[u8]) -> Option<Self> {
        let (length, rest) = blob.split_first_chunk::<4>()?;
        let name = rest.get(..u32::from_be_bytes(*length) as usize)?;
        Some(Self {
            algorithm: std::str::from_utf8(name).ok()?.to_string(),
            blob: blob.to_vec(),
        })
    }

    pub fn parse(text: &str) -> Option<Self> {
        let (algorithm, key) = text.split_once(' ')?;
        let key = Self::from_blob(&STANDARD.decode(key).ok()?)?;
        (key.algorithm == algorithm).then_some(key)
    }

    pub fn info(&self) -> SshHostKeyInfo {
        SshHostKeyInfo {
            algorithm: self.algorithm.clone(),
            fingerprint: format!(
                "SHA256:{}",
                STANDARD_NO_PAD.encode(Sha256::digest(&self.blob))
            ),
        }
    }
}

impl std::fmt::Display for HostKey {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} {}", self.algorithm, STANDARD.encode(&self.blob))
    }
}

/// Where the keys the user already trusts come from.
#[derive(Default)]
pub struct HostKeys {
    /// The key accepted in this app. It decides alone, so an old line in `known_hosts` cannot
    /// bring back a key the user replaced.
    pub saved: Option<HostKey>,
    pub known_hosts: Option<PathBuf>,
}

impl HostKeys {
    pub(super) fn for_server(&self, session: &Session, host: &str, port: u16) -> Vec<HostKey> {
        if let Some(saved) = &self.saved {
            return vec![saved.clone()];
        }
        self.known_hosts
            .as_ref()
            .and_then(|path| std::fs::read(path).ok())
            .map(|file| known_hosts_keys(session, &String::from_utf8_lossy(&file), host, port))
            .unwrap_or_default()
    }
}

fn known_hosts_keys(session: &Session, file: &str, host: &str, port: u16) -> Vec<HostKey> {
    let host = host.to_lowercase();
    let name = match port {
        22 => host,
        _ => format!("[{host}]:{port}"),
    };
    let usable: Vec<&str> = host_key_methods(session)
        .into_iter()
        .map(key_algorithm)
        .collect();
    file.lines()
        .filter(|line| names_host(session, line, &name))
        .filter_map(|line| {
            let mut fields = line.split_whitespace().skip(1);
            HostKey::parse(&format!("{} {}", fields.next()?, fields.next()?))
        })
        // A server cannot be asked for these, so any other key would look like a changed one.
        .filter(|key| usable.contains(&key.algorithm.as_str()))
        .collect()
}

/// libssh2 only answers for one key at a time, but it knows how to read hashed names. Alone in the
/// list, a line that names the host answers "mismatch" to a key that cannot exist.
fn names_host(session: &Session, line: &str, name: &str) -> bool {
    let Ok(mut hosts) = session.known_hosts() else {
        return false;
    };
    hosts.read_str(line, KnownHostFileKind::OpenSSH).is_ok()
        && matches!(hosts.check(name, b"none"), CheckResult::Mismatch)
}

fn host_key_methods(session: &Session) -> Vec<&'static str> {
    session
        .supported_algs(MethodType::HostKey)
        .unwrap_or_default()
}

fn key_algorithm(method: &str) -> &str {
    match method {
        "rsa-sha2-256" | "rsa-sha2-512" => "ssh-rsa",
        other => other,
    }
}

/// Asks the server for a key of a type already trusted. A server has one key per type and would
/// otherwise pick another, which would look like a changed key.
pub(super) fn prefer_trusted(session: &Session, trusted: &[HostKey]) -> Result<(), ssh2::Error> {
    if trusted.is_empty() {
        return Ok(());
    }
    let mut methods = host_key_methods(session);
    methods.sort_by_key(|method| {
        !trusted
            .iter()
            .any(|key| key.algorithm == key_algorithm(method))
    });
    session.method_pref(MethodType::HostKey, &methods.join(","))
}

/// The key the server showed in the handshake.
pub(super) fn offered_key(session: &Session) -> Option<HostKey> {
    HostKey::from_blob(session.host_key()?.0)
}

pub(super) fn question(
    host: &str,
    port: u16,
    offered: &HostKey,
    trusted: &[HostKey],
) -> Option<SshHostKeyQuestion> {
    if trusted.contains(offered) {
        return None;
    }
    let replaced = trusted
        .iter()
        .find(|key| key.algorithm == offered.algorithm)
        .or(trusted.first());
    Some(SshHostKeyQuestion {
        host: host.to_string(),
        port,
        offered: offered.info(),
        trusted: replaced.map(HostKey::info),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str =
        "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIL+3cZ+e/ay8mJKKacirOFUznLZ+9yy2XDtCu541gPhu";
    // `ssh-keygen -H` over the same key for bastion.example.com and [bastion.example.com]:2222.
    const HASHED: &str = "|1|tZDOjvl38KG/3btc6QzW52Zf/b0=|MCVAWoapHtH/UPuIa0GadJZjwIU=";
    const HASHED_2222: &str = "|1|wXJ7e+fm3XDjt1Q3deAY/B+dCwM=|YpObNv2R+R+a+FnApD+kVkrpBcw=";
    const HOST: &str = "bastion.example.com";

    fn found(file: &str, host: &str, port: u16) -> usize {
        known_hosts_keys(&Session::new().unwrap(), file, host, port).len()
    }

    #[test]
    fn the_fingerprint_is_the_one_ssh_keygen_prints() {
        let info = HostKey::parse(KEY).unwrap().info();
        assert_eq!(info.algorithm, "ssh-ed25519");
        assert_eq!(
            info.fingerprint,
            "SHA256:fU2pYKrDIiKJjZLuSs1/4VdN+SlNvRdZi+B+FIPQzZQ"
        );
    }

    #[test]
    fn a_key_survives_being_stored_as_text() {
        assert_eq!(HostKey::parse(KEY).unwrap().to_string(), KEY);
        for broken in [
            "",
            "ssh-ed25519",
            "ssh-ed25519 !!",
            "ssh-ed25519 AAAA",
            &KEY[4..],
        ] {
            assert_eq!(HostKey::parse(broken), None, "{broken}");
        }
        let renamed = KEY.replacen("ssh-ed25519", "ssh-rsa", 1);
        assert_eq!(HostKey::parse(&renamed), None);
    }

    #[test]
    fn known_hosts_lines_are_matched_by_host_and_port() {
        let plain = format!("other,{HOST} {KEY} comment\n");
        assert_eq!(found(&plain, HOST, 22), 1);
        assert_eq!(found(&plain, "Bastion.Example.com", 22), 1);
        assert_eq!(found(&plain, HOST, 2222), 0);
        assert_eq!(found(&plain, "example.com", 22), 0);

        let with_port = format!("[{HOST}]:2222 {KEY}\n");
        assert_eq!(found(&with_port, HOST, 2222), 1);
        assert_eq!(found(&with_port, HOST, 22), 0);
    }

    #[test]
    fn hashed_known_hosts_lines_are_matched() {
        let file = format!("{HASHED} {KEY}\n{HASHED_2222} {KEY}\n");
        assert_eq!(found(&file, HOST, 22), 1);
        assert_eq!(found(&file, HOST, 2222), 1);
        assert_eq!(found(&file, "other", 22), 0);
    }

    #[test]
    fn lines_that_do_not_trust_a_key_are_skipped() {
        let file = format!(
            "# comment\n\nbroken\n{HOST} ssh-ed25519\n@revoked {HOST} {KEY}\n\
             @cert-authority {HOST} {KEY}\n{HOST} {KEY}\n"
        );
        assert_eq!(found(&file, HOST, 22), 1);
    }

    #[test]
    fn a_key_type_the_app_cannot_ask_for_is_skipped() {
        let blob = [&18u32.to_be_bytes()[..], b"ssh-from-elsewhere", &[0; 40]].concat();
        let file = format!("{HOST} ssh-from-elsewhere {}\n", STANDARD.encode(blob));
        assert_eq!(found(&file, HOST, 22), 0);
    }
}
