package expo.modules.upicapture

import java.math.BigDecimal
import java.security.MessageDigest
import java.text.Normalizer
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle
import java.util.Locale

internal val reportZone: ZoneId = ZoneId.of("Asia/Kolkata")

internal data class Payment(
  val amountPaise: Long,
  val direction: String,
  val status: String,
  val kind: String,
  val time: Long,
  val timeBasis: String,
  val merchant: String?,
  val bank: String?,
  val account: String?,
  val reference: String?,
  val merchantKey: String?,
) {
  fun asMap() = mapOf(
    "amountPaise" to amountPaise, "direction" to direction, "status" to status,
    "kind" to kind, "time" to time, "timeBasis" to timeBasis, "merchant" to merchant,
    "bank" to bank, "account" to account, "reference" to reference
  )
}

internal object UpiParser {
  private const val number = """(?:[0-9]{1,3}(?:,[0-9]{2,3})+|[0-9]+)(?:\.[0-9]{1,2})?"""
  private const val currency = """(?:INR\b|Rs\.?|₹)"""
  private val money = Regex("""$currency\s*($number)(?![\d.,])""", RegexOption.IGNORE_CASE)
  private val amountAfterDirection = Regex(
    """\b(?:debited|credited)\s+(?:by|with)\s+($number)(?![\d.,])(?=\s|[;)]|$)""",
    RegexOption.IGNORE_CASE,
  )
  private val upi = Regex("""\bUPI\b""", RegexOption.IGNORE_CASE)
  private val debit = Regex("""\b(?:debited|debit|sent|paid|spent)\b""", RegexOption.IGNORE_CASE)
  private val credit = Regex("""\b(?:credited|credit|received|deposited)\b""", RegexOption.IGNORE_CASE)
  private val failure = Regex("""\b(?:failed|declined|unsuccessful|could not be processed|not debited)\b""", RegexOption.IGNORE_CASE)
  private val pending = Regex("""\b(?:pending|processing)\b""", RegexOption.IGNORE_CASE)
  private val reversal = Regex("""\b(?:reversed|reversal)\b""", RegexOption.IGNORE_CASE)
  private val refund = Regex("""\b(?:refunded|refund)\b""", RegexOption.IGNORE_CASE)
  private val refundComplete = Regex("""\b(?:refunded|credited|received|reversed|successful)\b""", RegexOption.IGNORE_CASE)
  private val unrelated = Regex("""\b(?:OTP|one.time password|collect request|payment request|mandate|approval request|will be debited|will be credited|scheduled payment)\b""", RegexOption.IGNORE_CASE)
  private val balance = Regex("""\b(?:avl\.?\s*bal|available\s+bal(?:ance)?|balance|bal\.)\b""", RegexOption.IGNORE_CASE)
  private val reference = Regex("""\b(?:UPI\s+(?:Ref(?:erence)?(?:\s*(?:No|ID))?|Txn\s+ID)|Ref(?:erence)?(?:\s*(?:No|ID))?|RRN|UTR)\s*[:#.\-]*\s*([0-9]{12})\b""", RegexOption.IGNORE_CASE)
  private val account = Regex("""\b(?:A/C|A/c|acct\.?|account|a/c\s+no\.?)\s*[:.]?\s*[Xx*•-]*\s*([0-9]{3,6})\b""", RegexOption.IGNORE_CASE)
  private val vpa = Regex("""\b[\w.\-]{2,}@[a-z][\w.\-]+\b""", RegexOption.IGNORE_CASE)
  private val date = Regex("""\b(\d{4}-\d{2}-\d{2}|\d{1,2}[-/.](?:\d{1,2}|[A-Za-z]{3})[-/.]\d{2,4})(?:[ T]+(\d{1,2}:\d{2}(?::\d{2})?)(?:\s*(AM|PM)\b)?)?""", RegexOption.IGNORE_CASE)
  private val banks = mapOf(
    "HDFC" to Regex("""HDFC(?:BK| BANK)?""", RegexOption.IGNORE_CASE),
    "SBI" to Regex("""\bSBI\b|SBIUPI|SBIPSG|State Bank of India""", RegexOption.IGNORE_CASE),
    "ICICI" to Regex("""ICICI(?:B| BANK)?""", RegexOption.IGNORE_CASE),
    "Axis" to Regex("""AXIS(?:BK| BANK)?""", RegexOption.IGNORE_CASE),
  )

  fun normalize(text: String): String =
    Normalizer.normalize(text, Normalizer.Form.NFKC).replace(Regex("[\\s\\p{Z}]+"), " ").trim()

  fun looksLikePayment(input: String): Boolean {
    val text = normalize(input.take(4096))
    return upi.containsMatchIn(text) && (money.containsMatchIn(text) || amountAfterDirection.containsMatchIn(text)) && !unrelated.containsMatchIn(text)
  }

