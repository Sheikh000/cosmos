package expo.modules.upicapture

import android.content.Context
import java.time.Instant
import java.time.LocalDate
import java.io.Writer
import java.util.Locale
import java.util.concurrent.Callable

internal interface LedgerStore {
  val dao: LedgerDao
  fun <T> transaction(block: () -> T): T
}

private class RoomStore(context: Context) : LedgerStore {
  private val db = LedgerDatabase.get(context)
  override val dao = db.ledger()
  override fun <T> transaction(block: () -> T): T = db.runInTransaction(Callable { block() })
}

internal class Ledger(private val store: LedgerStore) {
  constructor(context: Context) : this(RoomStore(context))
  private val dao = store.dao

  private fun mapped(entries: List<Entry>, start: Long, end: Long, book: GroupBook): List<Map<String, Any?>> {
    val directory = FriendDirectory(dao.friends())
    val upi = dao.upiIds().toSet()
    val rows = entries.filterNot { book.linked(it) && !it.reversed }.map { entry ->
      directory.display(entry).asMap() + mapOf("upi" to (entry.id in upi), "paymentKey" to entry.paymentKey())
    }
    return (rows + book.activity(start, end, directory)).sortedByDescending { it["time"] as Long }
  }

  private fun Entry.paymentKey(): String? =
    merchantKey?.takeUnless { it.startsWith("payee:") || it.isBlank() }
      ?: merchant?.takeIf { it.isNotBlank() }?.let { "name:" + personKey(it) }

  fun monthEntries(start: Long, end: Long) = transaction { mapped(dao.entries(start, end), start, end, GroupBook(dao)) }

  fun allEntries() = transaction { mapped(dao.exportEntries(), Long.MIN_VALUE, Long.MAX_VALUE, GroupBook(dao)) }

  fun saveGroup(draft: GroupDraft) = transaction { GroupBook(dao).save(draft) }

  private fun profiles(): List<Map<String, Any>> {
    val entries = dao.balanceEntries()
    val directory = FriendDirectory(dao.friends())
    val groups = directory.friends.groupBy(directory::root)
    val contacts = dao.contactLinks().associateBy { it.friendId }
    val matches = dao.paymentMatches().groupBy { it.friendId }
    val balances = directory.balances(entries)
    return groups.keys.sortedBy { personKey(directory.label(it)) }.map { friend ->
      val profile = balances[friend.friendId] ?: PersonBalance(directory.label(friend), Balance(), emptyList())
      val settled = profile.balance.toReceive == profile.balance.toPay
      if (settled && friend.reminder != null) dao.updateFriend(friend.copy(reminder = null))
      val aliases = groups.getValue(friend).filter { it != friend }.map {
        mapOf("name" to directory.label(it), "fullName" to it.name, "id" to it.friendId, "direct" to (it.parentId == friend.friendId))
      }
      val identifiers = groups.getValue(friend).flatMap { account ->
        matches[account.friendId].orEmpty().map { it.identifier }
      }
      val contact = contacts[friend.friendId]
      val links = groups.getValue(friend).mapNotNull { contacts[it.friendId] }.filterNot { it.missing }
      profile.asMap() + mapOf("contactNumber" to contact?.number.orEmpty(), "contactMissing" to (contact?.missing == true),
        "contactNumbers" to links.map { it.number }, "previousNames" to links.map { it.previousName }.filter { it.isNotBlank() },
        "fullName" to friend.name, "id" to friend.friendId, "aliases" to aliases,
        "nickname" to friend.nickname.orEmpty(), "archived" to friend.archived,
        "reminder" to (if (settled) "" else friend.reminder.orEmpty()), "paymentKeys" to identifiers)
    }
  }

