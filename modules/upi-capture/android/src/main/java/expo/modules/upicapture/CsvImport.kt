package expo.modules.upicapture

import java.io.Reader
import java.time.DateTimeException
import java.time.LocalDate
import java.time.LocalTime
import java.util.Locale
import java.util.UUID

internal data class CsvRow(
  val entry: Entry,
  val hasPortableId: Boolean,
  val category: Category?,
  val typeName: String?,
  val inferredType: Boolean,
  val upi: Boolean = false,
)

internal data class CsvInput(val rows: List<CsvRow>, val invalid: Int,
  val friends: List<Friend> = emptyList(), val matches: List<PaymentMatch> = emptyList(),
  val groups: List<ExpenseGroup> = emptyList(), val events: List<GroupEvent> = emptyList()) {
  val inferred: Int get() = rows.count { it.inferredType }
}

internal object CsvImport {
  private const val maxCharacters = 8_000_000
  private const val maxRows = 25_000
  private val amountPattern = Regex("""\d{1,12}(?:\.\d{1,2})?""")
  private val idPattern = Regex("""[a-z0-9-]{16,96}""")
  private val kinds = setOf("payment", "obligation", "repayment", "refund", "reversal")
  private val statuses = setOf("posted", "pending", "failed", "reversed", "needs review")
  private val classifications = setOf("expense", "income", "lent", "owed", "transfer")
  private val labelTypes = mapOf("money i lent" to "lent", "money i owe" to "owed")

  fun read(reader: Reader): CsvInput {
    val records = records(reader)
    val columns = requireNotNull(records.firstOrNull()) { "The CSV file is empty." }
      .map { it.trim().lowercase(Locale.ROOT) }
    require(columns.size == columns.distinct().size && columns.containsAll(listOf("date", "amount inr", "direction"))) {
      "Choose a Cosmos CSV with Date, Amount INR, and Direction columns."
    }
    val accepted = mutableListOf<CsvRow>()
    val friends = mutableMapOf<String, Friend>()
    val matches = mutableMapOf<String, PaymentMatch>()
    val groups = mutableMapOf<String, ExpenseGroup>()
    val events = mutableMapOf<String, GroupEvent>()
    var invalid = 0
    records.drop(1).forEach { cells ->
      val fields = columns.zip(cells).toMap()
      fun field(key: String) = CsvLedger.decode(fields[key].orEmpty(), true).trim()
      val kind = field("kind")
      if (kind in setOf("group", "group expense", "group settlement")) {
        val id = field("group id")
        require(cells.size == columns.size && idPattern.matches(id)) { "Invalid group row in CSV." }
        if (kind == "group") {
          val group = ExpenseGroup(id, field("name"), field("member ids"))
          require(groups.getOrPut(id) { group } == group) { "Conflicting group records." }
        } else {
          val date = LocalDate.parse(field("date")).atTime(12, 0).atZone(reportZone).toInstant().toEpochMilli()
          val amount = field("group amount inr")
          require(amountPattern.matches(amount))
          val event = GroupEvent(eventId = field("entry id"), groupId = id, title = field("name"),
            time = date, paise = requireNotNull(UpiParser.parsePaise(amount)), payer = field("payer id"),
            recipient = field("recipient id").ifBlank { null }, portions = field("portions paise"),
            paymentId = field("linked payment id").ifBlank { null })
          require((event.recipient != null) == (kind == "group settlement"))
          require(events.getOrPut(event.eventId) { event } == event) { "Conflicting group activity." }
        }
        return@forEach
      }
      if (kind == "friend" || kind == "match") {
        val id = field("friend id")
        require(cells.size == columns.size && idPattern.matches(id)) { "Invalid friend record in CSV." }
        if (kind == "friend") {
          val name = UpiParser.normalize(field("name"))
          val parent = field("parent id").ifBlank { null }
          val nickname = UpiParser.normalize(field("nickname")).ifBlank { null }
          val reminder = field("reminder").ifBlank { null }
          require(name.length in 1..100 && nickname.orEmpty().length <= 50 && (parent == null || idPattern.matches(parent)))
          require(reminder == null || runCatching { LocalDate.parse(reminder) }.isSuccess)
          val friend = Friend("csv:$id", name, id, parent, nickname, field("archived").toBoolean(), reminder)
          require(friends.getOrPut(id) { friend } == friend) { "Conflicting friend records in CSV." }
        } else {
          val key = field("payment key")
          require(key.length in 1..512)
          require(matches.getOrPut(key) { PaymentMatch(key, id) }.friendId == id) { "Conflicting UPI matches in CSV." }
        }
        return@forEach
      }
      val parsed = if (cells.size == columns.size) parse(fields) else null
      if (parsed == null) invalid++ else accepted += parsed
    }
    return CsvInput(accepted, invalid, friends.values.toList(), matches.values.toList(), groups.values.toList(), events.values.toList())
  }

