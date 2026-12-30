//! The files in a backup or sync folder, and how they are packed.
//!
//! Every file is compressed, carries a checksum, and is written beside its final name first.
//! So a file that a cloud provider has only half delivered is noticed and never used.

use crate::vault::{Error, Result};
use argon2::Argon2;
use base64::{Engine, engine::general_purpose::STANDARD};
use chacha20poly1305::{KeyInit, XChaCha20Poly1305, XNonce, aead::{Aead, Payload}};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
};

pub(crate) type Key = [u8; 32];

const PLAIN: &[u8] = b"RNOTE1P";
const SEALED: &[u8] = b"RNOTE1S";
const FORMAT: u32 = 1;
/// Far beyond any vault, so a damaged file cannot fill the memory
const LARGEST: u64 = 4 << 30;

pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|_| Error::msg("macOS did not give out random numbers."))?;
    Ok(bytes)
}

fn seal(key: &Key, purpose: &str, data: &[u8]) -> Result<Vec<u8>> {
    let nonce = random::<24>()?;
    let cipher = XChaCha20Poly1305::new(key.into());
    let sealed = cipher.encrypt(&XNonce::from(nonce), Payload { msg: data, aad: purpose.as_bytes() }).map_err(|_| Error::msg("The file could not be encrypted."))?;
    Ok([&nonce[..], &sealed].concat())
}

fn unseal(key: &Key, purpose: &str, data: &[u8]) -> Option<Vec<u8>> {
    let (nonce, sealed) = data.split_first_chunk::<24>()?;
    XChaCha20Poly1305::new(key.into()).decrypt(&XNonce::from(*nonce), Payload { msg: sealed, aad: purpose.as_bytes() }).ok()
}

/// `purpose` is the name of the file, so an encrypted file cannot pass for another one.
pub(crate) fn pack(data: &[u8], key: Option<&Key>, purpose: &str) -> Result<Vec<u8>> {
    let mut deflate = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
    deflate.write_all(data)?;
    let body = deflate.finish()?;
    let body = [Sha256::digest(&body).as_slice(), &body].concat();
    Ok(match key {
        Some(key) => [SEALED, &seal(key, purpose, &body)?].concat(),
        None => [PLAIN, &body].concat(),
    })
}

pub(crate) fn unpack(file: &[u8], key: Option<&Key>, purpose: &str) -> Result<Vec<u8>> {
    let damaged = || Error::msg("The file is incomplete or damaged.");
    let body = if let Some(sealed) = file.strip_prefix(SEALED) {
        let key = key.ok_or_else(|| Error::msg("This file is encrypted. Unlock the folder with its password first."))?;
        unseal(key, purpose, sealed).ok_or_else(damaged)?
    } else if key.is_some() {
        // Everything in an encrypted folder is encrypted, anything else was put there by someone else
        return Err(damaged());
    } else {
        file.strip_prefix(PLAIN).ok_or_else(damaged)?.to_vec()
    };
    let (sum, body) = body.split_first_chunk::<32>().ok_or_else(damaged)?;
    if Sha256::digest(body).as_slice() != sum {
        return Err(damaged());
    }
    let mut data = Vec::new();
    flate2::read::DeflateDecoder::new(body).take(LARGEST).read_to_end(&mut data).map_err(|_| damaged())?;
    Ok(data)
}

/// Writes the file under a hidden name and then moves it in place.
pub(crate) fn write(path: &Path, data: &[u8]) -> Result<()> {
    let dir = path.parent().expect("a file has a folder");
    std::fs::create_dir_all(dir)?;
    let part = dir.join(format!(".{}.part", path.file_name().unwrap_or_default().to_string_lossy()));
    let mut file = std::fs::File::create(&part)?;
    file.write_all(data)?;
    file.sync_all()?;
    std::fs::rename(part, path)?;
    Ok(())
}