  fun manageFriend(change: FriendChange) = transaction {
    val directory = FriendDirectory(dao.friends())
    val owner = directory.friends.single { it.friendId == change.owner && it.parentId == null }
    val target = directory.friends.singleOrNull { it.friendId == change.target }
    when (change.action) {
      "profile" -> {
        val renamed = friendRecord(change.name)
        val nickname = UpiParser.normalize(change.nickname)
        require(nickname.length <= 50) { "Use a shorter nickname." }
        dao.updateFriend(owner.copy(name = if (dao.contactLinks().any { it.friendId == owner.friendId }) owner.name else renamed.name, nickname = nickname.ifBlank { null }))
      }
      "archive" -> dao.updateFriend(owner.copy(archived = true))
      "restore" -> dao.updateFriend(owner.copy(archived = false))
      "reminder" -> {
        val date = change.reminder.takeIf { it.isNotBlank() }?.let { LocalDate.parse(it) }
        dao.updateFriend(owner.copy(reminder = date?.toString()))
      }
      "remember" -> {
        val id = change.ids.single()
        val entry = activeEntry(id)
        require(id in dao.upiIds() && entry.kind == "payment" && !entry.repayment &&
          entry.status == "posted" && !entry.review && !entry.reversed && entry.paymentKey() == change.name) {
          "This payment has changed. Open it again."
        }
        dao.rememberMatch(PaymentMatch(change.name, owner.friendId))
      }
      "forget" -> {
        val match = dao.paymentMatches().single { it.identifier == change.name }
        require(directory.root(directory.friends.single { it.friendId == match.friendId }) == owner)
        dao.forgetMatch(match.identifier)
      }
      "link" -> {
        val account = friendRecord(change.name)
        require(directory.named(account.name) == null && dao.insertFriend(account.copy(parentId = owner.friendId)) != -1L) {
          "This name is already in use. Merge the existing friend instead."
        }
      }
      "unlink" -> {
        require(target != null && target.parentId == owner.friendId)
        dao.updateFriend(target.copy(parentId = null))
      }
      "merge", "move" -> {
        require(target != null && target != owner && target.parentId == null)
        if (change.action == "merge") dao.updateFriend(target.copy(parentId = owner.friendId))
        else moveEntries(change.ids, owner, target, directory)
      }
      else -> error("Unknown friend action")
    }
    Unit
  }

  private fun moveEntries(ids: List<Long>, owner: Friend, target: Friend, directory: FriendDirectory) {
    require(ids.isNotEmpty())
    val entries = dao.balanceEntries()
    val before = directory.balances(entries).mapValues { it.value.balance }
    for (id in ids.distinct()) {
      val entry = activeEntry(id)
      require(owner.friendId in directory.effects(entry)) { "This transaction has changed." }
      val moved = if (entry.splitPaise == 0L) entry.copy(personName = target.name, personId = target.friendId) else {
        val shares = entry.shares()
        require(shares.none { directory.rootId(requireNotNull(it.friendId)) == target.friendId }) { "The destination already shares this bill." }
        val (moving, remaining) = shares.partition { directory.rootId(requireNotNull(it.friendId)) == owner.friendId }
        val updated = remaining + Share(target.name, moving.sumOf { it.paise }, target.friendId)
        entry.copy(shareIds = updated.joinToString(",") { requireNotNull(it.friendId) }, splitFriend = updated.singleOrNull()?.name,
          groupShares = if (updated.size > 1) encodeShares(updated) else null)
      }
      dao.update(moved.copy(revision = entry.revision + 1))
    }
    val after = directory.balances(dao.balanceEntries()).mapValues { it.value.balance }
    for (key in listOf(owner.friendId, target.friendId)) {
      val old = before[key] ?: Balance()
      val next = after[key] ?: Balance()
      require(next.toReceive >= minOf(0L, old.toReceive) && next.toPay >= minOf(0L, old.toPay)) {
        "Move the related loans and repayments together to avoid an overpayment."
      }
    }
  }

  fun snapshot(start: Long, end: Long): Map<String, Any> = transaction {
    seedCategories()
    val book = GroupBook(dao)
    mapOf(
      "groups" to book.summary(),
      "monthly" to MonthlyBook(dao, book).list(),
      "recovery" to recoverable(),
      "entries" to mapped(dao.entries(start, end), start, end, book),
      "categories" to dao.categories().map { mapOf("id" to it.id, "name" to it.name, "color" to it.color, "icon" to it.icon) },
      "types" to dao.types().map { mapOf("id" to it.id, "name" to it.name, "classification" to it.classification) },
      "rules" to dao.rules().map {
        mapOf("key" to it.merchantKey, "direction" to it.direction, "categoryId" to it.categoryId)
      },
      "people" to profiles(),
      "patterns" to dao.patterns().map { mapOf("anchor" to it.anchor, "enabled" to it.enabled) },
    )
  }

