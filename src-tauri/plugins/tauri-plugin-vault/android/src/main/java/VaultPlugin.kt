package br.unb.sarue.vault

import android.app.Activity
import android.content.Intent
import android.net.Uri
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets

private const val MAX_VAULT_FILE_BYTES = 10 * 1024 * 1024
private const val VAULT_SUBDIR_PROD = "Sarue Vault"
private const val VAULT_SUBDIR_PREVIEW = "Sarue Vault (Preview)"
private const val VAULT_SUBDIR_DEV = "Sarue Vault (Dev)"

private val ALLOWED_VAULT_FILES = setOf("sarue-vault.json")

@InvokeArg
class ValidateDirArgs {
  lateinit var location: String
}

@InvokeArg
class ReadFilesArgs {
  lateinit var location: String
  var filenames: List<String> = emptyList()
}

@InvokeArg
class WriteFileArgs {
  lateinit var location: String
  lateinit var filename: String
  lateinit var content: String
}

@TauriPlugin
class VaultPlugin(private val activity: Activity) : Plugin(activity) {

  private fun vaultSubdirName(): String {
    val pkg = activity.packageName
    return when {
      pkg.endsWith(".preview") -> VAULT_SUBDIR_PREVIEW
      pkg.endsWith(".dev") -> VAULT_SUBDIR_DEV
      else -> VAULT_SUBDIR_PROD
    }
  }

  private fun resolveVaultDir(treeDir: DocumentFile, createIfMissing: Boolean): DocumentFile? {
    val subdirName = vaultSubdirName()
    val isAlreadyVault =
      treeDir.name.equals(subdirName, ignoreCase = true) ||
        treeDir.findFile("sarue-vault.json")?.isFile == true
    if (isAlreadyVault) {
      return treeDir
    }
    val existing = treeDir.findFile(subdirName)?.takeIf { it.isDirectory }
    if (existing != null) {
      return existing
    }
    return if (createIfMissing) treeDir.createDirectory(subdirName) else null
  }