/// The visible files of a folder, and how many iCloud has not downloaded yet
pub(crate) fn list(dir: &Path) -> Result<(Vec<String>, usize)> {
    let entries = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((Vec::new(), 0)),
        Err(e) => return Err(e.into()),
    };
    let (mut names, mut remote) = (Vec::new(), 0);
    for entry in entries {
        let name = entry?.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            remote += usize::from(name.ends_with(".icloud"));
        } else {
            names.push(name);
        }
    }
    names.sort();
    Ok((names, remote))
}

/// Says what the folder is. With a password it also holds the key of the folder, locked with that password.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Manifest {
    app: String,
    format: u32,
    pub encrypted: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    salt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    locked_key: Option<String>,
    created_at: String,
}

fn from_password(password: &str, salt: &[u8]) -> Result<Key> {
    let mut key = Key::default();
    // Argon2id with 19 MB and two passes, the defaults OWASP recommends
    Argon2::default().hash_password_into(password.as_bytes(), salt, &mut key).map_err(|_| Error::msg("The password could not be used."))?;
    Ok(key)
}

impl Manifest {
    pub fn new(password: Option<&str>) -> Result<(Self, Option<Key>)> {
        let mut made = Self { app: "rnote".into(), format: FORMAT, encrypted: password.is_some(), salt: None, locked_key: None, created_at: crate::now() };
        let Some(password) = password else { return Ok((made, None)) };
        if password.chars().count() < 8 {
            return Err(Error::msg("The password needs at least 8 characters."));
        }
        let (salt, key) = (random::<16>()?, random::<32>()?);
        made.salt = Some(STANDARD.encode(salt));
        made.locked_key = Some(STANDARD.encode(seal(&from_password(password, &salt)?, "key", &key)?));
        Ok((made, Some(key)))
    }

    pub fn unlock(&self, password: &str) -> Result<Key> {
        let read = |text: &Option<String>| text.as_ref().and_then(|t| STANDARD.decode(t).ok()).ok_or_else(|| Error::msg("The folder’s manifest is damaged."));
        let key = unseal(&from_password(password, &read(&self.salt)?)?, "key", &read(&self.locked_key)?);
        key.and_then(|k| k.try_into().ok()).ok_or_else(|| Error::msg("That is not the password of this folder."))
    }

    /// Nothing when the folder is new.
    pub fn read(root: &Path) -> Result<Option<Self>> {
        let text = match std::fs::read(root.join("manifest.json")) {
            Ok(text) => text,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                let strange = list(root)?;
                if strange.0.is_empty() && strange.1 == 0 {
                    return Ok(None);
                }
                return Err(Error::msg("The rnote folder there has no manifest yet. Wait until the provider has downloaded it, then try again."));
            }
            Err(e) => return Err(e.into()),
        };
        let found: Self = serde_json::from_slice(&text).map_err(|_| Error::msg("The folder’s manifest is incomplete or damaged."))?;
        if found.app != "rnote" || found.format != FORMAT {
            return Err(Error::msg("This folder was written by a newer version of rnote. Update rnote on this Mac first."));
        }
        Ok(Some(found))
    }

    /// Whether files made for the other one belong here too
    pub fn same(&self, other: &Self) -> bool {
        (&self.created_at, &self.locked_key) == (&other.created_at, &other.locked_key)
    }

    pub fn write(&self, root: &Path) -> Result<()> {
        write(&root.join("manifest.json"), serde_json::to_string_pretty(self).map_err(|e| Error::msg(e.to_string()))?.as_bytes())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Device {
    pub name: String,
    /// Changes with every sync. When it is not ours any more, another copy of this vault uses the same id.
    pub nonce: String,
    pub seen: String,
}

pub(crate) fn device_path(root: &Path, id: &str) -> PathBuf {
    root.join("devices").join(format!("{id}.json"))
}

pub(crate) fn device(root: &Path, id: &str) -> Option<Device> {
    serde_json::from_slice(&std::fs::read(device_path(root, id)).ok()?).ok()
}