  fun parse(text: String, sender: String?, time: Long, patterns: List<Pattern> = dao.patterns()): Payment? {
    UpiParser.parse(text, sender, time)?.let { return it }
    val anchor = formatAnchor(text) ?: return null
    val direction = patterns.firstOrNull { it.enabled && it.anchor == anchor }?.direction ?: return null
    return UpiParser.parse(text, sender, time, direction)
  }

  fun savePaste(text: String, payment: Payment, learn: Boolean): Long = transaction {
    val key = if (text.isBlank()) "manual:" + java.util.UUID.randomUUID()
      else "paste:" + UpiParser.digest(UpiParser.normalize(text).lowercase(Locale.ROOT))
    val id = write(payment, key)
    if (learn && payment.kind == "payment" && payment.status == "posted") {
      formatAnchor(text)?.let { dao.putPattern(Pattern(it, payment.direction)) }
    }
    id
  }

  fun formats(): List<Pattern> = dao.patterns()

  fun updateRule(key: String, direction: String, categoryId: Long?) = transaction {
    require(dao.rule(key, direction) != null) { "This payee rule no longer exists." }
    if (categoryId == null) dao.deleteRule(key, direction)
    else {
      require(dao.categories().any { it.id == categoryId }) { "Choose an existing category." }
      dao.putRule(CategoryRule(key, direction, categoryId))
    }
  }

  fun setPattern(anchor: String, enabled: Boolean) = dao.setPattern(anchor, enabled)

  fun capture(text: String, sender: String, time: Long) = transaction {
    val payment = parse(text, sender, time) ?: return@transaction
    val key = smsKey(text, sender, time)
    write(payment, key)
  }

  fun match(payment: Payment, key: String): Long? =
    dao.source(key) ?: referenceMatch(payment)?.id

  fun reviewSms(found: Collection<ScanCandidate>) = transaction {
    val batches = linkedMapOf<Any, MutableList<ScanCandidate>>()
    val updates = mutableSetOf<Any>()
    for (item in found) {
      if (dao.source(item.key) != null) continue
      val p = item.payment
      val existing = referenceMatch(p)
      if (existing?.deleted == true) continue
      // A later bank alert can complete a pending payment or supply a more precise date.
      val key: Any = existing?.id ?: if (p.reference == null) item.key else
        listOf(p.reference, p.amountPaise, p.direction, p.kind, p.bank, p.account)
      if (existing != null) {
        if (existing.status == p.status && existing.timeBasis == p.timeBasis &&
          (existing.merchant != null || p.merchant == null)) continue
        updates.add(key)
      }
      batches.getOrPut(key) { mutableListOf() }.add(item)
    }
    batches.map { (key, items) ->
      val display = items.firstOrNull { it.payment.status == "posted" } ?: items.last()
      SmsBatch(items, display.payment.asMap() + ("update" to (key in updates)))
    }
  }

  fun import(candidates: List<ScanCandidate>): Int = transaction {
    var inserted = 0
    for ((payment, key) in candidates) {
      if (match(payment, key) == null) inserted++
      write(payment, key)
    }
    inserted
  }

  fun addFriend(name: String, nickname: String, separate: Boolean) = transaction {
    val friend = friendRecord(name)
    val existing = dao.friends().filter { personKey(it.name) == personKey(friend.name) }
    require(separate || existing.isEmpty()) { "This friend already exists. Choose the existing profile or create a separate one." }
    val note = UpiParser.normalize(nickname)
    require(note.length <= 50)
    require(dao.insertFriend(friend.copy(nickname = note.ifBlank { null })) != -1L)
    val directory = FriendDirectory(dao.friends())
    directory.label(directory.account(friend.friendId))
  }

