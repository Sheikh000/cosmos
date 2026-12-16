package expo.modules.upicapture

import android.Manifest
import android.content.Context
import android.content.Intent
import android.provider.CalendarContract
import android.content.pm.PackageManager
import android.provider.Telephony
import android.net.Uri
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class UpiCaptureModule : Module() {
  private val contacts by lazy { ContactLinks(context().applicationContext) }
  private lateinit var phonePicker: AppContextActivityResultLauncher<String, Uri?>
  private val backup by lazy { LedgerBackup(context().applicationContext) }
  private lateinit var backupWriter: AppContextActivityResultLauncher<String, Uri?>
  private lateinit var backupReader: AppContextActivityResultLauncher<String, Uri?>
  private var observerJob: Job? = null
  private lateinit var csvReader: AppContextActivityResultLauncher<String, Uri?>
  private var csvPreview: Pair<String, CsvInput>? = null
  private lateinit var csvLauncher: AppContextActivityResultLauncher<String, Uri?>
  private var pendingUndo: Pair<String, LedgerUndo>? = null
  private var preview: Pair<String, List<ScanCandidate>>? = null

  private fun context() = checkNotNull(appContext.reactContext)
  private fun ledger() = Ledger(context())

  private fun offerUndo(change: LedgerUndo): String =
    UUID.randomUUID().toString().also { pendingUndo = it to change }

  override fun definition() = ModuleDefinition {
    Name("UpiCapture")
    Events("onLedgerChange")

    RegisterActivityContracts {
      csvLauncher = registerForActivityResult(LocalDocument(create = true))
      csvReader = registerForActivityResult(LocalDocument(create = false))
      backupWriter = registerForActivityResult(LocalDocument(create = true, backup = true))
      backupReader = registerForActivityResult(LocalDocument(create = false, backup = true))
      phonePicker = registerForActivityResult(PickPhone())
    }

    AsyncFunction("pickContact").Coroutine<Map<String, String>?> {
      contacts.discard()
      val uri = phonePicker.launch("") ?: return@Coroutine null
      withContext(Dispatchers.IO) { contacts.preview(uri) }
    }
    AsyncFunction("discardContact") { contacts.discard() }
    AsyncFunction("linkContact") { token: String, owner: String -> contacts.link(token, owner) }
    AsyncFunction("unlinkContact") { owner: String -> LedgerDatabase.get(context()).ledger().unlinkContact(owner) }
    AsyncFunction("refreshContacts").Coroutine<Boolean> {
      withContext(Dispatchers.IO) { contacts.refresh() }
    }

    AsyncFunction("exportBackup").Coroutine<Boolean, String> { password ->
      val name = "Cosmos-${LocalDate.now(reportZone)}.cosmos"
      val uri = backupWriter.launch(name) ?: return@Coroutine false
      withContext(Dispatchers.IO) { backup.export(uri, password) }
      true
    }
    AsyncFunction("previewBackup").Coroutine<Map<String, Any>?, String> { password ->
      val uri = backupReader.launch("") ?: return@Coroutine null
      withContext(Dispatchers.IO) { backup.preview(uri, password) }
    }
    AsyncFunction("discardBackup") { backup.discard() }
    AsyncFunction("restoreBackup").Coroutine<Unit, String> { token ->
      withContext(Dispatchers.IO) {
        backup.restore(token) {
          contacts.discard()
          pendingUndo = null
          csvPreview = null
          preview = null
        }
      }
    }

    AsyncFunction("exportCsv").Coroutine<Int?> {
      val date = LocalDate.now(reportZone)
      val uri = csvLauncher.launch("Cosmos-$date.csv") ?: return@Coroutine null
      withContext(Dispatchers.IO) {
        val output = requireNotNull(context().contentResolver.openOutputStream(uri, "wt")) {
          "Could not open the selected CSV file."
        }
        output.bufferedWriter(Charsets.UTF_8).use { ledger().writeCsv(it) }
      }
    }
    AsyncFunction("previewCsv").Coroutine<Map<String, Any>?> {
      csvPreview = null
      val uri = csvReader.launch("") ?: return@Coroutine null
      withContext(Dispatchers.IO) {
        val input = requireNotNull(context().contentResolver.openInputStream(uri)) {
          "Could not read the selected CSV file."
        }.bufferedReader(Charsets.UTF_8).use(CsvImport::read)
        val summary = ledger().mergeCsv(input, apply = false)
        val token = UUID.randomUUID().toString()
        csvPreview = token to input
        mapOf(
          "token" to token, "added" to summary.added, "duplicates" to summary.duplicates,
          "groups" to summary.groups, "events" to summary.events, "profiles" to summary.profiles, "matches" to summary.matches, "ambiguous" to summary.ambiguous,
          "invalid" to input.invalid, "inferred" to input.inferred,
        )
      }
    }

    AsyncFunction("importCsv") { token: String ->
      val input = requireNotNull(csvPreview?.takeIf { it.first == token }) { "Choose the CSV again to refresh the preview." }
      val summary = ledger().mergeCsv(input.second, apply = true)
      csvPreview = null
      mapOf("added" to summary.added, "duplicates" to summary.duplicates, "groups" to summary.groups, "events" to summary.events, "profiles" to summary.profiles, "matches" to summary.matches)
    }

    OnStartObserving {
      val database = LedgerDatabase.get(context())
      observerJob = CoroutineScope(Dispatchers.IO).launch {
        database.invalidationTracker.createFlow(
          "transactions", "categories", "parsing_patterns", "transaction_types", "rules", "expense_groups", "group_events", emitInitialState = false,
        ).collect { sendEvent("onLedgerChange", emptyMap<String, Any>()) }
      }
    }
    OnStopObserving {
      observerJob?.cancel()
      observerJob = null
    }

    AsyncFunction("monthEntries") { month: String ->
      val (start, end) = monthBounds(month)
      ledger().monthEntries(start, end)
    }

    AsyncFunction("allEntries") { ledger().allEntries() }

    AsyncFunction("snapshot") { month: String ->
      val (start, end) = monthBounds(month)
      ledger().snapshot(start, end)
    }

    Function("amountsHidden") {
      context().getSharedPreferences("appearance", Context.MODE_PRIVATE).getBoolean("hidden", false)
    }
    Function("hideAmounts") { hidden: Boolean ->
      context().getSharedPreferences("appearance", Context.MODE_PRIVATE).edit().putBoolean("hidden", hidden).apply()
    }
    Function("monthBudget") { month: String ->
      context().getSharedPreferences("budgets", Context.MODE_PRIVATE).getLong(YearMonth.parse(month).toString(), 0L)
    }
    Function("setMonthBudget") { month: String, paise: Long ->
      require(paise in 0L..9007199254740991L)
      val editor = context().getSharedPreferences("budgets", Context.MODE_PRIVATE).edit()
      val key = YearMonth.parse(month).toString()
      if (paise == 0L) editor.remove(key) else editor.putLong(key, paise)
      editor.apply()
    }

    Function("getTheme") {
      context().getSharedPreferences("appearance", Context.MODE_PRIVATE).getString("theme", "system") ?: "system"
    }

    Function("setTheme") { theme: String ->
      require(theme in setOf("system", "light", "dark"))
      context().getSharedPreferences("appearance", Context.MODE_PRIVATE).edit().putString("theme", theme).apply()
    }

    AsyncFunction("updateRule") { key: String, direction: String, categoryId: Long? ->
      ledger().updateRule(key, direction, categoryId)
    }

    AsyncFunction("coverage") {
      val context = context()
      val permissions = context.packageManager.getPackageInfo(
        context.packageName, PackageManager.GET_PERMISSIONS,
      ).requestedPermissions.orEmpty()
      mapOf(
        "smsBuild" to (Manifest.permission.READ_SMS in permissions),
        "contacts" to contacts.allowed(),
        "read" to granted(context, Manifest.permission.READ_SMS),
        "receive" to granted(context, Manifest.permission.RECEIVE_SMS),
      )
    }

    AsyncFunction("previewPaste") { text: String ->
      ledger().parse(text, null, System.currentTimeMillis())?.asMap()
    }

    AsyncFunction("canLearn") { text: String -> Ledger.formatAnchor(text) != null }

    AsyncFunction("savePaste") { text: String, amount: String, direction: String, merchant: String, date: String, status: String, learn: Boolean ->
      require(direction in setOf("debit", "credit"))
      require(status in setOf("posted", "pending", "failed"))
      val paise = requireNotNull(UpiParser.parsePaise(amount)) { "Enter a valid amount." }
      val day = LocalDate.parse(date)
      val time = day.atTime(12, 0).atZone(reportZone).toInstant().toEpochMilli()
      val repository = ledger()
      val current = repository.parse(text, null, System.currentTimeMillis())
      val sameDay = current != null && Instant.ofEpochMilli(current.time).atZone(reportZone).toLocalDate() == day
      val cleanMerchant = merchant.trim().take(100).ifBlank { null }
      val candidate = Payment(
        paise, direction, status, current?.kind ?: "payment",
        if (sameDay) requireNotNull(current).time else time, if (sameDay) requireNotNull(current).timeBasis else "date",
        cleanMerchant, current?.bank, current?.account, current?.reference,
        current?.merchantKey?.takeIf { cleanMerchant == current?.merchant },
      )
      require(candidate.kind == "payment" || direction == "credit") { "Refunds and reversals are credits." }
      repository.savePaste(text, candidate, learn)
    }

    AsyncFunction("addFriend") { name: String, nickname: String, separate: Boolean -> ledger().addFriend(name, nickname, separate) }
    AsyncFunction("calendarReminder") { date: String, title: String ->
      val start = LocalDate.parse(date).atTime(10, 0).atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli()
      val intent = Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
        .putExtra(CalendarContract.Events.TITLE, title)
        .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
        .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, start + 900_000L)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context().startActivity(intent)
    }
    AsyncFunction("saveGroup") { draft: GroupDraft -> ledger().saveGroup(draft) }
    AsyncFunction("manageFriend") { change: FriendChange -> ledger().manageFriend(change) }
    AsyncFunction("editEntry") { id: Long, draft: ManualEntry -> offerUndo(ledger().editEntry(id, draft)) }
    AsyncFunction("deleteEntry") { id: Long -> offerUndo(ledger().deleteEntry(id)) }
    AsyncFunction("saveRepayment") { draft: RepaymentDraft -> offerUndo(ledger().saveRepayment(draft)) }
    AsyncFunction("unmarkRepayment") { id: Long -> offerUndo(ledger().unmarkRepayment(id)) }
    AsyncFunction("undo") { token: String ->
      val change = requireNotNull(pendingUndo?.takeIf { it.first == token }) { "That action can no longer be undone." }
      ledger().undo(change.second)
      pendingUndo = null
    }

    AsyncFunction("saveManual") { draft: ManualEntry -> ledger().saveManual(draft) }

    AsyncFunction("saveType") { name: String, classification: String ->
      ledger().saveType(name, classification)
    }

    AsyncFunction("saveCategory") { id: Long, title: String, color: String, icon: String ->
      ledger().saveCategory(id, title, color, icon)
      Unit
    }

    AsyncFunction("deleteCategory") { id: Long -> ledger().deleteCategory(id) }

    AsyncFunction("setPattern") { anchor: String, enabled: Boolean -> ledger().setPattern(anchor, enabled) }

    AsyncFunction("previewMonth") { month: String ->
      preview = null
      val context = context()
      require(granted(context, Manifest.permission.READ_SMS)) { "Allow SMS history access to scan this month." }
      val (start, end) = monthBounds(month)
      val repository = Ledger(context)
      val patterns = repository.formats()
      val candidates = LinkedHashMap<String, ScanCandidate>()
      var checked = 0
      var unknown = 0
      // Query receipt dates around the month boundary, then filter by parsed payment date.
      val buffer = 3L * 24 * 60 * 60 * 1000
      val cursor = requireNotNull(context.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE, Telephony.Sms.DATE_SENT),
        "${Telephony.Sms.DATE} >= ? AND ${Telephony.Sms.DATE} < ?",
        arrayOf((start - buffer).toString(), (end + buffer).toString()),
        "${Telephony.Sms.DATE} ASC",
      ))
      cursor.use {
        while (it.moveToNext()) {
          val sender = it.getString(0).orEmpty()
          val body = it.getString(1).orEmpty()
          val received = it.getLong(2)
          val stableTime = it.getLong(3).takeIf { sent -> sent > 0 } ?: received
          if (received in start until end) checked++
          val parsed = repository.parse(body, sender, received, patterns)
          if (parsed == null) {
            if (received in start until end && UpiParser.looksLikePayment(body)) unknown++
            continue
          }
          if (parsed.time !in start until end) continue
          val key = Ledger.smsKey(body, sender, stableTime)
          candidates.putIfAbsent(key, ScanCandidate(parsed, key))
        }
      }
      val token = UUID.randomUUID().toString()
      val found = candidates.values.toList()
      val referenceKeys = mutableSetOf<List<Any?>>()
      val fresh = found.count { (payment, key) ->
        repository.match(payment, key) == null && (payment.reference == null ||
          referenceKeys.add(listOf(payment.reference, payment.amountPaise, payment.direction, payment.kind, payment.bank, payment.account)))
      }
      preview = token to found
      mapOf("token" to token, "checked" to checked, "newCount" to fresh, "unparsed" to unknown, "matched" to found.size)
    }

    AsyncFunction("importMonth") { token: String ->
      require(granted(context(), Manifest.permission.READ_SMS)) { "SMS history access was revoked." }
      val pending = requireNotNull(preview?.takeIf { it.first == token }) { "Scan this month again to refresh the preview." }
      val count = ledger().import(pending.second)
      preview = null
      count
    }
  }

  companion object {
    private fun granted(context: Context, permission: String) =
      context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun monthBounds(month: String): Pair<Long, Long> {
      val start = YearMonth.parse(month)
      return start.atDay(1).atStartOfDay(reportZone).toInstant().toEpochMilli() to
        start.plusMonths(1).atDay(1).atStartOfDay(reportZone).toInstant().toEpochMilli()
    }
  }
}
