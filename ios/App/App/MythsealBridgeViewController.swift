import UIKit
import Capacitor

/// Custom bridge controller registering in-target Swift plugins before the WKWebView loads.
/// Required because `cap sync` does not register plugins compiled directly inside the App target
/// and SceneDelegate builds its root view controller in code (PLATFORM-AUTH-DESIGN §4.3).
class MythsealBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(MythsealSessionPlugin())
    }
}