  @Command
  fun pickVaultDirectory(invoke: Invoke) {
    try {
      val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
        addFlags(
          Intent.FLAG_GRANT_READ_URI_PERMISSION or
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
            Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        )
      }
      startActivityForResult(invoke, intent, "onPickDirectoryResult")
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Não foi possível abrir o seletor de pastas do Android.")
    }
  }

  @ActivityCallback
  fun onPickDirectoryResult(invoke: Invoke, result: ActivityResult) {
    if (result.resultCode != Activity.RESULT_OK) {
      val ret = JSObject()
      ret.put("cancelled", true)
      invoke.resolve(ret)
      return
    }

    val treeUri = result.data?.data
    if (treeUri == null) {
      val ret = JSObject()
      ret.put("cancelled", true)
      invoke.resolve(ret)
      return
    }

    try {
      val takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
      activity.contentResolver.takePersistableUriPermission(treeUri, takeFlags)

      val subdirName = vaultSubdirName()
      val docDir = DocumentFile.fromTreeUri(activity, treeUri)
      val vaultDir = docDir?.let { resolveVaultDir(it, createIfMissing = true) }
      if (docDir == null || vaultDir == null) {
        invoke.reject("Não foi possível criar a pasta '$subdirName' no diretório selecionado.")
        return
      }

      val parentName = docDir.name?.takeIf { it.isNotBlank() }
      val displayName = if (vaultDir.uri == docDir.uri) {
        parentName ?: subdirName
      } else if (parentName != null) {
        "$parentName/$subdirName"
      } else {
        subdirName
      }

      val ret = JSObject()
      ret.put("cancelled", false)
      ret.put("location", treeUri.toString())
      ret.put("displayName", displayName)
      invoke.resolve(ret)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Falha ao persistir permissão da pasta do Vault.")
    }
  }

  @Command
  fun validateVaultDirectory(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(ValidateDirArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para validateVaultDirectory")
      return
    }

    Thread {
      try {
        val uri = Uri.parse(args.location)
        val hasPersisted = activity.contentResolver.persistedUriPermissions.any { perm ->
          perm.uri == uri && perm.isReadPermission && perm.isWritePermission
        }
        val ret = JSObject()
        if (!hasPersisted) {
          ret.put("valid", false)
          ret.put("reason", "Permissão da pasta expirou. Selecione a pasta do Vault novamente.")
          invoke.resolve(ret)
          return@Thread
        }

        val docDir = DocumentFile.fromTreeUri(activity, uri)
        val vaultDir = docDir?.let { resolveVaultDir(it, createIfMissing = true) }
        if (vaultDir == null || !vaultDir.exists() || !vaultDir.isDirectory || !vaultDir.canWrite()) {
          ret.put("valid", false)
          ret.put("reason", "A pasta do Vault não está acessível ou não permite gravação.")
          invoke.resolve(ret)
          return@Thread
        }

        ret.put("valid", true)
        invoke.resolve(ret)
      } catch (ex: Exception) {
        val ret = JSObject()
        ret.put("valid", false)
        ret.put("reason", ex.message ?: "Erro ao validar pasta do Vault.")
        invoke.resolve(ret)
      }
    }.start()
  }

  @Command
  fun readVaultFiles(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(ReadFilesArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para readVaultFiles")
      return
    }

    Thread {
      try {
        val uri = Uri.parse(args.location)
        val docDir = DocumentFile.fromTreeUri(activity, uri)
        if (docDir == null || !docDir.exists() || !docDir.isDirectory) {
          invoke.reject("Pasta do Vault indisponível.")
          return@Thread
        }
        val vaultDir = resolveVaultDir(docDir, createIfMissing = false)
        if (vaultDir == null) {
          val emptyRet = JSObject()
          emptyRet.put("files", JSArray())
          invoke.resolve(emptyRet)
          return@Thread
        }

        val filesArray = JSArray()
        for (name in args.filenames) {
          if (!ALLOWED_VAULT_FILES.contains(name)) {
            invoke.reject("Arquivo não permitido no Vault: '$name'")
            return@Thread
          }
          val fileDoc = vaultDir.findFile(name) ?: continue
          if (!fileDoc.isFile) continue

          val content = activity.contentResolver.openInputStream(fileDoc.uri)?.use { input ->
            val buffer = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            var total = 0
            while (true) {
              val read = input.read(chunk)
              if (read == -1) break
              total += read
              if (total > MAX_VAULT_FILE_BYTES) {
                throw IllegalStateException("Arquivo '$name' excede o limite de 10 MB.")
              }
              buffer.write(chunk, 0, read)
            }
            buffer.toString(StandardCharsets.UTF_8.name())
          } ?: continue

          val entry = JSObject()
          entry.put("filename", name)
          entry.put("content", content)
          filesArray.put(entry)
        }

        val ret = JSObject()
        ret.put("files", filesArray)
        invoke.resolve(ret)
      } catch (ex: Exception) {
        invoke.reject(ex.message ?: "Falha ao ler arquivos do Vault.")
      }
    }.start()
  }

  @Command
  fun writeVaultFile(invoke: Invoke) {
    val args = try {
      invoke.parseArgs(WriteFileArgs::class.java)
    } catch (ex: Exception) {
      invoke.reject(ex.message ?: "Argumentos inválidos para writeVaultFile")
      return
    }

    if (!ALLOWED_VAULT_FILES.contains(args.filename)) {
      invoke.reject("Arquivo não permitido no Vault: '${args.filename}'")
      return
    }

    val bytes = args.content.toByteArray(StandardCharsets.UTF_8)
    if (bytes.size > MAX_VAULT_FILE_BYTES) {
      invoke.reject("Conteúdo de '${args.filename}' excede o limite de 10 MB.")
      return
    }

    Thread {
      try {
        val uri = Uri.parse(args.location)
        val docDir = DocumentFile.fromTreeUri(activity, uri)
        val vaultDir = docDir?.let { resolveVaultDir(it, createIfMissing = true) }
        if (vaultDir == null || !vaultDir.exists() || !vaultDir.isDirectory) {
          invoke.reject("Pasta do Vault indisponível.")
          return@Thread
        }

        var target = vaultDir.findFile(args.filename)
        if (target == null) {
          target = vaultDir.createFile("application/json", args.filename)
        }
        if (target == null) {
          invoke.reject("Não foi possível criar '${args.filename}' na pasta do Vault.")
          return@Thread
        }

        val stream = try {
          activity.contentResolver.openOutputStream(target.uri, "wt")
        } catch (_: Exception) {
          activity.contentResolver.openOutputStream(target.uri, "w")
        }

        if (stream == null) {
          invoke.reject("Não foi possível abrir '${args.filename}' para gravação.")
          return@Thread
        }

        stream.use { out ->
          out.write(bytes)
          out.flush()
          if (out is java.io.FileOutputStream) {
            try {
              out.fd.sync()
            } catch (_: Exception) {
            }
          }
        }

        invoke.resolve()
      } catch (ex: Exception) {
        invoke.reject(ex.message ?: "Falha ao gravar '${args.filename}' no Vault.")
      }
    }.start()
  }
}
