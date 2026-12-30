@file:Suppress("DEPRECATION")
package `in`.medsociete.companion

import android.app.Activity
import android.content.Intent
import android.util.Base64
import com.facebook.react.bridge.*

/** Only the document selected by Android's system picker is writable. */
class ReportExport(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val request = 57219
    private var pending: Pair<String, Promise>? = null

    private val listener = object : BaseActivityEventListener() {
        override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
            if (requestCode != request) return
            val (encoded, promise) = pending ?: return
            pending = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                promise.resolve(false)
                return
            }
            Thread {
                try {
                    require(uri.scheme == "content")
                    val bytes = Base64.decode(encoded, Base64.DEFAULT)
                    requireNotNull(context.contentResolver.openOutputStream(uri, "w")).use { it.write(bytes) }
                    promise.resolve(true)
                } catch (_: Exception) {
                    promise.reject("REPORT", "Could not save report")
                }
            }.start()
        }
    }

    init { context.addActivityEventListener(listener) }
    override fun getName() = "ReportExport"

    @ReactMethod fun save(filename: String, encoded: String, promise: Promise) {
        context.runOnUiQueueThread {
            val activity = context.currentActivity
            if (activity == null || pending != null) {
                promise.reject("REPORT", "Document picker unavailable")
                return@runOnUiQueueThread
            }
            pending = encoded to promise
            try {
                val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "application/pdf"
                    putExtra(Intent.EXTRA_TITLE, filename)
                }
                activity.startActivityForResult(intent, request)
            } catch (_: Exception) {
                pending = null
                promise.reject("REPORT", "Document picker unavailable")
            }
        }
    }

    override fun invalidate() {
        context.removeActivityEventListener(listener)
        pending = null
        super.invalidate()
    }
}
