package expo.modules.upicapture

import android.content.Context
import android.database.Cursor
import android.net.Uri
import androidx.room.Room
import androidx.sqlite.db.SupportSQLiteDatabase
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.OutputStream
import java.security.DigestOutputStream
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.security.SecureRandom
import java.time.LocalDate
import java.time.YearMonth
import java.util.UUID
import java.util.concurrent.Callable
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec
import org.json.JSONObject

// Only values cross the file boundary. SQL identifiers always come from this app's schema.
private val tables = listOf("categories", "transaction_types", "friends", "transactions",
  "rules", "payment_matches", "parsing_patterns", "source_events", "expense_groups", "group_events",
  "recovery", "monthly_expenses", "monthly_payments")
private const val FORMAT = "COSMOS-1"
private const val LIMIT = 16 * 1024 * 1024
private const val TOO_LARGE = "This backup exceeds the 16 MB limit."

private fun cipher(mode: Int, password: String, salt: ByteArray, iv: ByteArray): Cipher {
  val spec = PBEKeySpec(password.toCharArray(), salt, 600_000, 256)
  val key = try {
    SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
  } finally { spec.clearPassword() }
  return Cipher.getInstance("AES/GCM/NoPadding").apply {
    init(mode, SecretKeySpec(key, "AES"), GCMParameterSpec(128, iv))
    key.fill(0)
    updateAAD(FORMAT.toByteArray())
  }
}

private fun settings(context: Context): String {
  val appearance = context.getSharedPreferences("appearance", Context.MODE_PRIVATE)
  val budgets = JSONObject()
  context.getSharedPreferences("budgets", Context.MODE_PRIVATE).all.toSortedMap().forEach { (month, value) ->
    budgets.put(month, value as Long)
  }
  return JSONObject().put("theme", appearance.getString("theme", "system"))
    .put("hidden", appearance.getBoolean("hidden", false)).put("budgets", budgets).toString()
}

// The journal commits with the ledger. Replay is idempotent if Android stops the app
// between the SQLite commit and either SharedPreferences write.
internal fun finishBackupRestore(context: Context, db: SupportSQLiteDatabase) {
  if (!db.query("SELECT 1 FROM sqlite_master WHERE type='table' AND name='restore_settings'").use { it.moveToFirst() }) return
  val prefs = db.query("SELECT payload FROM restore_settings").use { check(it.moveToFirst()); JSONObject(it.getString(0)) }
  val budgets = prefs.getJSONObject("budgets")
  val editor = context.getSharedPreferences("budgets", Context.MODE_PRIVATE).edit().clear()
  for (month in budgets.keys()) editor.putLong(month, budgets.getLong(month))
  check(editor.commit() && context.getSharedPreferences("appearance", Context.MODE_PRIVATE).edit()
    .putString("theme", prefs.getString("theme")).putBoolean("hidden", prefs.getBoolean("hidden")).commit()) {
    "Ledger restored. Free up storage and reopen Cosmos to finish restoring settings."
  }
  db.execSQL("DROP TABLE restore_settings")
}

private fun DataOutputStream.text(value: String) {
  val bytes = value.toByteArray()
  writeInt(bytes.size)
  write(bytes)
}

private fun DataInputStream.text(): String {
  val length = readInt()
  require(length in 0..available())
  return String(ByteArray(length).also { readFully(it) }, Charsets.UTF_8)
}

private fun SupportSQLiteDatabase.columns(table: String) =
  query("SELECT * FROM `$table` LIMIT 0").use { it.columnNames.sorted().joinToString(",") { name -> "`$name`" } }

private fun snapshot(context: Context, db: SupportSQLiteDatabase, stream: OutputStream) {
  val out = DataOutputStream(stream)
  out.text(context.packageName)
  out.writeInt(db.version)
  out.text(settings(context))
  for (table in tables) {
    // Fresh installs and migrated databases can have different physical column orders.
    val columns = db.columns(table)
    out.text(table)
    out.text(columns)
    db.query("SELECT $columns FROM `$table` ORDER BY rowid").use { rows ->
      while (rows.moveToNext()) {
        out.writeBoolean(true)
        for (i in 0 until rows.columnCount) {
          val type = rows.getType(i)
          out.writeByte(type)
          when (type) {
            Cursor.FIELD_TYPE_INTEGER -> out.writeLong(rows.getLong(i))
            Cursor.FIELD_TYPE_STRING -> out.text(rows.getString(i))
            Cursor.FIELD_TYPE_NULL -> Unit
            else -> error("Unsupported backup field.")
          }
        }
        require(out.size() <= LIMIT) { TOO_LARGE }
      }
      out.writeBoolean(false)
    }
  }
  require(out.size() <= LIMIT) { TOO_LARGE }
}

