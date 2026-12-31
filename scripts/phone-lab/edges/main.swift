// A bare iPhone browser that lays a page out as Firefox does: the page runs under the clock and under a small address bar
// at the bottom, while fixed bars stay inside. It opens the site and scrolls down by itself, so pictures can be taken.
import UIKit
import WebKit

final class Page: UIViewController {
  let web = WKWebView()
  override func viewDidLoad() {
    super.viewDidLoad()
    additionalSafeAreaInsets.bottom = 26
    web.frame = view.bounds
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(web)
    web.load(URLRequest(url: URL(string: "http://localhost:8080/")!))
    var y = 0.0
    Timer.scheduledTimer(withTimeInterval: 12, repeats: true) { _ in
      y += 500
      self.web.scrollView.setContentOffset(CGPoint(x: 0, y: y), animated: true)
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
