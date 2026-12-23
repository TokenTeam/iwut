package dev.tokenteam.iwut.locale

import android.app.LocaleManager
import android.content.res.Resources
import android.os.Build
import androidx.appcompat.app.AppCompatDelegate
import androidx.core.os.LocaleListCompat
import io.github.expo.modules.v2.ExpoModule
import io.github.expo.modules.v2.JS
import io.github.expo.modules.v2.Module
import io.github.expo.modules.v2.react.androidContextOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@ExpoModule("LocaleSwitcher")
class LocaleModule : Module() {
    @JS
    suspend fun setApplicationLocales(tag: String?): Unit = withContext(Dispatchers.Main.immediate) {
        val locales = if (tag.isNullOrEmpty()) {
            LocaleListCompat.getEmptyLocaleList()
        } else {
            LocaleListCompat.forLanguageTags(tag)
        }
        AppCompatDelegate.setApplicationLocales(locales)
    }

    // Android 13+ 的进程语言可能仍是应用上次设置的语言，优先读取系统语言
    @JS
    fun getSystemLanguageTag(): String? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val ctx = androidContextOrNull
            val lm = ctx?.getSystemService(LocaleManager::class.java)
            val systemLocales = lm?.systemLocales
            if (systemLocales != null && !systemLocales.isEmpty) {
                return systemLocales.get(0).toLanguageTag()
            }
        }
        val locales = Resources.getSystem().configuration.locales
        return if (locales.isEmpty) null else locales.get(0).toLanguageTag()
    }
}
