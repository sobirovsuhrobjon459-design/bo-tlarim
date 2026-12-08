package uz.chittak.app

import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// Android App Links: botdagi «🔓 Kirishni yakunlash» (https://www.chittak.uz/app-login?t=..&c=..)
// brauzerda emas, shu ilovada ochiladi. Havola Dart tomoniga "uz.chittak.app/links" kanali orqali beriladi:
//  - ilova havola bilan ochilsa — getInitialLink;
//  - ilova allaqachon ochiq bo'lsa (singleTop) — onNewIntent → "onLink".
class MainActivity : FlutterActivity() {
    private var channel: MethodChannel? = null
    private var initialLink: String? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        initialLink = intent?.data?.toString()
        channel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "uz.chittak.app/links").apply {
            setMethodCallHandler { call, result ->
                if (call.method == "getInitialLink") {
                    result.success(initialLink)
                    initialLink = null
                } else {
                    result.notImplemented()
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        intent.data?.toString()?.let { channel?.invokeMethod("onLink", it) }
    }
}
