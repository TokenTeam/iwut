import ExpoModulesCore
import SDWebImage
import UIKit
import WebKit
import WidgetKit

public class DiagnosticsModule: Module {
    public func definition() -> ModuleDefinition {
        Name("Diagnostics")

        AsyncFunction("clearWebViewCache") { (promise: Promise) in
            let types: Set<String> = [
                WKWebsiteDataTypeDiskCache,
                WKWebsiteDataTypeMemoryCache,
                WKWebsiteDataTypeFetchCache
            ]
            WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast) {
                promise.resolve(nil)
            }
        }.runOnQueue(.main)

        AsyncFunction("getResourceCacheBytes") { () -> Double in
            let images = Double(SDImageCache.shared.totalDiskSize())
            guard let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first
            else { return images }

            let webKit = caches.appendingPathComponent("WebKit")
            return images
                + Self.cacheBytes(in: webKit.appendingPathComponent("NetworkCache"))
                + Self.cacheBytes(in: webKit.appendingPathComponent("CacheStorage"))
        }

        AsyncFunction("getNativeDiagnostics") { (promise: Promise) in
            let display = self.collectDisplayDiagnostics()

            WidgetCenter.shared.getCurrentConfigurations { result in
                switch result {
                case .success(let widgets):
                    let instances: [[String: Any]] = widgets.map { widget in
                        [
                            "kind": widget.kind,
                            "family": self.widgetFamilyName(widget.family),
                            "familyRawValue": widget.family.rawValue
                        ]
                    }
                    promise.resolve([
                        "platform": "ios",
                        "display": display as Any? ?? NSNull(),
                        "widgets": ["instances": instances]
                    ])
                case .failure(let error):
                    promise.reject(error)
                }
            }
        }.runOnQueue(.main)
    }

    private static func cacheBytes(in directory: URL) -> Double {
        let keys: Set<URLResourceKey> = [.fileSizeKey, .isRegularFileKey]
        guard let files = FileManager.default.enumerator(
            at: directory,
            includingPropertiesForKeys: Array(keys),
            errorHandler: { _, _ in true }
        ) else { return 0 }

        var bytes = 0.0
        for case let url as URL in files {
            guard let values = try? url.resourceValues(forKeys: keys),
                  values.isRegularFile == true else { continue }
            bytes += Double(values.fileSize ?? 0)
        }
        return bytes
    }

    private func collectDisplayDiagnostics() -> [String: Any]? {
        guard let scene = SceneGeometry.windowScene() else {
            return nil
        }
        let screen = scene.screen
        return [
            "boundsPoints": serialize(rect: screen.bounds),
            "nativeBoundsPixels": serialize(rect: screen.nativeBounds),
            "scale": Double(screen.scale),
            "nativeScale": Double(screen.nativeScale)
        ]
    }

    private func serialize(rect: CGRect) -> [String: Double] {
        [
            "x": Double(rect.origin.x),
            "y": Double(rect.origin.y),
            "width": Double(rect.size.width),
            "height": Double(rect.size.height)
        ]
    }

    private func widgetFamilyName(_ family: WidgetFamily) -> String {
        if family == .systemSmall { return "systemSmall" }
        if family == .systemMedium { return "systemMedium" }
        if family == .systemLarge { return "systemLarge" }
        if family == .systemExtraLarge { return "systemExtraLarge" }
        if family == .accessoryCircular { return "accessoryCircular" }
        if family == .accessoryRectangular { return "accessoryRectangular" }
        if family == .accessoryInline { return "accessoryInline" }
        return "unknown"
    }
}
