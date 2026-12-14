package expo.modules.upicapture

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.activityresult.AppContextActivityResultContract

internal class CsvDocument(private val create: Boolean) : AppContextActivityResultContract<String, Uri?> {
  override fun createIntent(context: Context, input: String): Intent =
    Intent(if (create) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT).apply {
      type = if (create) "text/csv" else "*/*"
      if (!create) putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("text/*", "application/csv", "application/vnd.ms-excel"))
      addCategory(Intent.CATEGORY_OPENABLE)
      if (create) putExtra(Intent.EXTRA_TITLE, input)
      putExtra(Intent.EXTRA_LOCAL_ONLY, true)
    }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?): Uri? =
    if (resultCode == Activity.RESULT_OK) intent?.data else null
}
