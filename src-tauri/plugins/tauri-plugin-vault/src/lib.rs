use serde::{Deserialize, Serialize, Serializer};
use tauri::{plugin::TauriPlugin, Manager, Runtime};

#[cfg(target_os = "android")]
use tauri::plugin::PluginHandle;

#[cfg(target_os = "android")]
const PLUGIN_IDENTIFIER: &str = "br.unb.sarue.vault";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedVaultDir {
    pub location: String,
    pub display_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultValidation {
    pub valid: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultFile {
    pub filename: String,
    pub content: String,
}

#[cfg(target_os = "android")]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PickDirectoryResponse {
    cancelled: bool,
    location: Option<String>,
    display_name: Option<String>,
}

#[cfg(target_os = "android")]
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReadFilesResponse {
    files: Vec<VaultFile>,
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ValidateDirArgs {
    location: String,
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReadFilesArgs {
    location: String,
    filenames: Vec<String>,
}

#[cfg(target_os = "android")]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WriteFileArgs {
    location: String,
    filename: String,
    content: String,
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[cfg(target_os = "android")]
    #[error(transparent)]
    PluginInvoke(#[from] tauri::plugin::mobile::PluginInvokeError),
    #[error(transparent)]
    Tauri(#[from] tauri::Error),
    #[error("{0}")]
    Message(String),
}

impl Serialize for Error {
    fn serialize<S>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        serializer.serialize_str(self.to_string().as_ref())
    }
}

pub type Result<T> = std::result::Result<T, Error>;

pub struct Vault<R: Runtime> {
    #[cfg(not(target_os = "android"))]
    _marker: std::marker::PhantomData<fn() -> R>,
    #[cfg(target_os = "android")]
    mobile_plugin_handle: PluginHandle<R>,
}

impl<R: Runtime> Vault<R> {
    #[cfg(not(target_os = "android"))]
    pub fn pick_directory(&self) -> Result<Option<PickedVaultDir>> {
        Err(Error::Message(
            "Plugin SAF de Vault disponível apenas no Android.".to_string(),
        ))
    }

    #[cfg(target_os = "android")]
    pub fn pick_directory(&self) -> Result<Option<PickedVaultDir>> {
        let resp = self
            .mobile_plugin_handle
            .run_mobile_plugin::<PickDirectoryResponse>("pickVaultDirectory", ())?;
        if resp.cancelled {
            return Ok(None);
        }
        match (resp.location, resp.display_name) {
            (Some(location), Some(display_name)) => Ok(Some(PickedVaultDir {
                location,
                display_name,
            })),
            _ => Ok(None),
        }
    }

    #[cfg(not(target_os = "android"))]
    pub fn validate_directory(&self, _location: String) -> Result<VaultValidation> {
        Ok(VaultValidation {
            valid: false,
            reason: Some("Plugin SAF disponível apenas no Android.".to_string()),
        })
    }

    #[cfg(target_os = "android")]
    pub fn validate_directory(&self, location: String) -> Result<VaultValidation> {
        self.mobile_plugin_handle
            .run_mobile_plugin::<VaultValidation>(
                "validateVaultDirectory",
                ValidateDirArgs { location },
            )
            .map_err(Into::into)
    }

    #[cfg(not(target_os = "android"))]
    pub fn read_files(&self, _location: String, _filenames: Vec<String>) -> Result<Vec<VaultFile>> {
        Err(Error::Message(
            "Plugin SAF de Vault disponível apenas no Android.".to_string(),
        ))
    }

    #[cfg(target_os = "android")]
    pub fn read_files(&self, location: String, filenames: Vec<String>) -> Result<Vec<VaultFile>> {
        let resp = self
            .mobile_plugin_handle
            .run_mobile_plugin::<ReadFilesResponse>(
                "readVaultFiles",
                ReadFilesArgs {
                    location,
                    filenames,
                },
            )?;
        Ok(resp.files)
    }

    #[cfg(not(target_os = "android"))]
    pub fn write_file(&self, _location: String, _filename: String, _content: String) -> Result<()> {
        Err(Error::Message(
            "Plugin SAF de Vault disponível apenas no Android.".to_string(),
        ))
    }

    #[cfg(target_os = "android")]
    pub fn write_file(&self, location: String, filename: String, content: String) -> Result<()> {
        self.mobile_plugin_handle
            .run_mobile_plugin::<()>(
                "writeVaultFile",
                WriteFileArgs {
                    location,
                    filename,
                    content,
                },
            )
            .map_err(Into::into)
    }
}

pub trait VaultExt<R: Runtime> {
    fn vault(&self) -> &Vault<R>;
}

impl<R: Runtime, T: Manager<R>> VaultExt<R> for T {
    fn vault(&self) -> &Vault<R> {
        self.state::<Vault<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("vault")
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, "VaultPlugin")?;

            #[cfg(not(target_os = "android"))]
            let _ = api;

            app.manage(Vault {
                #[cfg(not(target_os = "android"))]
                _marker: std::marker::PhantomData::<fn() -> R>,
                #[cfg(target_os = "android")]
                mobile_plugin_handle: handle,
            });
            Ok(())
        })
        .build()
}
