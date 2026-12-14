package expo.modules.upicapture

import java.time.Instant

fun main() {
  val received = Instant.parse("2026-12-04T13:12:59Z").toEpochMilli()
  val debit = requireNotNull(UpiParser.parse(
    "HDFC Bank A/c XX1234 debited by Rs. 1,250.75 on 04-Dec-26 6:30 PM to Cafe Corner UPI Ref No 123456789012. Avl Bal INR 5000",
    "VM-HDFCBK", received,
  ))
  check(debit.amountPaise == 125075L && debit.direction == "debit" && debit.status == "posted")
  check(debit.account == "1234" && debit.bank == "HDFC" && debit.merchant == "Cafe Corner")
  check(debit.reference == "123456789012")
  check(debit.time == Instant.parse("2026-12-04T13:00:00Z").toEpochMilli())

  val credit = requireNotNull(UpiParser.parse(
    "Axis Bank: INR 250 credited to A/c XX9876 from Amit on 04/12/2026 via UPI. RRN: 123456789013",
    "VM-AXISBK", received,
  ))
  check(credit.direction == "credit" && credit.amountPaise == 25000L && credit.merchant == "Amit")
  check(credit.timeBasis == "date")

  val failed = requireNotNull(UpiParser.parse(
    "ICICI UPI payment of Rs 300 to Ravi failed. Amount not debited. Available balance INR 5000.",
    "VM-ICICIB", received,
  ))
  check(failed.status == "failed" && failed.amountPaise == 30000L)

  val reversal = requireNotNull(UpiParser.parse(
    "UPI reversal: Rs 1,250.75 credited to A/c XX1234. RRN: 123456789012",
    "VM-HDFCBK", received,
  ))
  check(reversal.kind == "reversal" && reversal.direction == "credit")

  val alternate = requireNotNull(UpiParser.parse(
    "Dear UPI user A/C X1234 debited by 100.50 on 04-12-2026 to Meera Ref No 123456789014",
    "VM-SBIUPI", received,
  ))
  check(alternate.amountPaise == 10050L && alternate.bank == "SBI")

  val learned = "UPI transfer confirmed for INR 700"
  check(UpiParser.parse(learned, null, received) == null)
  check(UpiParser.parse(learned, null, received, "debit")?.amountPaise == 70000L)
  check(UpiParser.parse("UPI payment request for Rs. 320. Your OTP is 123456", null, received) == null)
  check(UpiParser.parse("UPI payment Rs 500 will be debited tomorrow", null, received) == null)
  check(UpiParser.parse("UPI amount of Rs. 50 or Rs. 60 debited", null, received) == null)
  println("Parser smoke checks passed")
}
