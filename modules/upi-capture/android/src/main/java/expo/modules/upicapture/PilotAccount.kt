package expo.modules.upicapture

import android.content.Context
import android.content.pm.ApplicationInfo
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

// Keep tokens off the React bridge, ledger, backups and JavaScript network inspector.
internal class PilotAccount(private val context: Context) {
  private val prefs = context.getSharedPreferences("pilot_session", Context.MODE_PRIVATE)
  private val alias = "cosmos.pilot.refresh.v1"
  private val direct by lazy { DirectLedger(LedgerDatabase.get(context)) }
  private var memberId: String? = null
  private var access: String? = null
  private class Rejected(val status: Int) : Exception()

  // Called before the ledger mounts and Room creates its database on a fresh install.
  fun needsWelcome(): Boolean =
    !prefs.getBoolean("welcomed", false) && !prefs.contains("session") &&
      !context.getDatabasePath("cosmos.db").exists()

  fun finishWelcome() {
    prefs.edit().putBoolean("welcomed", true).apply()
  }

  private fun key(create: Boolean): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    check(create)
    val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(spec)
      generateKey()
    }
  }

  private fun save(pair: JSONObject) {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key(true))
    val encrypted = cipher.doFinal(pair.getString("refreshToken").toByteArray())
    check(cipher.iv.size == 12)
    val value = Base64.encodeToString(cipher.iv + encrypted, Base64.NO_WRAP)
    check(prefs.edit().putString("session", value).commit())
    access = pair.getString("accessToken")
  }

  private fun read(): String? {
    val value = prefs.getString("session", null) ?: return null
    val bytes = Base64.decode(value, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, bytes, 0, 12))
    return String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
  }

  private fun clear(discardPending: Boolean = false) {
    prefs.getString("memberId", null)?.let { direct.clear(it, discardPending) }
    memberId = null
    access = null
    check(prefs.edit().remove("session").remove("memberId").commit())
  }

  private fun request(path: String, body: JSONObject? = null, bearer: String? = null): JSONObject {
    val connection = URL("http://127.0.0.1:3000/v1/$path").openConnection(Proxy.NO_PROXY) as HttpURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 5000
      connection.readTimeout = 12000
      connection.useCaches = false
      if (bearer != null) connection.setRequestProperty("Authorization", "Bearer $bearer")
      if (body != null) {
        connection.requestMethod = "POST"
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        val bytes = body.toString().toByteArray()
        connection.setFixedLengthStreamingMode(bytes.size)
        connection.outputStream.use { it.write(bytes) }
      }
      val status = connection.responseCode
      if (status !in 200..299) throw Rejected(status)
      if (status == 204) return JSONObject()
      return JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
    } finally {
      connection.disconnect()
    }
  }

  private fun profile(): Map<String, String> {
    val user = request("me", bearer = checkNotNull(access))
    memberId = user.getString("accountId")
    prefs.edit().putString("memberId", memberId).apply()
    return mapOf("state" to "active", "accountId" to user.getString("accountId"),
      "displayName" to user.getString("displayName"), "role" to user.getString("role"))
  }

  private fun restore(): Map<String, String> {
    if (access != null) {
      try { return profile() } catch (e: Rejected) { if (e.status != 401) throw e }
    }
    val refresh = read() ?: return mapOf("state" to "signedOut")
    save(request("refresh", JSONObject().put("refreshToken", refresh)))
    return profile()
  }

  // No arbitrary URL, ledger record or authorization header crosses the bridge.
  private fun friends(fields: Map<String, String>): Map<String, String> {
    val owner = fields.getValue("ownerId")
    fun body(vararg names: String) = JSONObject().apply {
      for (name in names) fields[name]?.let { put(name, it) }
    }
    fun uuid(name: String) = java.util.UUID.fromString(fields.getValue(name)).toString()
    fun send(path: String, data: JSONObject?): JSONObject {
      fun attempt(): JSONObject {
        if (memberId != owner || access == null) throw Rejected(401)
        return request("friends/" + path, data, access)
      }
      return try { attempt() } catch (e: Rejected) {
        if (e.status != 401 || memberId != owner) throw e
        restore()
        attempt()
      }
    }
    fun ok(result: JSONObject) = mapOf("state" to "ok", "payload" to result.toString())
    if (owner != memberId) throw Rejected(401)
    when (fields["operation"]) {
      "cache" -> return ok(direct.read(owner))
      "queue" -> {
        direct.enqueue(owner, fields)
        return ok(direct.read(owner))
      }
      "dismiss" -> {
        direct.dismiss(owner, uuid("operationId"))
        return ok(direct.read(owner))
      }
      "sync" -> {
        direct.sync(owner) { path, payload ->
          try { send(path, payload) } catch (e: Rejected) {
            if (path == "loans" && e.status in listOf(400, 403, 404, 409)) throw DirectRejection()
            throw e
          }
        }
        return ok(direct.read(owner))
      }
    }
    val (path, data) = when (fields["operation"]) {
      "guests" -> ("guests" + if ("after" in fields) "?after=" + uuid("after") else "") to null
      "status" -> "discovery" to null
      "lookup" -> "lookup" to body("phone")
      "save" -> "guests" to body("alias", "phone", "accountId", "revision")
      "number" -> "guests/" + uuid("guestId") + "/number" to
        JSONObject().put("phone", fields["phone"] ?: JSONObject.NULL)
      "verify" -> "verify" to body("challenge")
      "discovery" -> "discovery" to body("phone").put("enabled", fields.getValue("enabled").toBooleanStrict())
      "block", "unblock" -> fields.getValue("operation") to body("accountId")
      "safety" -> "safety" to body("target", "action", "eventId")
      "review" -> "review" to body("guestId", "reviewId", "decision").apply {
        put("revision", fields["revision"]?.toLong() ?: 0L)
        put("sharedRevision", fields["sharedRevision"]?.toLong() ?: 0L)
        put("eventIds", org.json.JSONArray(fields["eventIds"] ?: "[]"))
      }
      else -> return mapOf("state" to "invalid")
    }
    return ok(send(path, data))
  }

  @Synchronized
  fun run(action: String, fields: Map<String, String>): Map<String, String> {
    if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0)
      return mapOf("state" to "disabled")
    try {
      when (action) {
        "friends" -> return friends(fields)
        "restore" -> return restore()
        "logout" -> {
          val refresh = runCatching { read() }.getOrNull()
          clear(discardPending = true)
          val revoked = refresh != null && runCatching {
            request("logout", JSONObject().put("refreshToken", refresh))
          }.isSuccess
          return mapOf("state" to if (revoked) "signedOut" else "localLogout")
        }
        "request" -> {
          request("access-requests", JSONObject().put("phone", fields.getValue("phone"))
            .put("displayName", fields.getValue("displayName")))
          return mapOf("state" to "requested")
        }
        "activate", "login" -> {
          val body = JSONObject().put("phone", fields.getValue("phone"))
            .put("passphrase", fields.getValue("passphrase"))
          if (action == "activate") {
            request("activate", body.put("inviteToken", fields.getValue("inviteToken"))
              .put("displayName", fields.getValue("displayName")))
            return mapOf("state" to "activated")
          }
          val session = request("login", body)
          clear()
          save(session)
          return profile()
        }
        else -> return mapOf("state" to "invalid")
      }
    } catch (e: Rejected) {
      val state = when {
        action == "friends" && e.status == 401 -> "expired"
        action == "friends" && e.status in listOf(404, 409) -> "stale"
        e.status == 429 -> "limited"
        e.status >= 500 -> "offline"
        action == "restore" && e.status == 401 -> {
          clear()
          "expired"
        }
        else -> "invalid"
      }
      return mapOf("state" to state)
    } catch (_: IOException) {
      if (action == "restore" && prefs.contains("session")) {
        memberId = prefs.getString("memberId", null)
        memberId?.let { return mapOf("state" to "offline", "accountId" to it) }
      }
      return mapOf("state" to "offline")
    } catch (_: Exception) {
      return mapOf("state" to "storage")
    }
  }
}
