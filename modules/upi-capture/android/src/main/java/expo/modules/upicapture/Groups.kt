package expo.modules.upicapture

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import java.time.LocalDate
import java.util.UUID

internal const val SELF = "me"
private val stableId = Regex("[a-z0-9-]{16,96}")

@Entity(tableName = "expense_groups")
internal data class ExpenseGroup(@PrimaryKey val groupId: String, val title: String, val memberIds: String) {
  fun members() = listOf(SELF) + memberIds.split(',')
  fun validate(people: Set<String>) {
    val ids = memberIds.split(',')
    require(stableId.matches(groupId) && title.isNotBlank() && title.length <= 80)
    require(ids.distinct().size == ids.size && ids.all { stableId.matches(it) && it in people }) {
      "Choose distinct friends who still exist."
    }
  }
}

@Entity(tableName = "group_events", indices = [Index(value = ["eventId"], unique = true),
  Index(value = ["paymentId"], unique = true), Index(value = ["groupId"])])
internal data class GroupEvent(
  @PrimaryKey(autoGenerate = true) val localId: Long = 0,
  val eventId: String = UUID.randomUUID().toString(), val groupId: String, val title: String,
  val time: Long, val paise: Long, val payer: String, val recipient: String?,
  val portions: String, val paymentId: String? = null, val removed: Boolean = false,
) {
  fun shares(): Map<String, Long> {
    if (portions.isEmpty()) return emptyMap()
    val pairs = portions.split(',').map {
      require(':' in it)
      it.substringBefore(':') to it.substringAfter(':').toLong()
    }
    require(pairs.distinctBy { it.first }.size == pairs.size)
    return pairs.toMap()
  }

  fun validate(group: ExpenseGroup, payment: Entry?) {
    val ids = group.members().toSet()
    require(groupId == group.groupId && stableId.matches(eventId) && title.isNotBlank() && title.length <= 100)
    require(payer in ids && paise in 1..9_000_000_000_000L)
    val parts = shares()
    if (recipient != null) {
      require(recipient in ids && payer != recipient && parts.isEmpty())
    } else {
      var left = paise
      for ((id, amount) in parts) {
        require(id in ids && amount in 1..left) { "Check each participant’s share." }
        left -= amount
      }
      require(left == 0L) { "Shares must add up to the full bill." }
    }
    if (paymentId != null) {
      require(payment != null && payment.portableId == paymentId && !payment.deleted && payment.kind == "payment" &&
        !payment.repayment && payment.splitPaise == 0L && payment.status == "posted" && !payment.review &&
        payment.visibleAmount == paise && payment.visibleDirection == (if (payer == SELF) "debit" else "credit") &&
        payment.classification == (if (payer == SELF) "expense" else "income") &&
        (payer == SELF || recipient == SELF)) { "The linked payment is missing or has changed." }
    }
  }
}

internal data class GroupDebt(val from: String, val to: String, val paise: Long)

// Offset only opposite flows for the exact same pair. Never redirect a debt via a third member.
internal class PairBalances {
  private val pairs = linkedMapOf<Pair<String, String>, Long>()
  private fun owe(from: String, to: String, amount: Long) {
    if (from == to) return
    val key = if (from < to) Pair(from, to) else Pair(to, from)
    pairs[key] = Math.addExact(pairs[key] ?: 0L, if (from < to) amount else -amount)
  }
  fun apply(event: GroupEvent) {
    if (event.recipient != null) owe(event.recipient, event.payer, event.paise)
    else event.shares().forEach { (id, share) -> owe(id, event.payer, share) }
  }
  fun owed(from: String, to: String): Long =
    if (from < to) pairs[Pair(from, to)] ?: 0L else -(pairs[Pair(to, from)] ?: 0L)

  fun debts() = pairs.mapNotNull { (pair, amount) -> when {
    amount > 0 -> GroupDebt(pair.first, pair.second, amount)
    amount < 0 -> GroupDebt(pair.second, pair.first, -amount)
    else -> null
  } }
}

internal fun groupDebts(events: List<GroupEvent>): List<GroupDebt> {
  val balances = PairBalances()
  events.forEach(balances::apply)
  return balances.debts()
}

internal class GroupBook(private val dao: LedgerDao) {
  private val groups = dao.expenseGroups().associateBy { it.groupId }
  private val payments = dao.groupPayments().associateBy { it.portableId }
  private val events = dao.groupEvents().filterNot { it.removed }.groupBy { it.groupId }
  private fun active(event: GroupEvent) = event.paymentId == null || payments[event.paymentId]?.reversed == false
  private fun history(id: String) = events[id].orEmpty().filter(::active)

  fun validate() {
    val people = dao.friends().map { it.friendId }.toSet()
    groups.values.forEach { it.validate(people) }
    events.values.flatten().forEach { it.validate(groups.getValue(it.groupId), payments[it.paymentId]) }
  }

  fun summary(): List<Map<String, Any>> {
    val directory = FriendDirectory(dao.friends())
    return groups.values.map { group ->
      val rows = history(group.groupId)
      val expenses = rows.filter { it.recipient == null }
      mapOf("id" to group.groupId, "name" to group.title,
        "members" to group.members().map { id -> mapOf("id" to id,
          "name" to if (id == SELF) "You" else directory.label(directory.account(id))) },
        "total" to expenses.sumOf { it.paise }, "mine" to expenses.sumOf { it.shares()[SELF] ?: 0L },
        "debts" to groupDebts(rows).map { mapOf("from" to it.from, "to" to it.to, "paise" to it.paise) },
        "events" to events[group.groupId].orEmpty().map { event ->
          val original = payments[event.paymentId]
          mapOf("id" to event.eventId, "title" to event.title, "time" to (original?.visibleTime ?: event.time),
            "originalName" to original?.visibleMerchant, "bank" to original?.bank, "reference" to original?.reference, "payer" to event.payer,
            "recipient" to event.recipient, "paise" to event.paise, "shares" to event.shares(),
            "linked" to (event.paymentId != null), "reversed" to !active(event))
        })
    }
  }

