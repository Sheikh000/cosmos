package expo.modules.upicapture

import java.io.StringWriter
import java.lang.reflect.Proxy

// Exercise the real Ledger, CsvMerge and GroupBook without Android storage.
// Fail on unexpected DAO calls. SQLite constraints and rollback need device tests.
private class MemoryStore : LedgerStore {
  val a = "friend-0000000001"
  val b = "friend-0000000002"
  val group = ExpenseGroup("group-00000000001", "Trip", "$a,$b")
  val friends = listOf(Friend(a, "Sam", friendId = a), Friend(b, "Sam", friendId = b))
  val rows = mutableMapOf<Long, Entry>()
  val recovery = mutableMapOf<Long, Recovery>()
  val events = mutableListOf<GroupEvent>()
  override fun <T> transaction(block: () -> T) = block()
  override val dao = Proxy.newProxyInstance(LedgerDao::class.java.classLoader, arrayOf(LedgerDao::class.java)) { _, method, args ->
    when (method.name) {
      "friends" -> friends
      "expenseGroups" -> listOf(group)
      "groupEvents" -> events.reversed()
      "insertGroupEvent" -> events.add((args[0] as GroupEvent).copy(localId = events.size + 1L))
      "groupPayments", "categories", "types", "csvSources", "paymentMatches" -> emptyList<Any>()
      "balanceEntries" -> rows.values.filterNot { it.deleted || it.reversed }
      "importIndex" -> rows.values.toList()
      "entry" -> rows[args[0] as Long]
      "update" -> (args[0] as Entry).let { rows[it.id] = it }
      "insert" -> (rows.size + 1L).also { rows[it] = (args[0] as Entry).copy(id = it) }
      "addRecovery" -> (args[0] as Recovery).let { recovery[it.entryId] = it }
      "recovery" -> recovery.values.toList()
      "forget" -> recovery.remove(args[0] as Long)
      else -> error("Unexpected DAO call: " + method.name)
    }
  } as LedgerDao
}

private fun rejected(block: () -> Unit) {
  check(runCatching(block).exceptionOrNull() is IllegalArgumentException)
}

fun main() {
  val store = MemoryStore()
  val ledger = Ledger(store)
  val (a, b) = store.friends.map { it.friendId }
  val bill = Entry(id = 1, amountPaise = 90000, direction = "debit", status = "posted", kind = "payment",
    time = 0, timeBasis = "date", merchant = "Cafe", merchantKey = null, bank = null,
    account = null, reference = "123456789012", classification = "expense", notes = "Lunch",
    splitPaise = 60000, groupShares = encodeShares(listOf(Share("Sam", 30000), Share("Sam", 30000))), shareIds = "$a,$b")
  store.rows[1] = bill
  fun balance() = FriendDirectory(store.friends).balances(store.rows.values.toList())[a]?.balance?.toReceive ?: 0L
  fun repay(value: String) = ledger.saveRepayment(RepaymentDraft().apply {
    friendId = a; amount = value; date = "2026-12-01"; direction = "credit"
  })
  val partial = repay("100")
  check(balance() == 20000L)
  rejected { repay("200.01") }
  rejected { ledger.deleteEntry(1) }
  ledger.deleteEntry(partial.entryId)
  check(balance() == 30000L)
  ledger.resolveDeletion(partial.entryId, true)
  check(balance() == 20000L)
  ledger.undo(repay("200").also { check(balance() == 0L) })
  ledger.deleteEntry(partial.entryId)
  val undo = ledger.deleteEntry(1)
  check(balance() == 0L)
  ledger.undo(undo)
  check(balance() == 30000L && store.rows.getValue(1).amountPaise == 90000L)
  ledger.deleteEntry(1)
  val deadline = store.recovery.getValue(1)
  store.recovery[1] = deadline.copy(expires = 0)
  rejected { ledger.resolveDeletion(1, true) }
  store.recovery[1] = deadline
  ledger.resolveDeletion(1, true)
  check(store.rows.getValue(1).shareIds == "$a,$b" && balance() == 30000L)
  ledger.deleteEntry(1)
  ledger.resolveDeletion(1, false)
  rejected { ledger.resolveDeletion(1, true) }
  check(store.rows.getValue(1).deleted && store.rows.getValue(1).notes.isEmpty())
  val csv = StringWriter()
  CsvLedger.write(csv, listOf(bill), emptyList(), emptyList(), store.friends)
  val input = CsvImport.read(csv.toString().reader())
  check(CsvMerge(store.dao, false).merge(input).duplicates == 1)
  val group = store.group
  fun expense(payer: String, portions: String, total: Long) = GroupEvent(groupId = group.groupId,
    title = "Trip", time = 0, paise = total, payer = payer, recipient = null, portions = portions)
  val first = expense(SELF, "me:3334,$a:3333,$b:3333", 10000)
  first.validate(group, null)
  rejected { first.copy(paise = 9999).validate(group, null) }
  store.events.add(first)
  store.events.add(expense(a, "$b:2000", 2000))
  fun settle(value: String) = ledger.saveGroup(GroupDraft().apply {
    action = "settle"; groupId = group.groupId; payer = a; recipient = SELF; amount = value; date = "2026-12-02"
  })
  settle("10")
  check(groupDebts(store.events).contains(GroupDebt(a, SELF, 2333)))
  rejected { settle("23.34") }
  settle("23.33")
  check(groupDebts(store.events).toSet() == setOf(GroupDebt(b, SELF, 3333), GroupDebt(b, a, 2000)))
  store.events.add(expense(b, "me:1200", 1200))
  val book = GroupBook(store.dao)
  book.validate()
  check(book.summary().single()["mine"] == 4534L && balance() == 0L)
  check(book.activity(-1, 1, FriendDirectory(store.friends)).size == 2)
  println("Financial checks passed")
}