  private fun friendRecord(raw: String): Friend {
    val name = UpiParser.normalize(raw)
    require(name.isNotBlank() && name.length <= 100) { "Enter a friend’s name (up to 100 characters)." }
    return Friend(java.util.UUID.randomUUID().toString(), name)
  }

  private fun assignedFriend(id: String?, name: String): Friend {
    val directory = FriendDirectory(dao.friends())
    if (id != null) return directory.account(id)
    return directory.named(name) ?: friendRecord(name).also { require(dao.insertFriend(it) != -1L) }
  }

  fun editEntry(id: Long, draft: ManualEntry): LedgerUndo = transaction {
    val entry = activeEntry(id)
    require(!entry.repayment) { "Edit repayments from the repayment form." }
    val type = resolveType(draft.details)
    val merchant = draft.merchant.trim().take(100)
    val assigned = if (type in setOf("lent", "owed")) {
      assignedFriend(draft.friendId, draft.friendName ?: entry.personName ?: merchant)
    } else null
    require(draft.direction in setOf("credit", "debit"))
    val changes = applyCorrections(entry, draft.amount, draft.date, merchant)
    val directionOverride = if (entry.kind == "payment") draft.direction.takeUnless { it == entry.direction } else null
    val edited = withShares(withDetails(changes, draft.details, type).copy(
      personId = assigned?.friendId, personName = assigned?.name, editedDirection = directionOverride, revision = entry.revision + 1,
    ), draft)
    applyEntryChange(entry, edited)
    LedgerUndo(id, edited.revision, entry, rememberCategory(edited, draft.details))
  }

  private fun withShares(entry: Entry, draft: ManualEntry): Entry {
    val requested = draft.shares.map {
      val friend = assignedFriend(it.friendId, it.name)
      Share(friend.name, requireAmount(it.amount), friend.friendId)
    }
    val ids = requested.takeIf { it.isNotEmpty() }?.joinToString(",") { requireNotNull(it.friendId) }
    val encoded = encodeShares(requested)
    val shares = decodeShares(encoded, entry.visibleAmount, ids)
    if (shares.isNotEmpty()) {
      require(entry.kind == "payment" && entry.classification == "expense" && entry.visibleDirection == "debit" &&
        (entry.splitPaise > 0 || (entry.status == "posted" && !entry.reversed && !entry.review))) { "Choose a completed expense to split." }
    }
    return entry.copy(shareIds = ids, splitFriend = shares.singleOrNull()?.name, splitPaise = shares.sumOf { it.paise },
      groupShares = encoded.takeIf { shares.size > 1 })
  }

  fun startMonthly(id: Long) = transaction { MonthlyBook(dao, GroupBook(dao)).start(id) }

  fun decideMonthly(seed: Long, due: String, action: String, payments: List<Long>) = transaction {
    MonthlyBook(dao, GroupBook(dao)).decide(seed, due, action, payments)
  }

  // Keep the original tombstone for CSV and bank-reference deduplication.
  // Only explicit deletions with a live recovery record can be restored.
  private fun endRecovery(entry: Entry) {
    require(entry.deleted)
    dao.update(entry.copy(revision = entry.revision + 1, notes = "", tags = "", purpose = "",
      categoryId = null, customTypeId = null, personId = null, shareIds = null, splitFriend = null,
      splitPaise = 0, groupShares = null, merchantKey = null))
    dao.forget(entry.id)
  }

  private fun recoverable(): List<Map<String, Any?>> {
    val now = System.currentTimeMillis()
    val directory = FriendDirectory(dao.friends())
    return dao.recovery().mapNotNull { row ->
      val entry = dao.entry(row.entryId)
      if (entry == null || !entry.deleted) {
        dao.forget(row.entryId)
        null
      } else if (row.expires <= now) {
        endRecovery(entry)
        null
      } else directory.display(entry).asMap() + ("expires" to row.expires)
    }
  }

