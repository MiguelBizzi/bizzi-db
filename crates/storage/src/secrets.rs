use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use keyring_core::api::CredentialStoreApi;
use thiserror::Error;

#[cfg(target_os = "macos")]
use apple_native_keyring_store::keychain::Store as PlatformStore;
#[cfg(windows)]
use windows_native_keyring_store::Store as PlatformStore;
#[cfg(all(unix, not(target_os = "macos")))]
use zbus_secret_service_keyring_store::Store as PlatformStore;

#[derive(Debug, Error)]
pub enum StorageError {
    #[error("{0}")]
    Message(String),
}

impl StorageError {
    pub fn msg(msg: impl Into<String>) -> Self {
        Self::Message(msg.into())
    }
}

pub trait SecretStore: Send + Sync {
    fn set_password(&self, connection_id: &str, password: &str) -> Result<(), StorageError>;
    fn get_password(&self, connection_id: &str) -> Result<Option<String>, StorageError>;
    fn delete_password(&self, connection_id: &str) -> Result<(), StorageError>;
}

#[derive(Clone)]
pub struct KeychainSecrets {
    service: String,
}

impl KeychainSecrets {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }
}

const PROBE_KEY: &str = "__bizzi_probe__";

const KEYCHAIN_UNAVAILABLE_LINUX: &str = "The system keyring is not available. Unlock or start your keyring (GNOME Keyring or KWallet) and try again.";

pub fn keychain_unavailable_message() -> &'static str {
    if cfg!(target_os = "linux") {
        KEYCHAIN_UNAVAILABLE_LINUX
    } else {
        "The system keychain is not available."
    }
}

// The keyring stores surface raw D-Bus strings on Linux when no Secret Service is running. `None` keeps the error's own text.
pub fn keychain_error_message(e: &keyring_core::Error) -> Option<String> {
    if cfg!(target_os = "linux")
        && matches!(
            e,
            keyring_core::Error::NoStorageAccess(_) | keyring_core::Error::PlatformFailure(_)
        )
    {
        Some(KEYCHAIN_UNAVAILABLE_LINUX.to_string())
    } else {
        None
    }
}

fn keychain_err(e: keyring_core::Error) -> StorageError {
    StorageError::msg(keychain_error_message(&e).unwrap_or_else(|| e.to_string()))
}

impl KeychainSecrets {
    // The Linux store holds a D-Bus connection. Opening one per call is what lets a keyring that
    // starts, or restarts, after the app be found without relaunching it.
    fn entry(&self, connection_id: &str) -> keyring_core::Result<keyring_core::Entry> {
        PlatformStore::new()?.build(&self.service, connection_id, None)
    }

    /// `Ok(None)` from the lookup means the keyring answered, so it is available.
    pub fn probe(&self) -> Result<(), StorageError> {
        self.get_password(PROBE_KEY).map(|_| ())
    }
}

impl SecretStore for KeychainSecrets {
    fn set_password(&self, connection_id: &str, password: &str) -> Result<(), StorageError> {
        let entry = self.entry(connection_id).map_err(keychain_err)?;
        entry.set_password(password).map_err(keychain_err)
    }

    fn get_password(&self, connection_id: &str) -> Result<Option<String>, StorageError> {
        let entry = self.entry(connection_id).map_err(keychain_err)?;
        match entry.get_password() {
            Ok(p) => Ok(Some(p)),
            Err(keyring_core::Error::NoEntry) => Ok(None),
            Err(e) => Err(keychain_err(e)),
        }
    }

    fn delete_password(&self, connection_id: &str) -> Result<(), StorageError> {
        let entry = self.entry(connection_id).map_err(keychain_err)?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring_core::Error::NoEntry) => Ok(()),
            Err(e) => Err(keychain_err(e)),
        }
    }
}

#[derive(Default)]
pub struct InMemorySecrets {
    inner: std::sync::Mutex<std::collections::HashMap<String, String>>,
}

impl SecretStore for InMemorySecrets {
    fn set_password(&self, connection_id: &str, password: &str) -> Result<(), StorageError> {
        self.inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?
            .insert(connection_id.to_string(), password.to_string());
        Ok(())
    }

    fn get_password(&self, connection_id: &str) -> Result<Option<String>, StorageError> {
        Ok(self
            .inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?
            .get(connection_id)
            .cloned())
    }

    fn delete_password(&self, connection_id: &str) -> Result<(), StorageError> {
        self.inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?
            .remove(connection_id);
        Ok(())
    }
}