private fun fingerprint(context: Context, db: SupportSQLiteDatabase): ByteArray {
  val digest = MessageDigest.getInstance("SHA-256")
  snapshot(context, db, DigestOutputStream(object : OutputStream() {
    override fun write(b: Int) {}
    override fun write(b: ByteArray, off: Int, len: Int) {}
  }, digest))
  return digest.digest()
}

private fun unpack(context: Context, db: SupportSQLiteDatabase, bytes: ByteArray): JSONObject {
  val input = DataInputStream(bytes.inputStream())
  require(input.text() == context.packageName) { "Choose a backup from the same Cosmos app variant." }
  val version = input.readInt()
  require(version in 9..db.version) { "This backup needs a different Cosmos database version." }
  val prefs = JSONObject(input.text())
  require(prefs.getString("theme") in setOf("light", "dark", "system"))
  prefs.getBoolean("hidden")
  val budgets = prefs.getJSONObject("budgets")
  for (month in budgets.keys()) {
    require(YearMonth.parse(month).toString() == month && budgets.getLong(month) in 1..9007199254740991L)
  }
  db.execSQL("DELETE FROM contact_links")
  for (table in tables.asReversed()) db.execSQL("DELETE FROM `$table`")
  val included = when (version) {
    9 -> tables.dropLast(5)
    10, 11 -> tables.dropLast(3)
    else -> tables
  }
  for (table in included) {
    val columns = db.columns(table)
    require(input.text() == table && input.text() == columns)
    val slots = columns.split(',').map { "?" }
    db.compileStatement("INSERT INTO `$table` ($columns) VALUES (${slots.joinToString(",")})").use { statement ->
      while (input.readBoolean()) {
        for (index in 1..slots.size) when (input.readUnsignedByte()) {
          Cursor.FIELD_TYPE_INTEGER -> statement.bindLong(index, input.readLong())
          Cursor.FIELD_TYPE_STRING -> statement.bindString(index, input.text())
          Cursor.FIELD_TYPE_NULL -> statement.bindNull(index)
          else -> error("Invalid backup field.")
        }
        statement.executeInsert()
      }
    }
  }
  require(input.available() == 0)
  db.query("PRAGMA foreign_key_check").use { require(!it.moveToFirst()) }
  return prefs
}

private fun SupportSQLiteDatabase.visibleCount() =
  query("SELECT count(*) FROM transactions WHERE deleted=0").use { check(it.moveToFirst()); it.getInt(0) }

internal class LedgerBackup(private val context: Context) {
  private val room = LedgerDatabase.get(context)
  private val db get() = room.openHelper.writableDatabase
  private data class Pending(val token: String, val bytes: ByteArray, val before: ByteArray)
  private var pending: Pending? = null

  fun export(uri: Uri, password: String) {
    require(password.length >= 10)
    val random = SecureRandom()
    val salt = ByteArray(16).also(random::nextBytes)
    val iv = ByteArray(12).also(random::nextBytes)
    val encrypt = cipher(Cipher.ENCRYPT_MODE, password, salt, iv)
    val buffer = ByteArrayOutputStream()
    DataOutputStream(buffer).writeUTF(LocalDate.now(reportZone).toString())
    room.runInTransaction(Runnable { snapshot(context, db, buffer) })
    val plain = buffer.toByteArray()
    val encrypted = try { encrypt.doFinal(plain) } finally { plain.fill(0) }
    DataOutputStream(requireNotNull(context.contentResolver.openOutputStream(uri, "wt"))).use {
      it.writeUTF(FORMAT)
      it.write(salt)
      it.write(iv)
      it.write(encrypted)
    }
  }

