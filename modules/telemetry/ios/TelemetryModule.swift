import ExpoModulesCore
import Foundation
import Sentry

@ExpoModule("Telemetry")
public final class TelemetryModule: Module {
    @JS
    func isEnabled() -> Bool {
        UserDefaults.standard.object(forKey: "telemetry_enabled") as? Bool ?? true
    }

    @JS
    @MainActor
    func setEnabled(enabled: Bool) async {
        let defaults = UserDefaults.standard
        defaults.set(enabled, forKey: "telemetry_enabled")
        defaults.synchronize()
        if enabled {
            TelemetrySentry.start()
        } else {
            SentrySDK.close()
        }
    }
}
