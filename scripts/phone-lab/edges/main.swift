// A bare iPhone browser that lays a page out as Firefox does (BrowserViewController.swift and Tab.swift in
// mozilla-mobile/firefox-ios): the web view ends under the clock and above a small address bar, and the page sticks out.
// It opens the site and keeps scrolling up and down, so pictures catch it on the move.
import UIKit
import WebKit

final class Page: UIViewController {
  let web = WKWebView()
  override func viewDidLoad() {
    super.viewDidLoad()
    web.frame = CGRect(x: 0, y: 59, width: view.bounds.width, height: view.bounds.height - 59 - 60)
    web.scrollView.layer.masksToBounds = false
    web.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/145.0 Mobile/15E148 Safari/605.1.15"
    view.addSubview(web)
    web.load(URLRequest(url: URL(string: "http://localhost:8080/")!))
    var y = 400.0
    var step = 40.0
    Timer.scheduledTimer(withTimeInterval: 15, repeats: false) { _ in
      Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in
        y += step
        if y > 2200 || y < 400 { step = -step }
        self.web.scrollView.setContentOffset(CGPoint(x: 0, y: y), animated: false)
      }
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