  @Synchronized
  fun preview(uri: Uri, password: String): Map<String, Any> {
    discard()
    val plain = DataInputStream(requireNotNull(context.contentResolver.openInputStream(uri)).buffered()).use { input ->
      require(input.readUTF() == FORMAT) { "Choose a Cosmos backup file." }
      val salt = ByteArray(16).also { input.readFully(it) }
      val iv = ByteArray(12).also { input.readFully(it) }
      val buffer = ByteArrayOutputStream()
      val chunk = ByteArray(8192)
      while (true) {
        val n = input.read(chunk)
        if (n < 0) break
        require(buffer.size() + n <= LIMIT + 128) { TOO_LARGE }
        buffer.write(chunk, 0, n)
      }
      try {
        cipher(Cipher.DECRYPT_MODE, password, salt, iv).doFinal(buffer.toByteArray())
      } catch (_: GeneralSecurityException) {
        error("Check the password and make sure the backup is complete.")
      }
    }
    val input = DataInputStream(plain.inputStream())
    val date = LocalDate.parse(input.readUTF()).toString()
    val bytes = input.readBytes()
    plain.fill(0)
    val token = UUID.randomUUID().toString()
    val staging = Room.inMemoryDatabaseBuilder(context, LedgerDatabase::class.java).build()
    val summary = try {
      staging.runInTransaction(Callable {
        val temp = staging.openHelper.writableDatabase
        val prefs = unpack(context, temp, bytes)
        val dao = staging.ledger()
        GroupBook(dao).validate()
        val friends = dao.friends()
        val directory = FriendDirectory(friends)
        for (friend in friends) {
          var current = friend
          val seen = mutableSetOf<String>()
          while (current.parentId != null) {
            require(seen.add(current.friendId))
            current = directory.account(requireNotNull(current.parentId))
          }
        }
        dao.paymentMatches().forEach { directory.account(it.friendId) }
        val reminders = dao.monthly()
        val paid = dao.usedPayments().toSet()
        for (plan in reminders) {
          require(plan.seed in paid && plan.name.isNotBlank() && plan.paise in 1..9007199254740991L)
          require(plan.anchor in 1..31 && LocalDate.parse(plan.due).toString() == plan.due)
        }
        for (id in paid) requireNotNull(dao.entry(id))
        for (row in dao.recovery()) {
          val deleted = requireNotNull(dao.entry(row.entryId))
          require(deleted.deleted && deleted.visibleAmount in 1..9007199254740991L)
          directory.display(deleted)
          directory.effects(deleted.copy(deleted = false))
        }
        dao.exportEntries().forEach {
          require(it.visibleAmount in 1..9007199254740991L && it.splitPaise in 0L until it.visibleAmount)
          require(it.visibleDirection in setOf("credit", "debit"))
          require(it.status in setOf("posted", "failed", "pending"))
          require(it.classification in setOf("expense", "income", "lent", "owed", "transfer"))
          directory.display(it)
          directory.effects(it)
          require(it.shares().sumOf { share -> share.paise } == it.splitPaise)
        }
        mutableMapOf<String, Any>("date" to date, "token" to token, "entries" to temp.visibleCount(),
          "groups" to dao.expenseGroups().size, "groupEvents" to dao.groupEvents().count { !it.removed },
          "friends" to friends.size, "budgets" to prefs.getJSONObject("budgets").length(),
          "hidden" to prefs.getBoolean("hidden"))
      })
    } finally { staging.close() }
    val before = room.runInTransaction(Callable {
      summary["current"] = db.visibleCount()
      fingerprint(context, db)
    })
    pending = Pending(token, bytes, before)
    return summary
  }

  @Synchronized
  fun discard() {
    pending?.bytes?.fill(0)
    pending = null
  }

  @Synchronized
  fun restore(token: String, onCommitted: () -> Unit) {
    val backup = requireNotNull(pending?.takeIf { it.token == token }) { "Preview the backup again." }
    try {
      room.runInTransaction(Runnable {
        require(backup.before.contentEquals(fingerprint(context, db))) { "Your ledger changed. Preview the backup again." }
        val prefs = unpack(context, db, backup.bytes)
        db.execSQL("CREATE TABLE restore_settings (payload TEXT NOT NULL)")
        db.execSQL("INSERT INTO restore_settings VALUES (?)", arrayOf(prefs.toString()))
      })
      onCommitted()
      finishBackupRestore(context, db)
    } finally { discard() }
  }
}
