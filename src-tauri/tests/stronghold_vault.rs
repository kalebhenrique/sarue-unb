use iota_stronghold::{KeyProvider, SnapshotPath, Stronghold};
use std::path::{Path, PathBuf};

const CREDENTIALS_CLIENT: &[u8] = b"unb_credentials";
const LEGACY_VAULT_PASSWORD: &str = "sarue-unb-internal-vault-key";
const OLDER_LEGACY_PASSWORD: &str = "unb-aggregator-internal-vault-key";

const PRODUCTION_CREDENTIAL_FIXTURES: &[(&str, &str)] = &[
    ("sigaa_matricula", "211000001"),
    ("sigaa_senha", "s3nha-sigaa!@#"),
    ("aprender3_cpf", "12345678901"),
    ("aprender3_senha", "s3nha-aprender3!"),
    ("teams_connected", "true"),
    ("teams_email", "aluno@aluno.unb.br"),
    ("google_cal_refresh_token", "1//refresh-token-demo"),
    ("google_cal_access_token", "ya29.access-token-demo"),
    ("google_cal_expires_at", "1893456000000"),
    (
        "google_cal_calendar_id",
        "sarue-cal-id@group.calendar.google.com",
    ),
    ("google_cal_calendar_name", "Saruê UnB"),
];

struct TempVaultDir {
    dir: PathBuf,
}

impl TempVaultDir {
    fn new(prefix: &str) -> Self {
        let dir = std::env::temp_dir().join(format!(
            "sarue_stronghold_test_{}_{}",
            prefix,
            rand::random::<u64>()
        ));
        std::fs::create_dir_all(&dir).expect("create temp vault dir");
        Self { dir }
    }

    fn vault_path(&self, filename: &str) -> PathBuf {
        self.dir.join(filename)
    }
}

impl Drop for TempVaultDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

fn key_provider(passphrase: &str) -> KeyProvider {
    KeyProvider::with_passphrase_hashed_blake2b(passphrase.as_bytes().to_vec())
        .expect("derive key provider")
}

fn write_vault_snapshot(path: &Path, passphrase: &str, entries: &[(&str, &str)]) {
    let stronghold = Stronghold::default();
    let client = stronghold
        .create_client(CREDENTIALS_CLIENT)
        .expect("create stronghold client");
    let store = client.store();
    for (key, value) in entries {
        store
            .insert(key.as_bytes().to_vec(), value.as_bytes().to_vec(), None)
            .expect("insert credential");
    }
    stronghold
        .commit_with_keyprovider(&SnapshotPath::from_path(path), &key_provider(passphrase))
        .expect("commit stronghold snapshot");
}

fn read_vault_entries(
    path: &Path,
    passphrase: &str,
    keys: &[&str],
) -> Result<Vec<(String, Option<String>)>, iota_stronghold::ClientError> {
    let stronghold = Stronghold::default();
    let client = stronghold.load_client_from_snapshot(
        CREDENTIALS_CLIENT,
        &key_provider(passphrase),
        &SnapshotPath::from_path(path),
    )?;
    let store = client.store();
    let mut out = Vec::with_capacity(keys.len());
    for key in keys {
        let value = store
            .get(key.as_bytes())?
            .map(|bytes| String::from_utf8(bytes).expect("utf8 credential"));
        out.push(((*key).to_string(), value));
    }
    Ok(out)
}

#[test]
fn vault_persists_and_reloads_all_production_credential_keys() {
    let temp = TempVaultDir::new("roundtrip");
    let vault_path = temp.vault_path("sarue_vault.stronghold");
    let os_key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    write_vault_snapshot(&vault_path, os_key, PRODUCTION_CREDENTIAL_FIXTURES);
    assert!(vault_path.is_file());

    let keys: Vec<&str> = PRODUCTION_CREDENTIAL_FIXTURES
        .iter()
        .map(|(k, _)| *k)
        .collect();
    let loaded = read_vault_entries(&vault_path, os_key, &keys).expect("reload vault");

    for ((expected_key, expected_val), (actual_key, actual_val)) in
        PRODUCTION_CREDENTIAL_FIXTURES.iter().zip(loaded.iter())
    {
        assert_eq!(actual_key, expected_key);
        assert_eq!(actual_val.as_deref(), Some(*expected_val));
    }
}

#[test]
fn legacy_fixed_password_vault_migrates_to_os_key_without_data_loss() {
    for legacy_password in [LEGACY_VAULT_PASSWORD, OLDER_LEGACY_PASSWORD] {
        let temp = TempVaultDir::new("legacy_migrate");
        let vault_path = temp.vault_path("sarue_vault.stronghold");
        let new_os_key = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

        write_vault_snapshot(&vault_path, legacy_password, PRODUCTION_CREDENTIAL_FIXTURES);

        let keys: Vec<&str> = PRODUCTION_CREDENTIAL_FIXTURES
            .iter()
            .map(|(k, _)| *k)
            .collect();
        assert!(read_vault_entries(&vault_path, new_os_key, &keys).is_err());

        let recovered = read_vault_entries(&vault_path, legacy_password, &keys)
            .expect("open legacy vault with fallback password");
        let migrated_pairs: Vec<(&str, String)> = recovered
            .into_iter()
            .filter_map(|(k, v)| {
                let static_key = keys.iter().copied().find(|cand| *cand == k)?;
                Some((static_key, v?))
            })
            .collect();
        let migrated_refs: Vec<(&str, &str)> = migrated_pairs
            .iter()
            .map(|(k, v)| (*k, v.as_str()))
            .collect();

        write_vault_snapshot(&vault_path, new_os_key, &migrated_refs);

        assert!(read_vault_entries(&vault_path, legacy_password, &keys).is_err());

        let reloaded = read_vault_entries(&vault_path, new_os_key, &keys)
            .expect("open migrated vault with OS key");
        for ((expected_key, expected_val), (actual_key, actual_val)) in
            PRODUCTION_CREDENTIAL_FIXTURES.iter().zip(reloaded.iter())
        {
            assert_eq!(actual_key, expected_key);
            assert_eq!(actual_val.as_deref(), Some(*expected_val));
        }
    }
}

#[test]
fn wrong_key_fails_without_corrupting_existing_vault() {
    let temp = TempVaultDir::new("wrong_key");
    let vault_path = temp.vault_path("sarue_vault.stronghold");
    let real_key = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    let wrong_key = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

    write_vault_snapshot(&vault_path, real_key, PRODUCTION_CREDENTIAL_FIXTURES);

    let keys = ["sigaa_matricula", "sigaa_senha", "google_cal_refresh_token"];
    assert!(read_vault_entries(&vault_path, wrong_key, &keys).is_err());

    let recovered = read_vault_entries(&vault_path, real_key, &keys)
        .expect("vault must remain readable after failed unlock");
    assert_eq!(recovered[0].1.as_deref(), Some("211000001"));
    assert_eq!(recovered[1].1.as_deref(), Some("s3nha-sigaa!@#"));
    assert_eq!(recovered[2].1.as_deref(), Some("1//refresh-token-demo"));
}