  fun resolveDeletion(id: Long, restore: Boolean) = transaction {
    val row = requireNotNull(dao.recovery().find { it.entryId == id }) { "This deletion is no longer available." }
    val entry = requireNotNull(dao.entry(id)?.takeIf { it.deleted })
    if (restore) {
      require(row.expires > System.currentTimeMillis()) { "The 30-day recovery period has ended." }
      require(!GroupBook(dao).linked(entry)) { "This payment belongs to a group." }
      applyEntryChange(entry, entry.copy(deleted = false, revision = entry.revision + 1))
    } else {
      endRecovery(entry)
      return@transaction
    }
    dao.forget(id)
  }

  fun deleteEntry(id: Long): LedgerUndo = transaction {
    val entry = activeEntry(id)
    val deleted = entry.copy(deleted = true, revision = entry.revision + 1)
    applyEntryChange(entry, deleted)
    dao.addRecovery(Recovery(id, System.currentTimeMillis() + 30L * 86400000))
    LedgerUndo(id, deleted.revision, entry)
  }

  fun undo(change: LedgerUndo) = transaction {
    val current = requireNotNull(dao.entry(change.entryId))
    require(!GroupBook(dao).linked(current)) { "Undo the group addition first." }
    require(current.revision == change.revision) { "This entry has changed since that action." }
    val previous = change.previous
    val restored = if (previous == null) current.copy(deleted = true) else current.copy(
      classification = previous.classification, customTypeId = previous.customTypeId,
      categoryId = previous.categoryId?.takeIf { id -> dao.categories().any { it.id == id } },
      purpose = previous.purpose, notes = previous.notes, tags = previous.tags,
      editedAmount = previous.editedAmount, editedTime = previous.editedTime,
      editedDirection = previous.editedDirection,
      editedMerchant = previous.editedMerchant, personName = previous.personName,
      personId = previous.personId, shareIds = previous.shareIds,
      groupShares = previous.groupShares, splitFriend = previous.splitFriend, splitPaise = previous.splitPaise, repayment = previous.repayment, deleted = previous.deleted,
    )
    applyEntryChange(current, restored.copy(revision = current.revision + 1))
    if (current.deleted) dao.forget(current.id)
    change.rule?.let { rule ->
      if (dao.rule(rule.key, rule.direction) == rule.newCategoryId) {
        if (rule.oldCategoryId == null || dao.categories().none { it.id == rule.oldCategoryId }) {
          dao.deleteRule(rule.key, rule.direction)
        } else {
          dao.putRule(CategoryRule(rule.key, rule.direction, rule.oldCategoryId))
        }
      }
    }
  }

  fun saveRepayment(draft: RepaymentDraft): LedgerUndo = transaction {
    val directory = FriendDirectory(dao.friends())
    val id = directory.rootId(requireNotNull(draft.friendId) { "Choose a friend." })
    val person = directory.balances(dao.balanceEntries())[id]
    requireNotNull(person) { "Choose someone with a loan or debt recorded in Friends." }
    val current = draft.entryId?.let(::activeEntry)
    require(current == null || (current.kind == "payment" && current.status == "posted" && !current.reversed && !current.review)) {
      "Only completed payments can be marked as repayments."
    }
    require(current == null || current.splitPaise == 0L) { "Remove the split before recording a repayment." }
    val direction = current?.visibleDirection ?: draft.direction
    require(direction in setOf("debit", "credit"))
    val previous = current?.let(directory::effects)?.get(id) ?: Balance()
    val outstanding = person.balance - previous
    val net = outstanding.toReceive - outstanding.toPay
    val available = if (direction == "credit") net else -net
    val original = if (current?.repayment == true && previous != Balance()) current.visibleAmount else 0L
    require(requireAmount(draft.amount) <= maxOf(original, available)) { "The repayment exceeds the net balance." }
    val classification = if (direction == "credit") "lent" else "owed"
    val notes = draft.notes.trim().take(2000)
    if (current == null) {
      val entry = Entry(
        amountPaise = requireAmount(draft.amount), direction = direction, status = "posted",
        kind = "payment", time = dateTime(draft.date), timeBasis = "date", merchant = person.name,
        merchantKey = null, bank = null, account = null, reference = null,
        classification = classification, personId = id, personName = directory.account(id).name, repayment = true, notes = notes,
      )
      checkBalanceChange(null, entry)
      LedgerUndo(dao.insert(entry), entry.revision, null)
    } else {
      val assigned = current.personId?.takeIf { current.repayment && directory.rootId(it) == id } ?: id
      val edited = applyCorrections(current, draft.amount, draft.date).copy(
        classification = classification, customTypeId = null,
        personId = assigned, personName = directory.account(assigned).name,
        repayment = true, notes = notes, revision = current.revision + 1,
      )
      applyEntryChange(current, edited)
      LedgerUndo(current.id, edited.revision, current)
    }
  }

