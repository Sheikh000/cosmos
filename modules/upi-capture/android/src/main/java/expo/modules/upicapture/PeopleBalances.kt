package expo.modules.upicapture

import java.util.Locale

internal fun personKey(name: String): String = UpiParser.normalize(name).lowercase(Locale.ROOT)

internal data class Share(val name: String, val paise: Long, val friendId: String? = null)

// Names are normalized to one line. The fixed-point amount ends at the first space.
internal fun encodeShares(shares: List<Share>): String = shares.joinToString("\n") {
  java.math.BigDecimal.valueOf(it.paise, 2).toPlainString() + " " + it.name
}

internal fun decodeShares(value: String, total: Long, ids: String? = null): List<Share> {
  if (value.isEmpty()) return emptyList()
  val identifiers = ids?.split(',')
  val lines = value.lines()
  require(identifiers == null || identifiers.size == lines.size)
  val names = mutableSetOf<String>()
  var remaining = total
  return lines.mapIndexed { index, line ->
    val name = UpiParser.normalize(line.substringAfter(' ', ""))
    val amount = line.substringBefore(' ')
    val paise = requireNotNull(UpiParser.parsePaise(amount)) { "Enter a valid share for each friend." }
    require(name.length in 1..100 && names.add(identifiers?.get(index) ?: personKey(name))) { "Give each friend a different name." }
    require(paise < remaining) { "Leave a positive share for yourself." }
    remaining -= paise
    Share(name, paise, identifiers?.get(index))
  }
}

internal fun Entry.shares(): List<Share> = when {
  groupShares != null -> decodeShares(groupShares, visibleAmount, shareIds)
  splitFriend != null && splitPaise > 0 -> listOf(Share(splitFriend, splitPaise, shareIds))
  else -> emptyList()
}

internal data class Balance(val toReceive: Long = 0, val toPay: Long = 0) {
  operator fun plus(other: Balance) = Balance(toReceive + other.toReceive, toPay + other.toPay)
  operator fun minus(other: Balance) = Balance(toReceive - other.toReceive, toPay - other.toPay)
}

internal fun Entry.balanceName(): String? {
  if (deleted || reversed || review || status != "posted") return null
  if (splitPaise > 0) return null
  val counts = repayment || when (classification) {
    "lent" -> kind == "payment" && visibleDirection == "debit"
    "owed" -> kind == "obligation" || kind == "payment"
    else -> false
  }
  return if (counts) (personName ?: visibleMerchant)?.let(UpiParser::normalize)?.ifBlank { null } else null
}

internal fun Entry.balanceEffect(): Balance = when {
  repayment && visibleDirection == "credit" -> Balance(toReceive = -visibleAmount)
  repayment -> Balance(toPay = -visibleAmount)
  classification == "lent" -> Balance(toReceive = visibleAmount)
  else -> Balance(toPay = visibleAmount)
}

internal data class PersonBalance(val name: String, val balance: Balance, val history: List<Entry>) {
  fun asMap() = mapOf(
    "name" to name, "receivable" to maxOf(0L, balance.toReceive - balance.toPay),
    "payable" to maxOf(0L, balance.toPay - balance.toReceive),
    "grossReceive" to balance.toReceive, "grossPay" to balance.toPay,
    "entries" to history.map(Entry::asMap),
  )
}

// Storage and balance arithmetic use IDs. Labels are only for display and legacy input.
internal class FriendDirectory(val friends: List<Friend>) {
  val byId = friends.associateBy { it.friendId }
  private val byName = friends.groupBy { personKey(it.name) }
  private val labels = buildMap<String, String> {
    val used = byName.keys.toMutableSet()
    for (friend in friends.sortedBy { it.friendId }) {
      var label = friend.name
      if (byName.getValue(personKey(label)).size > 1) {
        val suffix = friend.nickname?.take(24) ?: friend.friendId.take(6)
        label = friend.name.take(70) + " · " + suffix
        var i = 1
        while (!used.add(personKey(label))) label = friend.name.take(60) + " · " + suffix + " " + i++
      }
      put(friend.friendId, label)
    }
  }
  fun label(friend: Friend) = labels.getValue(friend.friendId)
  fun root(friend: Friend): Friend {
    var current = friend
    while (current.parentId != null) current = byId.getValue(requireNotNull(current.parentId))
    return current
  }
  fun account(id: String) = requireNotNull(byId[id]) { "Friend no longer available. Please select again." }
  fun rootId(id: String) = root(account(id)).friendId
  fun named(name: String): Friend? {
    val options = byName[personKey(name)].orEmpty()
    require(options.size <= 1) { "Several friends have this name. Select a friend from the list." }
    return options.singleOrNull()
  }
  fun display(entry: Entry): Entry {
    val shares = entry.shares().map { share ->
      share.friendId?.let { share.copy(name = label(account(it))) } ?: share
    }
    return entry.copy(personName = entry.personId?.let { label(account(it)) } ?: entry.personName,
      splitFriend = shares.singleOrNull()?.name, groupShares = if (shares.size > 1) encodeShares(shares) else null)
  }
  fun effects(entry: Entry): Map<String, Balance> {
    if (entry.deleted || entry.reversed || entry.review || entry.status != "posted") return emptyMap()
    if (entry.splitPaise > 0) return entry.shares().groupingBy { rootId(requireNotNull(it.friendId)) }
      .fold(Balance()) { sum, share -> sum + Balance(toReceive = share.paise) }
    if (!entry.repayment && !(entry.kind == "payment" && entry.classification == "lent" && entry.visibleDirection == "debit") &&
        !(entry.classification == "owed" && entry.kind in setOf("payment", "obligation"))) return emptyMap()
    if (entry.personId == null && entry.balanceName() == null) return emptyMap()
    return mapOf(rootId(requireNotNull(entry.personId)) to entry.balanceEffect())
  }
  fun balances(entries: List<Entry>): Map<String, PersonBalance> =
    entries.flatMap { entry -> effects(entry).map { (id, effect) -> Triple(id, entry, effect) } }
      .groupBy { it.first }.mapValues { (id, items) ->
        PersonBalance(label(account(id)), items.fold(Balance()) { sum, item -> sum + item.third }, items.map { display(it.second) })
      }
}

internal data class LedgerUndo(val entryId: Long, val revision: Long, val previous: Entry?, val rule: RuleUndo? = null)
internal data class RuleUndo(val key: String, val direction: String, val oldCategoryId: Long?, val newCategoryId: Long)
