import ExpoModulesCore
import Foundation
import WidgetKit

@ExpoModule("Widget")
public final class WidgetModule: Module {
    @JS(.concurrent)
    func setWidgetData(key: String, json: String) async throws {
        guard let defaults = UserDefaults(suiteName: "group.dev.tokenteam.iwut") else {
            throw NSError(domain: "Widget", code: 1, userInfo: [
                NSLocalizedDescriptionKey: "Widget shared storage unavailable"
            ])
        }
        defaults.set(json, forKey: key)
    }

    @JS(.concurrent)
    func reloadWidgets() async {
        WidgetCenter.shared.reloadAllTimelines()
    }
}