  fun unmarkRepayment(id: Long): LedgerUndo = transaction {
    val entry = activeEntry(id)
    require(entry.repayment)
    val restored = entry.copy(
      classification = if (entry.visibleDirection == "credit") "income" else "expense",
      personId = null, personName = null, repayment = false, revision = entry.revision + 1,
    )
    applyEntryChange(entry, restored)
    LedgerUndo(id, restored.revision, entry)
  }

  private fun activeEntry(id: Long): Entry =
    requireNotNull(dao.entry(id)?.takeUnless { it.deleted }) { "This transaction is no longer available." }.also {
      require(!GroupBook(dao).linked(it)) { "This payment belongs to a group." }
    }

  private fun applyCorrections(entry: Entry, amount: String, date: String, merchant: String? = null): Entry {
    val paise = requireAmount(amount)
    val day = LocalDate.parse(date)
    val originalDay = Instant.ofEpochMilli(entry.time).atZone(reportZone).toLocalDate()
    return entry.copy(
      editedAmount = paise.takeUnless { it == entry.amountPaise },
      editedTime = if (day == originalDay) null else day.atTime(12, 0).atZone(reportZone).toInstant().toEpochMilli(),
      editedMerchant = if (merchant == null) entry.editedMerchant else merchant.takeUnless { it == entry.merchant.orEmpty() },
    )
  }

  private fun applyEntryChange(before: Entry, after: Entry) {
    checkBalanceChange(before, after)
    dao.update(after)
  }

  private fun checkBalanceChange(before: Entry?, after: Entry) {
    val directory = FriendDirectory(dao.friends())
    val old = before?.let(directory::effects).orEmpty()
    val new = directory.effects(after)
    if (old.isEmpty() && new.isEmpty()) return
    val people = directory.balances(dao.balanceEntries())
    for (key in old.keys + new.keys) {
      val total = people[key]?.balance ?: Balance()
      val revised = total - (old[key] ?: Balance()) + (new[key] ?: Balance())
      require(revised.toReceive >= minOf(0, total.toReceive) && revised.toPay >= minOf(0, total.toPay)) {
        if (after.repayment && !after.deleted) "The repayment is more than the amount outstanding."
        else "This change would leave an overpayment. Update the related repayment first."
      }
    }
  }

  private fun requireAmount(amount: String) =
    requireNotNull(UpiParser.parsePaise(amount)) { "Enter a valid amount." }

  private fun dateTime(date: String) =
    LocalDate.parse(date).atTime(12, 0).atZone(reportZone).toInstant().toEpochMilli()

  fun mergeCsv(input: CsvInput, apply: Boolean): CsvPreview = transaction {
    if (apply) seedCategories()
    CsvMerge(dao, apply).merge(input)
  }

  fun writeCsv(writer: Writer): Int {
    val export = transaction {
      val entries = dao.exportEntries()
      val categories = dao.categories()
      val types = dao.types()
      val friends = dao.friends()
      val matches = dao.paymentMatches()
      val upi = dao.upiIds().toSet()
      val groups = dao.expenseGroups()
      val events = dao.groupEvents()
      Pair(entries.size + events.count { !it.removed }, {
        CsvLedger.write(writer, entries, categories, types, friends, matches, upi, groups, events)
      })
    }
    export.second()
    return export.first
  }

