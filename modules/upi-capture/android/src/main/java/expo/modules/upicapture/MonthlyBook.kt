package expo.modules.upicapture

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth

// A reminder advances only after an explicit decision for its current due date.
internal class MonthlyBook(private val dao: LedgerDao, private val groups: GroupBook) {
  private val used by lazy { dao.usedPayments().toSet() }

  private fun eligible(entry: Entry) = !entry.deleted && !entry.review && !entry.reversed &&
    entry.status == "posted" && entry.kind == "payment" && entry.classification == "expense" &&
    entry.visibleDirection == "debit" && !entry.repayment && entry.splitPaise == 0L &&
    entry.id !in used && !groups.linked(entry)

  private fun next(date: LocalDate, anchor: Int): String {
    val month = YearMonth.from(date).plusMonths(1)
    return month.atDay(minOf(anchor, month.lengthOfMonth())).toString()
  }

  fun start(id: Long) {
    val entry = requireNotNull(dao.entry(id))
    require(eligible(entry)) { "Choose a completed, unshared expense without a reminder." }
    val name = requireNotNull(entry.visibleMerchant)
    val day = Instant.ofEpochMilli(entry.visibleTime).atZone(reportZone).toLocalDate()
    require(dao.monthly().none { it.name.equals(name, true) && it.paise == entry.visibleAmount }) {
      "This expense already has a monthly reminder."
    }
    dao.addMonthly(MonthlyExpense(id, name, entry.visibleAmount, entry.categoryId, day.dayOfMonth, next(day, day.dayOfMonth)))
    dao.markPaid(MonthlyPayment(id, id))
  }

  private fun matches(plan: MonthlyExpense): List<Entry> {
    val due = LocalDate.parse(plan.due)
    val start = due.minusDays(7).atStartOfDay(reportZone).toInstant().toEpochMilli()
    val end = due.plusDays(8).atStartOfDay(reportZone).toInstant().toEpochMilli()
    val today = LocalDate.now(reportZone)
    val nearby = dao.entries(start, end)
    val additional = if (today in due.minusDays(7)..due.plusDays(7)) emptyList() else
      dao.entries(today.atStartOfDay(reportZone).toInstant().toEpochMilli(),
        today.plusDays(1).atStartOfDay(reportZone).toInstant().toEpochMilli())
    return (nearby + additional).filter { it.visibleAmount == plan.paise && eligible(it) }
      .sortedByDescending { plan.name.equals(it.visibleMerchant, true) }
  }

  fun list() = dao.monthly().map { plan ->
    mapOf("seed" to plan.seed, "name" to plan.name, "paise" to plan.paise, "due" to plan.due,
      "matches" to matches(plan).map { mapOf("id" to it.id, "time" to it.visibleTime, "merchant" to it.visibleMerchant) })
  }

  fun decide(seed: Long, due: String, action: String, payments: List<Long>) {
    val plan = requireNotNull(dao.monthly().find { it.seed == seed && it.due == due }) { "This reminder has changed." }
    when (action) {
      "stop" -> {
        dao.releasePayments(seed)
        dao.stopMonthly(seed)
        return
      }
      "skip" -> Unit
      "link" -> {
        val payment = payments.single()
        require(matches(plan).any { it.id == payment }) { "That payment is no longer available." }
        dao.markPaid(MonthlyPayment(payment, seed))
      }
      "paid" -> {
        require(matches(plan).map { it.id }.toSet() == payments.toSet()) { "Possible payments changed. Review them again." }
        val id = dao.insert(Entry(amountPaise = plan.paise, direction = "debit", status = "posted",
          kind = "payment", time = System.currentTimeMillis(), timeBasis = "date", merchant = plan.name,
          merchantKey = null, bank = null, account = null, reference = null, classification = "expense",
          categoryId = plan.category?.takeIf { id -> dao.categories().any { it.id == id } }))
        dao.markPaid(MonthlyPayment(id, seed))
      }
      else -> error("Unknown reminder action.")
    }
    dao.advance(plan.copy(due = next(LocalDate.parse(due), plan.anchor)))
  }
}