  fun save(draft: GroupDraft): String {
    val directory = FriendDirectory(dao.friends())
    if (draft.action == "create" || draft.action == "members") {
      val existing = if (draft.action == "members") requireNotNull(groups[draft.groupId]) else null
      val names = directory.friends.map { personKey(it.name) }.toMutableSet()
      val newIds = draft.newNames.map { raw ->
        val name = UpiParser.normalize(raw)
        require(name.length in 1..100 && names.add(personKey(name))) { "Select the existing friend or create a separate profile in Friends." }
        val friend = Friend(UUID.randomUUID().toString(), name)
        require(dao.insertFriend(friend) != -1L)
        friend.friendId
      }
      require(draft.members.all { directory.account(it).parentId == null })
      val ids = existing?.memberIds?.split(',').orEmpty() + draft.members + newIds
      val group = ExpenseGroup(existing?.groupId ?: UUID.randomUUID().toString(),
        existing?.title ?: UpiParser.normalize(draft.title), ids.joinToString(","))
      group.validate(directory.byId.keys + newIds)
      if (existing == null) dao.insertGroup(group) else dao.updateGroup(group)
      return group.groupId
    }
    val group = requireNotNull(groups[draft.groupId]) { "Choose a group." }
    if (draft.action == "remove") {
      val last = events[group.groupId].orEmpty().maxByOrNull { it.localId }
      require(last != null && last.eventId == draft.eventId) { "Only the last addition can be undone." }
      dao.updateGroupEvent(last.copy(removed = true, paymentId = null))
      return group.groupId
    }
    require(draft.action == "expense" || draft.action == "settle")
    val amount = requireNotNull(UpiParser.parsePaise(draft.amount)) { "Enter a valid amount." }
    val recipient = draft.recipient.takeIf { draft.action == "settle" }
    val payment = draft.entryId?.let { requireNotNull(dao.entry(it)) }
    if (payment != null) require(payment.portableId != null && !payment.reversed && payment.portableId !in payments) {
      "This payment is unavailable or already linked. Choose another payment."
    }
    val time = payment?.visibleTime ?: LocalDate.parse(draft.date).atTime(12, 0).atZone(reportZone).toInstant().toEpochMilli()
    val parts = draft.shares.joinToString(",") {
      val id = requireNotNull(it.friendId)
      require(id in group.members())
      id + ":" + requireNotNull(UpiParser.parsePaise(it.amount))
    }
    val event = GroupEvent(groupId = group.groupId, title = if (recipient == null) UpiParser.normalize(draft.title) else "Settlement",
      time = time, paise = amount, payer = draft.payer, recipient = recipient, portions = parts, paymentId = payment?.portableId)
    event.validate(group, payment)
    if (recipient != null) require(groupDebts(history(group.groupId)).any {
      it.from == event.payer && it.to == recipient && amount <= it.paise
    }) { "This amount exceeds the outstanding debt. Check the current balance." }
    dao.insertGroupEvent(event)
    return group.groupId
  }

  // Project each personal event once. The original bank row stays intact for unlinking and SMS deduplication.
  fun activity(start: Long, end: Long, directory: FriendDirectory): List<Map<String, Any?>> {
    val result = mutableListOf<Map<String, Any?>>()
    for ((id, items) in events) for (event in items) {
      if (!active(event)) continue
      val bank = payments[event.paymentId]
      val time = bank?.visibleTime ?: event.time
      if (time < start || time >= end) continue
      val paid = event.payer == SELF
      val settlement = event.recipient != null
      val shares = event.shares()
      val mine = shares[SELF] ?: 0L
      if (!paid && (if (settlement) event.recipient != SELF else mine == 0L)) continue
      val other = if (paid) event.recipient else event.payer
      val amount = if (paid || settlement) event.paise else mine
      val row = Entry(id = bank?.id ?: -event.localId, amountPaise = amount,
        direction = if (settlement && !paid) "credit" else "debit", status = "posted", kind = "payment",
        time = time, timeBasis = bank?.visibleTimeBasis ?: "date", merchant = event.title,
        merchantKey = null, bank = bank?.bank, account = bank?.account, reference = bank?.reference,
        classification = if (!settlement) "expense" else if (paid) "owed" else "lent",
        categoryId = if (!settlement) bank?.categoryId else null, tags = bank?.tags.orEmpty(),
        purpose = groups.getValue(id).title, notes = bank?.notes.orEmpty(), personId = other,
        personName = if (settlement) other?.let { directory.label(directory.account(it)) } else null,
        repayment = settlement, portableId = event.eventId)
      val others = if (paid) shares.filterKeys { it != SELF }.map { (key, value) ->
        Share(directory.label(directory.account(key)), value, key)
      } else emptyList()
      result.add(row.asMap() + mapOf("groupId" to id, "groupEventId" to event.eventId,
        "groupPaidBy" to if (paid) "You" else directory.label(directory.account(event.payer)),
        "splitPaise" to others.sumOf { it.paise },
        "shares" to others.map { mapOf("friendId" to it.friendId, "name" to it.name, "paise" to it.paise) }))
    }
    return result
  }

  fun linked(entry: Entry) = entry.portableId in payments
}