  fun saveManual(draft: ManualEntry): Long = transaction {
    val type = resolveType(draft.details)
    val name = draft.merchant.trim().take(100)
    require(name.isNotEmpty()) { "Enter a name or payee." }
    require(draft.direction in setOf("debit", "credit"))
    val amount = requireAmount(draft.amount)
    val time = dateTime(draft.date)
    val direction = when (type) {
      "income" -> "credit"
      "expense", "owed", "lent" -> "debit"
      else -> draft.direction
    }
    val friend = if (type == "lent" || type == "owed") assignedFriend(draft.friendId, name) else null
    val entry = Entry(
      personId = friend?.friendId, personName = friend?.name,
      amountPaise = amount, direction = direction, status = "posted",
      kind = if (type == "owed") "obligation" else "payment", time = time, timeBasis = "date",
      merchant = name, merchantKey = nameKey(name),
      bank = null, account = null, reference = null, classification = type,
    )
    val id = dao.insert(withShares(withDetails(entry, draft.details, type), draft))
    rememberCategory(entry, draft.details)
    id
  }

  fun saveType(name: String, classification: String): Long = transaction {
    val title = name.trim().take(36)
    require(title.isNotEmpty()) { "Enter a name for this type." }
    require(classification in classifications)
    require(title.lowercase(Locale.ROOT) !in builtInLabels && dao.typeWithName(title) == null) {
      "A transaction type with that name already exists."
    }
    dao.insertType(TransactionType(name = title, classification = classification))
  }

  fun saveCategory(id: Long, name: String, color: String, icon: String) = transaction {
    seedCategories()
    val title = name.trim().take(35)
    require(title.isNotEmpty()) { "Enter a category name." }
    require(Regex("#[0-9a-fA-F]{6}").matches(color))
    require(Regex("[a-z0-9-]{2,48}").matches(icon))
    require(dao.categoryWithName(title, id) == null) { "A category with that name already exists." }
    val category = Category(id, title, color, icon)
    if (id == 0L) dao.insertCategory(category) else dao.updateCategory(category)
  }

  private fun resolveType(details: EntryDetails): String {
    require(details.classification in classifications)
    val customTypeId = details.customTypeId ?: return details.classification
    return requireNotNull(dao.type(customTypeId)).classification
  }

  private fun withDetails(entry: Entry, details: EntryDetails, classification: String): Entry =
    entry.copy(
      classification = classification, customTypeId = details.customTypeId,
      categoryId = details.categoryId, purpose = details.purpose.trim().take(120),
      notes = details.notes.trim().take(2000), tags = details.tags.split(',').map(String::trim)
        .filter(String::isNotEmpty).distinctBy { it.lowercase(Locale.ROOT) }.take(20).joinToString(", ").take(400),
    )

  private fun rememberCategory(entry: Entry, details: EntryDetails): RuleUndo? {
    if (entry.kind != "payment" || entry.repayment || !details.remember) return null
    val categoryId = details.categoryId ?: return null
    val key = entry.merchantKey?.takeUnless { it.startsWith("payee:") }
      ?: entry.visibleMerchant?.let(::nameKey) ?: return null
    val direction = entry.visibleDirection
    val previous = dao.rule(key, direction)
    dao.putRule(CategoryRule(key, direction, categoryId))
    return RuleUndo(key, direction, previous, categoryId)
  }

  fun deleteCategory(id: Long) = transaction {
    seedCategories()
    dao.deleteCategory(id)
  }

  private fun seedCategories() {
    if (dao.source("internal:category-seed") != null) return
    defaultCategories.forEach(dao::insertCategory)
    dao.insertSource(SourceEvent("internal:category-seed", 0))
  }

  private fun referenceMatch(payment: Payment): Entry? {
    val reference = payment.reference ?: return null
    return dao.byReference(reference, payment.direction, payment.kind, payment.amountPaise)
      .filter { compatible(it, payment) }.singleOrNull()
  }

  private fun compatible(entry: Entry, payment: Payment): Boolean =
    (entry.bank == null || payment.bank == null || entry.bank == payment.bank) &&
      (entry.account == null || payment.account == null || entry.account == payment.account)

