import ExpoModulesCore
import Foundation

@ExpoModule("LocaleSwitcher")
public final class LocaleModule: Module {
    @JS(.concurrent)
    func setApplicationLocales(tag: String?) async {
        let defaults = UserDefaults.standard
        if let tag = tag, !tag.isEmpty {
            defaults.set([tag], forKey: "AppleLanguages")
        } else {
            defaults.removeObject(forKey: "AppleLanguages")
        }
        defaults.synchronize()
    }

    // 读取全局偏好，绕过应用内 AppleLanguages 设置
    @JS
    func getSystemLanguageTag() -> String? {
        let langs = CFPreferencesCopyValue(
            "AppleLanguages" as CFString,
            kCFPreferencesAnyApplication,
            kCFPreferencesCurrentUser,
            kCFPreferencesAnyHost
        ) as? [String]
        if let first = langs?.first, !first.isEmpty {
            return first
        }
        // 回退值可能受应用语言设置影响
        return Locale.preferredLanguages.first
    }
}
