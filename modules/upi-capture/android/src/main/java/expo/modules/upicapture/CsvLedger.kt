package expo.modules.upicapture

import java.io.Writer
import java.math.BigDecimal
import java.time.Instant

internal object CsvLedger {
  private val headers = listOf(
    "Date", "Time", "Amount INR", "Direction", "Kind", "Status", "Type", "Name", "Person",
    "Category", "Purpose", "Tags", "Notes", "Bank", "Account suffix", "Reference",
    "Entry ID", "Classification", "Category color", "Category icon", "Time basis", "Split friend", "Friend share INR", "Group shares INR",
    "Friend ID", "Share IDs", "Parent ID", "Nickname", "Archived", "Reminder", "Payment key", "UPI",
    "Group ID", "Member IDs", "Payer ID", "Recipient ID", "Portions paise", "Linked payment ID",
    "Group amount INR", "Group name", "Group members", "Paid by", "Paid to", "Group shares",
  )

  fun write(writer: Writer, entries: List<Entry>, categories: List<Category>, types: List<TransactionType>,
    friends: List<Friend> = emptyList(), matches: List<PaymentMatch> = emptyList(), upi: Set<Long> = emptySet(),
    groups: List<ExpenseGroup> = emptyList(), events: List<GroupEvent> = emptyList()) {
    val categoryById = categories.associateBy { it.id }
    val typeNames = types.associate { it.id to it.name }
    writer.write("\uFEFF")
    writer.write(headers.joinToString(",") + "\r\n")
    fun metadata(values: Map<String, String?>) {
      writer.write(headers.joinToString(",") { cell(values[it].orEmpty()) } + "\r\n")
    }
    for (friend in friends) metadata(mapOf(
      "Kind" to "friend", "Name" to friend.name, "Friend ID" to friend.friendId,
      "Parent ID" to friend.parentId, "Nickname" to friend.nickname, "Archived" to friend.archived.toString(),
      "Reminder" to friend.reminder,
    ))
    for (match in matches) metadata(mapOf("Kind" to "match", "Payment key" to match.identifier, "Friend ID" to match.friendId))
    val directory = FriendDirectory(friends)
    fun label(id: String) = if (id == SELF) "You" else directory.label(directory.account(id))
    for (group in groups) metadata(mapOf("Kind" to "group", "Name" to group.title, "Group ID" to group.groupId,
      "Member IDs" to group.memberIds, "Group members" to group.members().joinToString(", ", transform = ::label)))
    val groupNames = groups.associate { it.groupId to it.title }
    val reversed = entries.filter { it.reversed }.mapNotNull { it.portableId }.toSet()
    for (event in events.asReversed()) {
      if (event.removed) continue
      metadata(mapOf("Kind" to if (event.recipient == null) "group expense" else "group settlement",
        "Date" to Instant.ofEpochMilli(event.time).atZone(reportZone).toLocalDate().toString(),
        "Name" to event.title, "Group ID" to event.groupId, "Entry ID" to event.eventId,
        "Group name" to groupNames[event.groupId], "Status" to if (event.paymentId in reversed) "reversed" else "posted",
        "Group amount INR" to BigDecimal.valueOf(event.paise, 2).toPlainString(),
        "Payer ID" to event.payer, "Recipient ID" to event.recipient, "Portions paise" to event.portions,
        "Linked payment ID" to event.paymentId, "Paid by" to label(event.payer), "Paid to" to event.recipient?.let(::label),
        "Group shares" to event.shares().entries.joinToString(", ") { label(it.key) + " " + BigDecimal.valueOf(it.value, 2).toPlainString() }))
    }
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
        entry.groupShares, entry.personId, entry.shareIds, null, null, null, null,
        entry.merchantKey.takeIf { entry.id in upi }, if (entry.id in upi) "true" else null,
      )
      writer.write(headers.indices.joinToString(",") { cell(values.getOrNull(it).orEmpty()) })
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