pub struct FileSecrets {
    path: PathBuf,
    inner: Mutex<HashMap<String, String>>,
}

impl FileSecrets {
    pub fn open(path: &Path) -> Result<Self, StorageError> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| StorageError::msg(e.to_string()))?;
                #[cfg(unix)]
                restrict_unix_mode(parent, 0o700)?;
            }
        }
        let inner = if path.exists() {
            let data =
                std::fs::read_to_string(path).map_err(|e| StorageError::msg(e.to_string()))?;
            serde_json::from_str(&data).unwrap_or_default()
        } else {
            HashMap::new()
        };
        let store = Self {
            path: path.to_path_buf(),
            inner: Mutex::new(inner),
        };
        store.persist()?;
        Ok(store)
    }

    fn persist(&self) -> Result<(), StorageError> {
        let map = self
            .inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?;
        self.write_unlocked(&map)
    }

    fn write_unlocked(&self, map: &HashMap<String, String>) -> Result<(), StorageError> {
        let json = serde_json::to_string(map).map_err(|e| StorageError::msg(e.to_string()))?;
        std::fs::write(&self.path, json).map_err(|e| StorageError::msg(e.to_string()))?;
        #[cfg(unix)]
        restrict_unix_mode(&self.path, 0o600)?;
        Ok(())
    }
}

impl SecretStore for FileSecrets {
    fn set_password(&self, connection_id: &str, password: &str) -> Result<(), StorageError> {
        let mut map = self
            .inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?;
        map.insert(connection_id.to_string(), password.to_string());
        self.write_unlocked(&map)
    }

    fn get_password(&self, connection_id: &str) -> Result<Option<String>, StorageError> {
        Ok(self
            .inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?
            .get(connection_id)
            .cloned())
    }

    fn delete_password(&self, connection_id: &str) -> Result<(), StorageError> {
        let mut map = self
            .inner
            .lock()
            .map_err(|e| StorageError::msg(e.to_string()))?;
        map.remove(connection_id);
        self.write_unlocked(&map)
    }
}

#[cfg(unix)]
fn restrict_unix_mode(path: &Path, mode: u32) -> Result<(), StorageError> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode))
        .map_err(|e| StorageError::msg(e.to_string()))
}

pub struct DualSecretStore<K: SecretStore, L: SecretStore> {
    pub keychain: K,
    pub local: L,
}

impl<K: SecretStore, L: SecretStore> DualSecretStore<K, L> {
    pub fn new(keychain: K, local: L) -> Self {
        Self { keychain, local }
    }

    /// Reads the value back, because the caller deletes the only other copy next.
    fn set_keychain_confirmed(&self, key: &str, value: &str) -> Result<(), StorageError> {
        self.keychain.set_password(key, value)?;
        if self.keychain.get_password(key)?.as_deref() == Some(value) {
            Ok(())
        } else {
            Err(StorageError::msg(
                "The system keychain did not keep the password.",
            ))
        }
    }

    // The check avoids rewriting the secrets file on every read.
    fn remove_local(&self, key: &str) -> Result<(), StorageError> {
        if self.local.get_password(key)?.is_some() {
            self.local.delete_password(key)?;
        }
        Ok(())
    }

    pub fn set(&self, keychain_enabled: bool, key: &str, value: &str) -> Result<(), StorageError> {
        if !keychain_enabled {
            return self.local.set_password(key, value);
        }
        self.set_keychain_confirmed(key, value)?;
        // The password is saved; the next read retries a failed cleanup.
        let _ = self.remove_local(key);
        Ok(())
    }

    pub fn get(&self, keychain_enabled: bool, key: &str) -> Result<Option<String>, StorageError> {
        if !keychain_enabled {
            if let Some(value) = self.local.get_password(key)? {
                return Ok(Some(value));
            }
            let value = self.keychain.get_password(key)?;
            if let Some(value) = &value {
                self.local.set_password(key, value)?;
            }
            return Ok(value);
        }
        let value = match self.keychain.get_password(key)? {
            Some(value) => value,
            None => match self.local.get_password(key)? {
                Some(value) => {
                    self.set_keychain_confirmed(key, &value)?;
                    value
                }
                None => return Ok(None),
            },
        };
        // A failed cleanup must not block connecting; the next read retries it.
        let _ = self.remove_local(key);
        Ok(Some(value))
    }

    pub fn delete(&self, keychain_enabled: bool, key: &str) -> Result<(), StorageError> {
        if keychain_enabled {
            let _ = self.keychain.delete_password(key);
        }
        self.local.delete_password(key)
    }

