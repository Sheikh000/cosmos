package expo.modules.upicapture

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import android.util.Log
import java.util.concurrent.Executors

internal fun Context.smsPreferences() = getSharedPreferences("sms", Context.MODE_PRIVATE)

class UpiSmsReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    // Older installs captured whenever Android granted RECEIVE_SMS.
    if (!context.smsPreferences().getBoolean("capture", true)) return
    val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
    val first = messages.firstOrNull() ?: return
    val text = messages.joinToString("") { it.messageBody.orEmpty() }
    if (!UpiParser.looksLikePayment(text)) return

    val pending = goAsync()
    executor.execute {
      try {
        Ledger(context.applicationContext).capture(text, first.originatingAddress.orEmpty(), first.timestampMillis)
      } catch (_: Exception) {
        Log.w("CosmosCapture", "An SMS could not be saved. It may be recovered with a month scan.")
      } finally {
        pending.finish()
      }
    }
  }

  companion object {
    private val executor = Executors.newSingleThreadExecutor()
  }
}