  private fun parse(columns: Map<String, String>): CsvRow? {
    val modern = columns.containsKey("entry id")
    fun get(key: String) = CsvLedger.decode(columns[key].orEmpty(), modern)
    fun text(key: String, length: Int) = get(key).trim().take(length).ifBlank { null }
    fun label(key: String) = get(key).trim().lowercase(Locale.ROOT)

    val amount = label("amount inr").takeIf(amountPattern::matches)?.let(UpiParser::parsePaise) ?: return null
    val kind = label("kind").ifBlank { "payment" }
    if (kind !in kinds) return null
    val direction = label("direction").ifBlank { if (kind == "obligation") "debit" else "" }
    if (direction !in setOf("debit", "credit")) return null
    val status = label("status").ifBlank { "posted" }
    if (status !in statuses) return null
    val timeText = label("time")
    val time = try {
      val date = LocalDate.parse(label("date"))
      date.atTime(if (timeText.isEmpty()) LocalTime.NOON else LocalTime.parse(timeText))
        .atZone(reportZone).toInstant().toEpochMilli()
    } catch (_: DateTimeException) {
      return null
    }
    val id = label("entry id")
    if (id.isNotEmpty() && !idPattern.matches(id)) return null

    val typeName = text("type", 36)
    val typeLabel = typeName.orEmpty().lowercase(Locale.ROOT)
    val explicit = label("classification")
    if (explicit.isNotEmpty() && explicit !in classifications) return null
    val recognizedType = typeLabel.takeIf { it in classifications } ?: labelTypes[typeLabel]
    val base = when (kind) {
      "obligation" -> "owed"
      "repayment" -> if (direction == "credit") "lent" else "owed"
      else -> explicit.ifEmpty { recognizedType ?: if (direction == "credit") "income" else "expense" }
    }

    val personId = label("friend id").ifBlank { null }
    val shareIds = label("share ids").ifBlank { null }
    if (personId != null && (!idPattern.matches(personId) || base !in setOf("lent", "owed"))) return null
    if (shareIds != null && !shareIds.split(',').all(idPattern::matches)) return null
    val friend = text("split friend", 100)
    val shareText = label("friend share inr")
    val share = if (shareText.isEmpty()) 0L else shareText.takeIf(amountPattern::matches)?.let(UpiParser::parsePaise) ?: return null
    if ((friend != null) != (share > 0) || share >= amount) return null
    val group = try {
      decodeShares(get("group shares inr"), amount, shareIds)
    } catch (_: IllegalArgumentException) { return null }
    if (shareIds != null && shareIds.split(',').size != (if (friend != null) 1 else group.size)) return null
    if (group.isNotEmpty() && friend != null) return null
    if ((friend != null || group.isNotEmpty()) && (base != "expense" || kind != "payment" || direction != "debit")) return null
    val merchant = text("name", 100)
    val person = text("person", 100)
    if (kind == "repayment" && person == null && merchant == null) return null
    val category = text("category", 35)?.let {
      Category(
        name = it,
        color = label("category color").takeIf { color -> Regex("#[0-9a-f]{6}").matches(color) } ?: "#74847B",
        icon = label("category icon").takeIf { icon -> Regex("[a-z0-9-]{2,48}").matches(icon) } ?: "shape-outline",
      )
    }
    return CsvRow(
      Entry(
        amountPaise = amount, direction = direction,
        status = if (status == "reversed" || status == "needs review") "posted" else status,
        kind = if (kind == "repayment") "payment" else kind, time = time,
        timeBasis = if (timeText.isEmpty()) "date" else if (label("time basis") == "received") "received" else "payment",
        personId = personId, shareIds = shareIds,
        merchant = merchant, merchantKey = text("payment key", 512), bank = text("bank", 60), account = text("account suffix", 12),
        reference = text("reference", 64), classification = base, personName = person ?: merchant.takeIf { kind == "repayment" },
        purpose = get("purpose").take(120), tags = get("tags").take(400), notes = get("notes").take(2000),
        review = status == "needs review", reversed = status == "reversed", repayment = kind == "repayment",
        splitFriend = friend ?: group.singleOrNull()?.name, splitPaise = share + group.sumOf { it.paise },
        groupShares = encodeShares(group).takeIf { group.size > 1 },
        portableId = id.ifEmpty { UUID.randomUUID().toString() },
      ),
      hasPortableId = id.isNotEmpty(), upi = label("upi") == "true",
      category = category,
      typeName = typeName.takeUnless { recognizedType != null },
      inferredType = explicit.isEmpty() && recognizedType == null && typeName != null && kind == "payment",
    )
  }

  private fun records(reader: Reader): List<List<String>> {
    val result = mutableListOf<List<String>>()
    val fields = mutableListOf<String>()
    val field = StringBuilder()
    var quoted = false
    var closedQuote = false
    var afterCr = false
    var count = 0
    fun finishField() {
      fields.add(field.toString())
      field.setLength(0)
      closedQuote = false
    }
    fun finishRow() {
      finishField()
      if (fields.any(String::isNotBlank)) result.add(fields.toList())
      fields.clear()
      require(result.size <= maxRows + 1) { "The file exceeds 25,000 rows. Split it into smaller files." }
    }

    while (true) {
      val next = reader.read()
      if (next == -1) break
      require(++count <= maxCharacters) { "The CSV file is too large. Split it into smaller files." }
      val character = next.toChar()
      if (count == 1 && character == '\uFEFF') continue
      if (afterCr) {
        afterCr = false
        if (character == '\n') continue
      }
      if (quoted) {
        if (character == '"') {
          quoted = false
          closedQuote = true
        } else {
          field.append(character)
        }
        continue
      }
      if (closedQuote && character == '"') {
        field.append('"')
        quoted = true
        closedQuote = false
        continue
      }
      require(!closedQuote || character == ',' || character == '\n' || character == '\r') {
        "The CSV contains an invalid quoted field."
      }
      when (character) {
        '"' -> {
          require(field.isEmpty()) { "The CSV contains an invalid quoted field." }
          quoted = true
        }
        ',' -> finishField()
        '\n', '\r' -> {
          finishRow()
          afterCr = character == '\r'
        }
        else -> field.append(character)
      }
    }
    require(!quoted) { "The CSV has an unclosed quoted field." }
    if (field.isNotEmpty() || fields.isNotEmpty() || closedQuote) finishRow()
    return result
  }
}
