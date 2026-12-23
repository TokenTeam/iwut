import ExpoModulesCore
import WidgetKit

@ExpoModule("Widget")
public final class WidgetModule: Module {
    @JS(.concurrent)
    func setWidgetData(key: String, json: String) async {
        let defaults = UserDefaults(suiteName: "group.dev.tokenteam.iwut")
        defaults?.set(json, forKey: key)
    }

    @JS(.concurrent)
    func reloadWidgets() async {
        WidgetCenter.shared.reloadAllTimelines()
    }
}