    /// Overwrites local values: while the keychain was on, only its copy was kept up to date.
    pub fn copy_keychain_into_local(&self, keys: &[String]) -> Result<(), StorageError> {
        for key in keys {
            match self.keychain.get_password(key) {
                Ok(Some(value)) => self.local.set_password(key, &value)?,
                Ok(None) => {}
                Err(e) => {
                    if self.local.get_password(key)?.is_none() {
                        return Err(e);
                    }
                }
            }
        }
        Ok(())
    }

    /// Overwrites keychain values: while the keychain was off, only the local copy was kept up to
    /// date. Nothing is deleted until every write is confirmed, so a failure leaves the setting off
    /// with all its passwords in place.
    fn move_local_into_keychain(&self, keys: &[String]) -> Result<(), StorageError> {
        for key in keys {
            if let Some(value) = self.local.get_password(key)? {
                self.set_keychain_confirmed(key, &value)?;
            }
        }
        for key in keys {
            self.remove_local(key)?;
        }
        Ok(())
    }

    pub fn migrate(&self, keychain_enabled: bool, keys: &[String]) -> Result<(), StorageError> {
        if keychain_enabled {
            self.move_local_into_keychain(keys)
        } else {
            self.copy_keychain_into_local(keys)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_secrets_round_trip() {
        let store = InMemorySecrets::default();
        store.set_password("c1", "secret").unwrap();
        assert_eq!(store.get_password("c1").unwrap().as_deref(), Some("secret"));
        store.delete_password("c1").unwrap();
        assert_eq!(store.get_password("c1").unwrap(), None);
    }

    #[test]
    fn memory_secrets_overwrite_missing_and_idempotent_delete() {
        let store = InMemorySecrets::default();
        assert_eq!(store.get_password("missing").unwrap(), None);
        store.set_password("c1", "one").unwrap();
        store.set_password("c1", "two").unwrap();
        assert_eq!(store.get_password("c1").unwrap().as_deref(), Some("two"));
        store.delete_password("missing").unwrap();
        store.delete_password("c1").unwrap();
        store.delete_password("c1").unwrap();
        assert_eq!(store.get_password("c1").unwrap(), None);
    }

    #[test]
    fn file_secrets_round_trip_and_persist() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("secrets.json");
        {
            let store = FileSecrets::open(&path).unwrap();
            store.set_password("c1", "secret").unwrap();
            store.set_password("c1:ssh", "ssh-secret").unwrap();
        }
        let store = FileSecrets::open(&path).unwrap();
        assert_eq!(store.get_password("c1").unwrap().as_deref(), Some("secret"));
        assert_eq!(
            store.get_password("c1:ssh").unwrap().as_deref(),
            Some("ssh-secret")
        );
        store.delete_password("c1").unwrap();
        assert_eq!(store.get_password("c1").unwrap(), None);
    }

    #[cfg(unix)]
    #[test]
    fn file_secrets_are_owner_readable_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("secrets.json");
        FileSecrets::open(&path).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
    }

    #[test]
    fn dual_store_writes_preferred_and_reads_fallback() {
        let store = DualSecretStore::new(InMemorySecrets::default(), InMemorySecrets::default());
        store.set(false, "c1", "local").unwrap();
        assert_eq!(store.get(false, "c1").unwrap().as_deref(), Some("local"));
        assert_eq!(store.get(true, "c1").unwrap().as_deref(), Some("local"));

        store.set(true, "c1", "keychain").unwrap();
        assert_eq!(store.get(true, "c1").unwrap().as_deref(), Some("keychain"));
        assert_eq!(store.local.get_password("c1").unwrap(), None);
    }

    #[test]
    fn dual_store_migrate_copies_into_preferred_backend() {
        let store = DualSecretStore::new(InMemorySecrets::default(), InMemorySecrets::default());
        store.set(false, "c1", "local").unwrap();
        store.set(false, "c1:ssh", "ssh").unwrap();
        store
            .migrate(true, &["c1".into(), "c1:ssh".into()])
            .unwrap();
        assert_eq!(
            store.keychain.get_password("c1").unwrap().as_deref(),
            Some("local")
        );
        assert_eq!(
            store.keychain.get_password("c1:ssh").unwrap().as_deref(),
            Some("ssh")
        );

        store.delete(true, "c1").unwrap();
        assert_eq!(store.get(false, "c1").unwrap(), None);
        assert_eq!(store.get(true, "c1").unwrap(), None);
    }

