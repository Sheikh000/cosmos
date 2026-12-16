package expo.modules.upicapture

import java.io.StringWriter

fun main() {
  val legacy = CsvImport.read("Date,Amount INR,Direction,Name,Category,Tags\n2026-12-01,75.50,debit,Cafe,Food,lunch".reader())
  check(legacy.invalid == 0 && legacy.rows.single().entry.visibleAmount == 7550L)
  check(legacy.rows.single().entry.tags == "lunch" && legacy.rows.single().category?.name == "Food")
  val previous = CsvImport.read(("Date,Amount INR,Direction,Split friend,Friend share INR\n" +
    "2026-12-01,1000,debit,Riya,500").reader()).rows.single().entry
  check(previous.splitFriend == "Riya" && previous.splitPaise == 50000L)
  val lunch = Entry(
    amountPaise = 100000, direction = "debit", status = "posted", kind = "payment",
    time = 0, timeBasis = "date", merchant = "Cafe", merchantKey = null, bank = null,
    account = null, reference = "123456789012", classification = "expense",
    splitPaise = 50000, splitFriend = "Riya",
  )
  val partial = lunch.copy(direction = "credit", classification = "lent", personName = "riya",
    repayment = true, amountPaise = 20000, splitPaise = 0, splitFriend = null)
  val riya = Friend("first", "Riya")
  val dev = Friend("second", "Dev, Jr.")
  val directory = FriendDirectory(listOf(riya, dev))
  val linkedLunch = lunch.copy(shareIds = riya.friendId)
  val linkedPartial = partial.copy(personId = riya.friendId)
  val person = directory.balances(listOf(linkedLunch, linkedPartial)).getValue(riya.friendId)
  check(person.name == "Riya" && person.balance == Balance(toReceive = 30000))
  check(directory.balances(listOf(linkedLunch.copy(reversed = true))).isEmpty())
  check(directory.balances(listOf(linkedLunch.copy(deleted = true))).isEmpty())
  val csv = StringWriter()
  CsvLedger.write(csv, listOf(lunch), emptyList(), emptyList())
  val imported = CsvImport.read(csv.toString().reader()).rows.single().entry
  check(imported.splitFriend == "Riya" && imported.splitPaise == 50000L)
  check(imported.visibleAmount == 100000L && imported.reference == lunch.reference)
  check(imported.personName == null && imported.visibleMerchant == "Cafe")
  check(CsvImport.read(csv.toString().replace("\"500.00\"", "\"1000.00\"").reader()).invalid == 1)
  val friends = listOf(Share("Riya", 33333), Share("Dev, Jr.", 33333))
  val group = lunch.copy(splitFriend = null, groupShares = encodeShares(friends), splitPaise = 66666)
  val linkedGroup = group.copy(shareIds = riya.friendId + "," + dev.friendId)
  val balances = directory.balances(listOf(linkedGroup, linkedPartial)).values.associate { it.name to it.balance.toReceive }
  check(balances == mapOf("Riya" to 13333L, "Dev, Jr." to 33333L))
  check(group.visibleAmount - group.splitPaise == 33334L)
  check(directory.effects(linkedGroup.copy(reversed = true)).isEmpty())
  val groupCsv = StringWriter()
  CsvLedger.write(groupCsv, listOf(group), emptyList(), emptyList())
  val restored = CsvImport.read(groupCsv.toString().reader()).rows.single().entry
  check(restored.shares() == friends && restored.splitPaise == group.splitPaise && restored.portableId == group.portableId)
  check(runCatching { decodeShares("100.00 Dev\n100.00 dev", 100000) }.isFailure)
  check(runCatching { decodeShares("600.00 Dev\n400.00 Riya", 100000) }.isFailure)

  val other = dev.copy(name = "Riya", nickname = "College")
  val sameNames = FriendDirectory(listOf(riya, other))
  val bill = linkedGroup.copy(groupShares = encodeShares(listOf(Share("Riya", 33333), Share("Riya", 33333))))
  check(sameNames.label(riya) != sameNames.label(other))
  check(runCatching { sameNames.named("Riya") }.isFailure)
  val separate = sameNames.balances(listOf(bill, linkedPartial))
  check(separate.getValue(riya.friendId).balance.toReceive == 13333L)
  check(separate.getValue(other.friendId).balance.toReceive == 33333L)
  val renamed = riya.copy(name = "Riya Sharma")
  val merged = FriendDirectory(listOf(renamed, other.copy(parentId = riya.friendId)))
  val combined = merged.balances(listOf(bill, linkedPartial)).values.single()
  check(combined.name == renamed.name && combined.balance.toReceive == 46666L && combined.history.size == 2)
  val backup = StringWriter()
  val match = PaymentMatch("riya@upi", other.friendId)
  CsvLedger.write(backup, listOf(bill, linkedPartial), emptyList(), emptyList(), merged.friends, listOf(match))
  val parsed = CsvImport.read(backup.toString().reader())
  check(parsed.invalid == 0 && parsed.matches == listOf(match))
  val restoredDirectory = FriendDirectory(parsed.friends)
  check(restoredDirectory.rootId(other.friendId) == riya.friendId)
  check(restoredDirectory.balances(parsed.rows.map { it.entry }).values.single().balance == combined.balance)
}