  private fun write(payment: Payment, key: String): Long {
    dao.source(key)?.let { return it }
    val existing = referenceMatch(payment)

    val id = if (existing == null) {
      val category = payment.merchantKey?.let { dao.rule(it, payment.direction) }
        ?: payment.merchant?.let { dao.rule(nameKey(it), payment.direction) }
      dao.insert(Entry(
        amountPaise = payment.amountPaise, direction = payment.direction, status = payment.status,
        kind = payment.kind, time = payment.time, timeBasis = payment.timeBasis,
        merchant = payment.merchant, merchantKey = payment.merchantKey, bank = payment.bank,
        account = payment.account, reference = payment.reference,
        classification = if (payment.direction == "debit") "expense" else "income",
        categoryId = category, review = payment.kind == "reversal",
      ))
    } else {
      val betterTime = listOf("received", "date", "payment").indexOf(payment.timeBasis) >
        listOf("received", "date", "payment").indexOf(existing.timeBasis)
      val status = when {
        existing.status == "posted" -> existing.status
        payment.status == "posted" -> payment.status
        existing.status == "failed" -> existing.status
        else -> payment.status
      }
      dao.update(existing.copy(
        status = status, time = if (betterTime) payment.time else existing.time,
        timeBasis = if (betterTime) payment.timeBasis else existing.timeBasis,
        merchant = existing.merchant ?: payment.merchant, merchantKey = existing.merchantKey ?: payment.merchantKey,
        bank = existing.bank ?: payment.bank, account = existing.account ?: payment.account,
      ))
      existing.id
    }
    dao.insertSource(SourceEvent(key, id))
    if (payment.status == "posted" && payment.reference != null) reconcile(payment, id)
    return id
  }

  private fun reconcile(payment: Payment, id: Long) {
    val reference = payment.reference ?: return
    val debit = dao.originalDebits(reference, payment.amountPaise).filter { compatible(it, payment) }.singleOrNull() ?: return
    val reversals = dao.byReference(reference, "credit", "reversal", payment.amountPaise)
      .filter {
        it.status == "posted" && (it.bank == null || debit.bank == null || it.bank == debit.bank) &&
          (it.account == null || debit.account == null || it.account == debit.account) &&
          (it.relatedId == null || it.relatedId == debit.id)
      }
    val reversal = reversals.singleOrNull() ?: return
    if (payment.kind == "reversal" && reversal.id != id) return
    dao.update(debit.copy(reversed = true))
    dao.update(reversal.copy(relatedId = debit.id, review = false))
  }

  private fun <T> transaction(block: () -> T): T = store.transaction(block)

  companion object {
    private val classifications = setOf("expense", "income", "lent", "owed", "transfer")
    private val builtInLabels = setOf("expense", "income", "money i lent", "money i owe", "transfer")

    private fun nameKey(name: String): String =
      "payee:" + UpiParser.normalize(name).lowercase(Locale.ROOT)

    private val safeWords = setOf(
      "upi", "payment", "transaction", "transfer", "of", "for", "via", "completed", "successful",
      "success", "confirmed", "settled", "to", "from", "is", "inr", "rs", "hdfc", "sbi", "icici", "axis",
    )
    private val patternPrefix = Regex("""^(.*?)\s*(?:\bINR\b|\bRs\.?|₹)\s*\d""", RegexOption.IGNORE_CASE)

    fun formatAnchor(text: String): String? {
      val prefix = patternPrefix.find(UpiParser.normalize(text))?.groupValues?.get(1)?.trim() ?: return null
      val words = Regex("[a-z]+").findAll(prefix.lowercase(Locale.ROOT)).map { it.value }.toList()
      return words.takeIf { it.size >= 3 && "upi" in it && it.all(safeWords::contains) }
        ?.joinToString(" ")
    }

    fun smsKey(text: String, sender: String, time: Long): String =
      "sms:" + UpiParser.digest("$sender|$time|${UpiParser.normalize(text)}")
  }
}

internal data class ScanCandidate(val payment: Payment, val key: String)
internal data class SmsBatch(val items: List<ScanCandidate>, val display: Map<String, Any?>)
