import UIKit
import Capacitor
import AVFoundation
import ActivityKit

// MARK: - LiveActivityPlugin
// Arranca/actualiza/cierra la Live Activity (lock screen + Dynamic Island)
// del timer. No guardamos una referencia a la Activity como property de la
// clase porque su tipo solo existe desde iOS 16.2+ y la app soporta iOS 15 —
// en cambio, cada llamada busca la activity activa en Activity<...>.activities.
@objc(LiveActivity)
public class LiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "LiveActivityPlugin"
    public let jsName = "LiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    @available(iOS 16.2, *)
    private func buildState(_ call: CAPPluginCall) -> SportTimeWidgetAttributes.ContentState {
        let phaseEndsAtMs = call.getDouble("phaseEndsAt") ?? Date().timeIntervalSince1970 * 1000
        return SportTimeWidgetAttributes.ContentState(
            phase: call.getString("phase") ?? "work",
            phaseLabel: call.getString("phaseLabel") ?? "",
            round: call.getInt("round") ?? 0,
            totalRounds: call.getInt("totalRounds") ?? 0,
            phaseEndsAt: Date(timeIntervalSince1970: phaseEndsAtMs / 1000),
            progress: call.getDouble("progress") ?? 0
        )
    }

    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else {
            print("[LiveActivity] iOS < 16.2, no se intenta iniciar")
            call.resolve()
            return
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
            print("[LiveActivity] areActivitiesEnabled = false (revisar Ajustes > SportTime > Live Activities)")
            call.reject("Live Activities deshabilitadas (Ajustes del usuario)")
            return
        }
        // Si habia quedado una activity de una corrida anterior sin cerrar, la cerramos.
        for activity in Activity<SportTimeWidgetAttributes>.activities {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
        let attributes = SportTimeWidgetAttributes(startedAt: Date())
        let state = buildState(call)
        do {
            let activity = try Activity.request(attributes: attributes, content: .init(state: state, staleDate: nil))
            print("[LiveActivity] iniciada OK, id=\(activity.id)")
            call.resolve()
        } catch {
            print("[LiveActivity] ERROR al iniciar: \(error)")
            call.reject("No se pudo iniciar la Live Activity: \(error.localizedDescription)")
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        let state = buildState(call)
        Task {
            for activity in Activity<SportTimeWidgetAttributes>.activities {
                await activity.update(.init(state: state, staleDate: nil))
            }
            call.resolve()
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.2, *) else { call.resolve(); return }
        Task {
            for activity in Activity<SportTimeWidgetAttributes>.activities {
                await activity.end(nil, dismissalPolicy: .immediate)
            }
            call.resolve()
        }
    }
}

// MARK: - KeepAwakePlugin
// navigator.wakeLock (Screen Wake Lock API) no es confiable dentro del
// WKWebView de Capacitor en iOS, asi que controlamos el idle timer nativo
// directo para evitar que la pantalla se apague durante el timer.
@objc(KeepAwake)
public class KeepAwakePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KeepAwakePlugin"
    public let jsName = "KeepAwake"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "allowSleep", returnType: CAPPluginReturnPromise),
    ]

    @objc func keepAwake(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = true
            call.resolve()
        }
    }

    @objc func allowSleep(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = false
            call.resolve()
        }
    }
}

// MARK: - AppIconPlugin
// Capacitor plugin for switching the app icon between default (Gymmy) and gym-specific icons.
@objc(AppIcon)
public class AppIconPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppIconPlugin"
    public let jsName = "AppIcon"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setIcon", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getIcon", returnType: CAPPluginReturnPromise),
    ]

    // Logical name → iOS appiconset name in Assets.xcassets
    private func iosIconName(for logicalName: String?) -> String? {
        switch logicalName {
        case "Sporttime": return "AppIcon-Sporttime"
        default:          return nil  // nil resets to primary icon
        }
    }

    @objc func setIcon(_ call: CAPPluginCall) {
        let logicalName = call.getString("iconName")
        guard #available(iOS 10.3, *) else {
            call.reject("Alternate icons require iOS 10.3 or later")
            return
        }
        guard UIApplication.shared.supportsAlternateIcons else {
            call.reject("Alternate icons are not supported on this device")
            return
        }
        let target = iosIconName(for: logicalName)
        DispatchQueue.main.async {
            UIApplication.shared.setAlternateIconName(target) { error in
                if let error = error {
                    call.reject(error.localizedDescription)
                } else {
                    UserDefaults.standard.set(logicalName ?? "default", forKey: "currentAppIcon")
                    call.resolve()
                }
            }
        }
    }

    @objc func getIcon(_ call: CAPPluginCall) {
        let current = UserDefaults.standard.string(forKey: "currentAppIcon") ?? "default"
        call.resolve(["iconName": current])
    }
}

// MARK: - AppDelegate
@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    // Categoria "playback" + mixWithOthers: el audio de la webview (beeps del
    // timer, etc.) suena igual que la musica/videos aunque el celular este en
    // silencio (como YouTube o Instagram), y sin cortar musica de otra app
    // (Spotify, Musica) que ya este sonando. La reafirmamos no solo al
    // arrancar sino cada vez que la app vuelve a primer plano, porque
    // WKWebView puede reconfigurar la sesion de audio compartida mientras la
    // app estuvo en segundo plano (p.ej. si el usuario abrio Spotify en el
    // medio), y sin esto el beep siguiente puede pisar la musica en vez de
    // mezclarse con ella.
    private func configureAudioSession() {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try AVAudioSession.sharedInstance().setActive(true)
        } catch {
            print("No se pudo configurar la sesion de audio: \(error)")
        }
    }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        configureAudioSession()
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
        configureAudioSession()
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
