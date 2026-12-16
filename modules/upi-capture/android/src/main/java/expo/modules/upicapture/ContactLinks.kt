package expo.modules.upicapture

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.ContactsContract
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.Contacts
import android.telephony.PhoneNumberUtils
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import java.util.UUID
import java.util.concurrent.Callable

internal class PickPhone : AppContextActivityResultContract<String, Uri?> {
  override fun createIntent(context: Context, input: String) =
    Intent(Intent.ACTION_PICK).setType(Phone.CONTENT_TYPE)

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null
}

// Device-specific provider keys and numbers never leave the local database.
@Entity(tableName = "contact_links", indices = [Index(value = ["lookupKey"], unique = true),
  Index(value = ["number"], unique = true)])
internal data class ContactLink(@PrimaryKey val friendId: String, val lookupKey: String,
  val number: String, val missing: Boolean, val previousName: String)

internal data class PickedPhone(val name: String, val lookupKey: String, val number: String)

private fun normalizedPhone(value: String): String {
  val number = PhoneNumberUtils.normalizeNumber(value)
  return PhoneNumberUtils.formatNumberToE164(number, "IN") ?: number
}

internal class ContactLinks(private val context: Context) {
  private val db = LedgerDatabase.get(context)
  private val dao = db.ledger()
  private var pending: Pair<String, PickedPhone>? = null

  fun allowed() = context.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED

  @Synchronized fun preview(uri: Uri): Map<String, String> {
    require(uri.scheme == "content" && uri.authority == ContactsContract.AUTHORITY) {
      "Choose a phone number from Android Contacts."
    }
    val phone = context.contentResolver.query(uri,
      arrayOf(Phone.DISPLAY_NAME_PRIMARY, Phone.LOOKUP_KEY, Phone.NUMBER), null, null, null)?.use {
      require(it.moveToFirst())
      val name = UpiParser.normalize(it.getString(0).orEmpty()).take(100)
      val key = it.getString(1).orEmpty()
      val number = normalizedPhone(it.getString(2).orEmpty())
      require(name.isNotBlank() && key.isNotBlank() && number.count { c -> c.isDigit() } >= 5) {
        "Choose a contact with a name and phone number."
      }
      PickedPhone(name, key, number)
    } ?: error("Could not read this number. Pick another contact or enter a name manually.")
    val directory = FriendDirectory(dao.friends())
    val matches = matching(phone).map { directory.rootId(it.friendId) }.distinct()
    require(matches.size <= 1) { "The contact and number belong to different friends. Review their links first." }
    val token = UUID.randomUUID().toString()
    pending = token to phone
    return mapOf("token" to token, "name" to phone.name, "number" to phone.number,
      "existing" to matches.singleOrNull().orEmpty())
  }

  private fun matching(phone: PickedPhone) = dao.contactLinks().filter {
    it.lookupKey == phone.lookupKey || it.number == phone.number
  }

  @Synchronized fun discard() { pending = null }

  @Synchronized fun link(token: String, owner: String): Map<String, String> {
    val phone = requireNotNull(pending?.takeIf { it.first == token }?.second) { "Select the contact again." }
    pending = null
    return db.runInTransaction(Callable {
      val directory = FriendDirectory(dao.friends())
      val old = if (owner.isEmpty()) null else directory.account(owner)
      require(old == null || old.parentId == null)
      require(matching(phone).all { it.friendId == owner }) {
        "This number is already linked. Open its friend profile to manage the link."
      }
      val friend = old?.copy(name = phone.name) ?: Friend(UUID.randomUUID().toString(), phone.name)
      if (old == null) require(dao.insertFriend(friend) != -1L) else dao.updateFriend(friend)
      val previous = dao.contactLinks().find { it.friendId == owner }?.previousName ?: old?.name.orEmpty()
      dao.unlinkContact(friend.friendId)
      dao.insertContact(ContactLink(friend.friendId, phone.lookupKey, phone.number, false, previous))
      mapOf("id" to friend.friendId, "name" to FriendDirectory(dao.friends()).label(friend))
    })
  }

  // Query saved keys in batches. A name change can also change a lookup key, so resolve
  // unmatched keys through Android and verify the originally selected phone number.
  @Synchronized fun refresh(): Boolean {
    if (!allowed()) return false
    val resolver = context.contentResolver
    val columns = arrayOf(Phone.NUMBER, Phone.DISPLAY_NAME_PRIMARY, Phone.LOOKUP_KEY)
    val changes = mutableListOf<Triple<ContactLink, ContactLink, String?>>()
    for (batch in dao.contactLinks().chunked(100)) {
      val links = batch.associateBy { it.lookupKey }
      val found = mutableMapOf<String, PickedPhone>()
      fun read(where: String, args: Array<String>, original: ContactLink? = null) {
        val cursor = resolver.query(Phone.CONTENT_URI, columns, where, args, null)
          ?: error("Contacts temporarily unavailable.")
        cursor.use {
          while (it.moveToNext()) {
            val key = it.getString(2).orEmpty()
            val link = original ?: links[key] ?: continue
            if (key.isBlank() || normalizedPhone(it.getString(0).orEmpty()) != link.number) continue
            val name = UpiParser.normalize(it.getString(1).orEmpty()).take(100)
            if (name.isNotBlank()) found[link.friendId] = PickedPhone(name, key, link.number)
          }
        }
      }
      try {
        val placeholders = batch.joinToString(",") { "?" }
        read("${Phone.LOOKUP_KEY} IN ($placeholders)", links.keys.toTypedArray())
        for (link in batch) {
          if (link.friendId !in found && !link.missing) {
            val uri = Uri.withAppendedPath(Contacts.CONTENT_LOOKUP_URI, link.lookupKey)
            val id = Contacts.lookupContact(resolver, uri)?.lastPathSegment
            if (id != null) read("${Phone.CONTACT_ID} = ?", arrayOf(id), link)
          }
          val phone = found[link.friendId]
          val next = link.copy(lookupKey = phone?.lookupKey ?: link.lookupKey, missing = phone == null)
          changes.add(Triple(link, next, phone?.name))
        }
      } catch (_: SecurityException) { return false }
    }
    if (changes.isEmpty() || !allowed()) return false
    return db.runInTransaction(Callable {
      val friends = dao.friends().associateBy { it.friendId }
      val saved = dao.contactLinks().associateBy { it.friendId }
      val owners = saved.values.associate { it.lookupKey to it.friendId }
      val keys = changes.groupingBy { it.second.lookupKey }.eachCount()
      var changed = false
      for ((old, next, name) in changes) {
        val friend = friends[old.friendId] ?: continue
        if (saved[old.friendId] != old) continue
        val conflict = keys[next.lookupKey] != 1 || (owners[next.lookupKey] ?: old.friendId) != old.friendId
        val update = if (conflict) old.copy(missing = true) else next
        if (old != update) { dao.updateContact(update); changed = true }
        if (!update.missing && name != null && name != friend.name) {
          dao.updateFriend(friend.copy(name = name))
          changed = true
        }
      }
      changed
    })
  }
}