    #[test]
    fn dual_store_reads_keychain_when_disabled_and_copies_local() {
        let store = DualSecretStore::new(InMemorySecrets::default(), InMemorySecrets::default());
        store.set(true, "c1", "from-keychain").unwrap();
        assert_eq!(
            store.get(false, "c1").unwrap().as_deref(),
            Some("from-keychain")
        );
        assert_eq!(
            store.local.get_password("c1").unwrap().as_deref(),
            Some("from-keychain")
        );
    }

    #[test]
    fn dual_store_never_writes_keychain_while_disabled() {
        let store = DualSecretStore::new(ReadOnlySecrets, InMemorySecrets::default());
        store.set(false, "c1", "local").unwrap();
        assert_eq!(store.get(false, "c1").unwrap().as_deref(), Some("local"));
        store.delete(false, "c1").unwrap();
        assert_eq!(store.get(false, "c1").unwrap(), None);
    }

    #[test]
    fn copy_keychain_into_local_surfaces_keychain_errors() {
        let store = DualSecretStore::new(FailingSecrets, InMemorySecrets::default());
        let err = store.copy_keychain_into_local(&["c1".into()]).unwrap_err();
        assert!(err.to_string().contains("locked"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn keyring_errors_read_as_one_message() {
        let expected = "The system keyring is not available. Unlock or start your keyring (GNOME Keyring or KWallet) and try again.";
        let no_storage = keyring_core::Error::NoStorageAccess(Box::new(std::io::Error::other(
            "org.freedesktop.DBus.Error.ServiceUnknown",
        )));
        let msg = keychain_error_message(&no_storage).unwrap();
        assert_eq!(msg, expected);
        assert!(!msg.contains("DBus"));
        let platform = keyring_core::Error::PlatformFailure(Box::new(std::io::Error::other(
            "org.freedesktop.DBus.Error.NoReply",
        )));
        assert_eq!(keychain_error_message(&platform).as_deref(), Some(expected));
    }

    #[cfg(not(target_os = "linux"))]
    #[test]
    fn keyring_errors_keep_their_text_off_linux() {
        let e = keyring_core::Error::PlatformFailure(Box::new(std::io::Error::other("boom")));
        assert_eq!(keychain_error_message(&e), None);
    }

    #[test]
    fn unrelated_keyring_errors_keep_their_text() {
        assert_eq!(
            keychain_error_message(&keyring_core::Error::TooLong("user".into(), 10)),
            None
        );
        assert_eq!(
            keychain_error_message(&keyring_core::Error::Invalid("a".into(), "b".into())),
            None
        );
    }

    fn memory_store() -> DualSecretStore<InMemorySecrets, InMemorySecrets> {
        DualSecretStore::new(InMemorySecrets::default(), InMemorySecrets::default())
    }

    #[test]
    fn enabling_the_keychain_removes_passwords_from_the_secrets_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("secrets.json");
        let store = DualSecretStore::new(
            InMemorySecrets::default(),
            FileSecrets::open(&path).unwrap(),
        );
        store.set(false, "c1", "db-secret").unwrap();
        store.set(false, "c1:ssh", "ssh-secret").unwrap();
        store
            .migrate(true, &["c1".into(), "c1:ssh".into()])
            .unwrap();

        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{}");
        assert_eq!(store.get(true, "c1").unwrap().as_deref(), Some("db-secret"));
        assert_eq!(
            store.get(true, "c1:ssh").unwrap().as_deref(),
            Some("ssh-secret")
        );
    }

    #[test]
    fn enabling_the_keychain_replaces_an_older_keychain_password() {
        let store = memory_store();
        store.keychain.set_password("c1", "old").unwrap();
        store.local.set_password("c1", "current").unwrap();
        store.migrate(true, &["c1".into()]).unwrap();
        assert_eq!(store.get(true, "c1").unwrap().as_deref(), Some("current"));
        assert_eq!(store.local.get_password("c1").unwrap(), None);
    }

    #[test]
    fn a_failed_keychain_write_keeps_every_local_password() {
        let store = DualSecretStore::new(RejectsKey::new("c2"), InMemorySecrets::default());
        store.local.set_password("c1", "one").unwrap();
        store.local.set_password("c2", "two").unwrap();
        assert!(store.migrate(true, &["c1".into(), "c2".into()]).is_err());
        assert!(store.get(true, "c2").is_err());
        assert!(store.set(true, "c2", "new").is_err());
        assert_eq!(
            store.local.get_password("c1").unwrap().as_deref(),
            Some("one")
        );
        assert_eq!(
            store.local.get_password("c2").unwrap().as_deref(),
            Some("two")
        );
    }

    #[test]
    fn an_unconfirmed_keychain_write_keeps_the_local_password() {
        let store = DualSecretStore::new(ForgetfulSecrets, InMemorySecrets::default());
        store.local.set_password("c1", "one").unwrap();
        assert!(store.migrate(true, &["c1".into()]).is_err());
        assert!(store.get(true, "c1").is_err());
        assert!(store.set(true, "c1", "new").is_err());
        assert_eq!(
            store.local.get_password("c1").unwrap().as_deref(),
            Some("one")
        );
    }

    #[test]
    fn reading_with_the_keychain_on_clears_a_leftover_local_password() {
        let store = memory_store();
        store.keychain.set_password("c1", "current").unwrap();
        store.local.set_password("c1", "leftover").unwrap();
        store.local.set_password("c2", "only-local").unwrap();
        assert_eq!(store.get(true, "c1").unwrap().as_deref(), Some("current"));
        assert_eq!(
            store.get(true, "c2").unwrap().as_deref(),
            Some("only-local")
        );
        assert_eq!(store.local.get_password("c1").unwrap(), None);
        assert_eq!(store.local.get_password("c2").unwrap(), None);
        assert_eq!(
            store.keychain.get_password("c2").unwrap().as_deref(),
            Some("only-local")
        );
    }

    #[test]
    fn disabling_the_keychain_copies_passwords_back() {
        let store = memory_store();
        store.set(false, "c1", "secret").unwrap();
        store.migrate(true, &["c1".into()]).unwrap();
        store.migrate(false, &["c1".into()]).unwrap();
        assert_eq!(
            store.local.get_password("c1").unwrap().as_deref(),
            Some("secret")
        );
    }

    #[test]
    fn disabling_the_keychain_replaces_a_leftover_local_password() {
        let store = memory_store();
        store.keychain.set_password("c1", "current").unwrap();
        store.local.set_password("c1", "leftover").unwrap();
        store.migrate(false, &["c1".into()]).unwrap();
        assert_eq!(store.get(false, "c1").unwrap().as_deref(), Some("current"));
    }

    #[test]
    fn disabling_an_unreadable_keychain_keeps_a_local_password() {
        let store = DualSecretStore::new(FailingSecrets, InMemorySecrets::default());
        store.local.set_password("c1", "local").unwrap();
        store.migrate(false, &["c1".into()]).unwrap();
        assert_eq!(store.get(false, "c1").unwrap().as_deref(), Some("local"));
    }

    struct RejectsKey {
        key: &'static str,
        inner: InMemorySecrets,
    }

    impl RejectsKey {
        fn new(key: &'static str) -> Self {
            Self {
                key,
                inner: InMemorySecrets::default(),
            }
        }
    }

    impl SecretStore for RejectsKey {
        fn set_password(&self, key: &str, value: &str) -> Result<(), StorageError> {
            if key == self.key {
                return Err(StorageError::msg("locked"));
            }
            self.inner.set_password(key, value)
        }
        fn get_password(&self, key: &str) -> Result<Option<String>, StorageError> {
            self.inner.get_password(key)
        }
        fn delete_password(&self, key: &str) -> Result<(), StorageError> {
            self.inner.delete_password(key)
        }
    }

    struct ForgetfulSecrets;

    impl SecretStore for ForgetfulSecrets {
        fn set_password(&self, _key: &str, _value: &str) -> Result<(), StorageError> {
            Ok(())
        }
        fn get_password(&self, _key: &str) -> Result<Option<String>, StorageError> {
            Ok(None)
        }
        fn delete_password(&self, _key: &str) -> Result<(), StorageError> {
            Ok(())
        }
    }

    struct ReadOnlySecrets;

    impl SecretStore for ReadOnlySecrets {
        fn set_password(&self, _key: &str, _value: &str) -> Result<(), StorageError> {
            panic!("keychain should not be written while disabled");
        }
        fn get_password(&self, _key: &str) -> Result<Option<String>, StorageError> {
            Ok(None)
        }
        fn delete_password(&self, _key: &str) -> Result<(), StorageError> {
            panic!("keychain should not be deleted while disabled");
        }
    }

    struct FailingSecrets;

    impl SecretStore for FailingSecrets {
        fn set_password(&self, _key: &str, _value: &str) -> Result<(), StorageError> {
            Ok(())
        }
        fn get_password(&self, _key: &str) -> Result<Option<String>, StorageError> {
            Err(StorageError::msg("locked"))
        }
        fn delete_password(&self, _key: &str) -> Result<(), StorageError> {
            Ok(())
        }
    }
}
