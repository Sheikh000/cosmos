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
  val person = summarizePeople(listOf(lunch, partial)).single()
  check(person.name == "Riya" && person.balance == Balance(toReceive = 30000))
  check(summarizePeople(listOf(lunch.copy(reversed = true))).isEmpty())
  check(summarizePeople(listOf(lunch.copy(deleted = true))).isEmpty())
  val csv = StringWriter()
  CsvLedger.write(csv, listOf(lunch), emptyList(), emptyList())
  val imported = CsvImport.read(csv.toString().reader()).rows.single().entry
  check(imported.splitFriend == "Riya" && imported.splitPaise == 50000L)
  check(imported.visibleAmount == 100000L && imported.reference == lunch.reference)
  check(imported.personName == null && imported.visibleMerchant == "Cafe")
  check(CsvImport.read(csv.toString().replace("\"500.00\"", "\"1000.00\"").reader()).invalid == 1)
  val friends = listOf(Share("Riya", 33333), Share("Dev, Jr.", 33333))
  val group = lunch.copy(splitFriend = null, groupShares = encodeShares(friends), splitPaise = 66666)
  val balances = summarizePeople(listOf(group, partial)).associate { it.name to it.balance.toReceive }
  check(balances == mapOf("Riya" to 13333L, "Dev, Jr." to 33333L))
  check(group.visibleAmount - group.splitPaise == 33334L)
  check(group.copy(reversed = true).effects().isEmpty())
  val groupCsv = StringWriter()
  CsvLedger.write(groupCsv, listOf(group), emptyList(), emptyList())
  val restored = CsvImport.read(groupCsv.toString().reader()).rows.single().entry
  check(restored.shares() == friends && restored.splitPaise == group.splitPaise && restored.portableId == group.portableId)
  check(runCatching { decodeShares("100.00 Dev\n100.00 dev", 100000) }.isFailure)
  check(runCatching { decodeShares("600.00 Dev\n400.00 Riya", 100000) }.isFailure)
}
