package expo.modules.upicapture

import java.util.Locale

internal fun personKey(name: String): String = UpiParser.normalize(name).lowercase(Locale.ROOT)

internal data class Share(val name: String, val paise: Long)

// Names are normalized to one line. The fixed-point amount ends at the first space.
internal fun encodeShares(shares: List<Share>): String = shares.joinToString("\n") {
  java.math.BigDecimal.valueOf(it.paise, 2).toPlainString() + " " + it.name
}

internal fun decodeShares(value: String, total: Long): List<Share> {
  if (value.isEmpty()) return emptyList()
  val names = mutableSetOf<String>()
  var remaining = total
  return value.lines().map { line ->
    val name = UpiParser.normalize(line.substringAfter(' ', ""))
    val amount = line.substringBefore(' ')
    val paise = requireNotNull(UpiParser.parsePaise(amount)) { "Enter a valid share for each friend." }
    require(name.length in 1..100 && names.add(personKey(name))) { "Give each friend a different name." }
    require(paise < remaining) { "Leave a positive share for yourself." }
    remaining -= paise
    Share(name, paise)
  }
}

internal fun Entry.shares(): List<Share> = when {
  groupShares != null -> decodeShares(groupShares, visibleAmount)
  splitFriend != null && splitPaise > 0 -> listOf(Share(splitFriend, splitPaise))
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

internal fun Entry.effects(): Map<String, Balance> {
  if (deleted || reversed || review || status != "posted") return emptyMap()
  if (splitPaise > 0) return shares().associate { it.name to Balance(toReceive = it.paise) }
  return balanceName()?.let { mapOf(it to balanceEffect()) }.orEmpty()
}

// Resolve names at read time so unlinking restores the original accounts and history.
internal class FriendDirectory(val friends: List<Friend>) {
  private val byId = friends.associateBy { it.friendId }
  private val byKey = friends.associateBy { it.key }
  fun root(friend: Friend): Friend {
    var current = friend
    while (current.parentId != null) current = byId.getValue(requireNotNull(current.parentId))
    return current
  }
  fun resolve(name: String) = byKey[personKey(name)]?.let { root(it).name } ?: name
  fun key(name: String) = personKey(resolve(name))
}

internal fun Entry.groupedEffects(resolve: (String) -> String): Map<String, Balance> =
  effects().entries.groupingBy { resolve(it.key) }.fold(Balance()) { total, item -> total + item.value }

internal fun summarizePeople(entries: List<Entry>, resolve: (String) -> String = { it }): List<PersonBalance> =
  entries.flatMap { entry -> entry.groupedEffects(resolve).map { (name, effect) -> Triple(name, entry, effect) } }
    .groupBy { personKey(it.first) }
    .values.map { group ->
      val name = (group.firstOrNull { !it.second.repayment } ?: group.first()).first
      PersonBalance(name, group.fold(Balance()) { total, row -> total + row.third }, group.map { it.second })
    }.sortedBy { personKey(it.name) }

internal data class LedgerUndo(val entryId: Long, val revision: Long, val previous: Entry?, val rule: RuleUndo? = null)
internal data class RuleUndo(val key: String, val direction: String, val oldCategoryId: Long?, val newCategoryId: Long)
