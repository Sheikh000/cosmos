package expo.modules.upicapture

import java.io.Writer
import java.math.BigDecimal
import java.time.Instant

internal object CsvLedger {
  private val headers = listOf(
    "Date", "Time", "Amount INR", "Direction", "Kind", "Status", "Type", "Name", "Person",
    "Category", "Purpose", "Tags", "Notes", "Bank", "Account suffix", "Reference",
    "Entry ID", "Classification", "Category color", "Category icon", "Time basis", "Split friend", "Friend share INR", "Group shares INR",
  )

  fun write(writer: Writer, entries: List<Entry>, categories: List<Category>, types: List<TransactionType>) {
    val categoryById = categories.associateBy { it.id }
    val typeNames = types.associate { it.id to it.name }
    writer.write("\uFEFF")
    writer.write(headers.joinToString(",") + "\r\n")
    for (entry in entries) {
      val at = Instant.ofEpochMilli(entry.visibleTime).atZone(reportZone)
      val status = when {
        entry.reversed -> "reversed"
        entry.review -> "needs review"
        else -> entry.status
      }
      val category = categoryById[entry.categoryId]
      val values = listOf(
        at.toLocalDate().toString(), if (entry.visibleTimeBasis == "date") "" else at.toLocalTime().withNano(0).toString(),
        BigDecimal.valueOf(entry.visibleAmount, 2).toPlainString(), if (entry.kind == "obligation") "" else entry.visibleDirection,
        entry.visibleKind, status, typeNames[entry.customTypeId] ?: entry.classification,
        entry.visibleMerchant, entry.personName ?: entry.balanceName()?.takeIf { entry.splitPaise == 0L }, category?.name,
        entry.purpose, entry.tags, entry.notes, entry.bank, entry.account, entry.reference,
        entry.portableId, entry.classification, category?.color, category?.icon, entry.visibleTimeBasis,
        entry.splitFriend, entry.splitPaise.takeIf { entry.splitFriend != null }?.let { BigDecimal.valueOf(it, 2).toPlainString() },
        entry.groupShares,
      )
      writer.write(values.joinToString(",") { cell(it.orEmpty()) })
      writer.write("\r\n")
    }
  }

  private fun needsProtection(value: String): Boolean =
    value.trimStart().firstOrNull() in "=+-@".toSet() ||
      value.firstOrNull() in setOf('\t', '\r', '\n')

  fun decode(value: String, escapedApostrophes: Boolean): String {
    if (!value.startsWith("'")) return value
    val rest = value.drop(1)
    return if (needsProtection(rest) || (escapedApostrophes && rest.startsWith("'"))) rest else value
  }

  private fun cell(value: String): String {
    val plain = if (value.startsWith("'") || needsProtection(value)) "'$value" else value
    return "\"" + plain.replace("\"", "\"\"") + "\""
  }
}