  fun parse(input: String, sender: String?, receivedAt: Long, learnedDirection: String? = null): Payment? {
    val text = normalize(input.take(4096))
    if (!upi.containsMatchIn(text) || unrelated.containsMatchIn(text)) return null

    val ledgerText = balance.find(text)?.let { text.substring(0, it.range.first) } ?: text
    val amounts = money.findAll(ledgerText).toList()
    if (amounts.size > 1) return null
    val amount = amounts.singleOrNull() ?: amountAfterDirection.find(ledgerText) ?: return null
    val paise = parsePaise(amount.groupValues[1]) ?: return null

    val isReversal = reversal.containsMatchIn(ledgerText)
    val isRefund = refund.containsMatchIn(ledgerText) && !isReversal
    val hasDebit = debit.containsMatchIn(ledgerText)
    val hasCredit = credit.containsMatchIn(ledgerText)
    val direction = when {
      isRefund || isReversal -> "credit"
      hasDebit && !hasCredit -> "debit"
      hasCredit && !hasDebit -> "credit"
      !hasDebit && !hasCredit && learnedDirection != null -> learnedDirection
      else -> return null
    }
    val status = when {
      failure.containsMatchIn(ledgerText) && !isReversal -> "failed"
      pending.containsMatchIn(ledgerText) || (isRefund && !refundComplete.containsMatchIn(ledgerText)) -> "pending"
      else -> "posted"
    }
    val kind = when {
      isReversal -> "reversal"
      isRefund -> "refund"
      else -> "payment"
    }

    val merchant = payee(ledgerText, direction)
    val bank = banks.entries.firstOrNull { it.value.containsMatchIn(sender.orEmpty()) }?.key
      ?: banks.entries.firstOrNull { it.value.containsMatchIn(ledgerText) }?.key
    val merchantKey = merchant?.let {
      val normalized = normalize(it).lowercase(Locale.ROOT)
      vpa.find(normalized)?.value ?: "${bank ?: sender.orEmpty().uppercase(Locale.ROOT)}:$normalized"
    }
    val parsedTime = paymentTime(ledgerText, receivedAt)
    return Payment(
      paise, direction, status, kind, parsedTime?.first ?: receivedAt,
      parsedTime?.second ?: "received", merchant, bank,
      account.find(ledgerText)?.groupValues?.get(1),
      reference.find(text)?.groupValues?.get(1), merchantKey,
    )
  }

  private fun payee(text: String, direction: String): String? {
    val marker = if (direction == "debit") "to|towards|VPA" else "from|by|VPA"
    val capture = Regex(
      """\b(?:$marker)\s*[:\-]?\s+(.+?)(?=\s+(?:on\b|at\s+\d|UPI\s*(?:Ref|Txn)|Ref(?:erence)?\b|RRN\b|UTR\b|via\s+UPI|Avl\b)|[;,]|$)""",
      RegexOption.IGNORE_CASE,
    )
    return capture.findAll(text).map { it.groupValues[1].trim().trimEnd('.') }
      .firstOrNull {
        it.length in 2..100 && !it.startsWith("A/c", true) &&
          !it.startsWith("account", true) && !it.matches(Regex("""[xX*\d\s]+""")) &&
          !debit.containsMatchIn(it) && !credit.containsMatchIn(it)
      }
  }

  fun parsePaise(value: String): Long? = runCatching {
    BigDecimal(value.replace(",", "")).movePointRight(2).longValueExact().takeIf { it in 1..9_000_000_000_000L }
  }.getOrNull()

  private fun paymentTime(text: String, receivedAt: Long): Pair<Long, String>? {
    val match = date.find(text) ?: return null
    val raw = match.groupValues[1].replace('.', '-').replace('/', '-')
    val fields = raw.split('-')
    val day = if (fields[0].length == 4) {
      runCatching { LocalDate.parse(raw) }.getOrNull()
    } else {
      val year = fields[2].let { if (it.length == 2) "20$it" else it }
      val month = fields[1]
      val format = if (month.all(Char::isDigit)) "d-M-uuuu" else "d-MMM-uuuu"
      val parser = java.time.format.DateTimeFormatterBuilder().parseCaseInsensitive()
        .appendPattern(format).toFormatter(Locale.ENGLISH).withResolverStyle(ResolverStyle.STRICT)
      runCatching { LocalDate.parse("${fields[0]}-$month-$year", parser) }.getOrNull()
    } ?: return null
    val time = match.groupValues[2]
    val meridiem = match.groupValues[3]
    if (time.isNotBlank()) {
      val format = when {
        meridiem.isNotEmpty() && time.count { it == ':' } == 2 -> "h:mm:ss a"
        meridiem.isNotEmpty() -> "h:mm a"
        time.count { it == ':' } == 2 -> "H:mm:ss"
        else -> "H:mm"
      }
      val value = if (meridiem.isEmpty()) time else "$time ${meridiem.uppercase(Locale.ROOT)}"
      val parsed = runCatching { LocalTime.parse(value, DateTimeFormatter.ofPattern(format, Locale.ENGLISH)) }.getOrNull()
      if (parsed != null) return LocalDateTime.of(day, parsed).atZone(reportZone).toInstant().toEpochMilli() to "payment"
    }
    val receipt = java.time.Instant.ofEpochMilli(receivedAt).atZone(reportZone)
    val safeTime = if (receipt.toLocalDate() == day) receipt.toLocalTime() else LocalTime.NOON
    return LocalDateTime.of(day, safeTime).atZone(reportZone).toInstant().toEpochMilli() to "date"
  }

  fun digest(value: String): String = MessageDigest.getInstance("SHA-256")
    .digest(value.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
}
