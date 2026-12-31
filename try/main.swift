import UIKit
import WebKit
final class Page: UIViewController {
  let web = WKWebView()
  override func viewDidLoad() {
    super.viewDidLoad()
    let a = ProcessInfo.processInfo.environment
    let mode = a["MODE"] ?? "safe"
    if mode == "safe" { additionalSafeAreaInsets.bottom = 26 }
    web.frame = view.bounds
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(web)
    if mode == "obscured", #available(iOS 26.0, *) {
      web.scrollView.contentInsetAdjustmentBehavior = .never
      web.obscuredContentInsets = UIEdgeInsets(top: 59, left: 0, bottom: 60, right: 0)
    }
    web.load(URLRequest(url: URL(string: a["PAGE"]!)!))
    Timer.scheduledTimer(withTimeInterval: 5, repeats: false) { _ in
      self.web.scrollView.setContentOffset(CGPoint(x: 0, y: 700), animated: true)
    }
  }
}
@main
final class App: UIResponder, UIApplicationDelegate {
  var window: UIWindow?
  func application(_: UIApplication, didFinishLaunchingWithOptions _: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
    window = UIWindow(frame: UIScreen.main.bounds)
    window?.rootViewController = Page()
    window?.makeKeyAndVisible()
    return true
  }
}
