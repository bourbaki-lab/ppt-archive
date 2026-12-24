// hanjang's page, and what a page needs an app for: choosing files, asking, saving, and leaving for the web.
import Cocoa
import UniformTypeIdentifiers
import WebKit

/// What reaches out of the window. A trial puts its own in the place of these.
enum Outside {
  static var open: (URL) -> Void = { NSWorkspace.shared.open($0) }
  /// An open or a save panel. nil when the person thinks better of it.
  static var choose: (NSSavePanel, NSWindow, @escaping ([URL]?) -> Void) -> Void = { panel, window, done in
    panel.beginSheetModal(for: window) { done($0 == .OK ? (panel as? NSOpenPanel)?.urls ?? panel.url.map { [$0] } : nil) }
  }
  static var ask: (NSAlert, NSWindow, @escaping (NSApplication.ModalResponse) -> Void) -> Void = { alert, window, done in
    if #available(macOS 14, *) { NSApp.activate() } else { NSApp.activate(ignoringOtherApps: true) }
    alert.beginSheetModal(for: window, completionHandler: done)
  }
}

func alert(_ what: String, _ then: String = "", _ buttons: String...) -> NSAlert {
  let one = NSAlert()
  one.messageText = what
  one.informativeText = then
  for title in buttons { one.addButton(withTitle: title) }
  return one
}

final class PageView: WKWebView {
  /// These do nothing in an app, open a piece of the page elsewhere, or leave the page without asking.
  override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
    super.willOpenMenu(menu, with: event)
    let idle = ["Download", "OpenImageInNewWindow", "OpenFrameInNewWindow", "OpenMediaInNewWindow", "Reload", "GoBack", "GoForward"]
    for item in menu.items where idle.contains(where: { item.identifier?.rawValue.contains($0) == true }) { menu.removeItem(item) }
  }
}

private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
  weak var target: WKScriptMessageHandler?
  init(_ target: WKScriptMessageHandler) { self.target = target }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    target?.userContentController(controller, didReceive: message)
  }
}

final class Page: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandler {
  let web: PageView
  private unowned let window: NSWindow
  /// The server's address with its key. Nothing from anywhere else opens in the window.
  private(set) var home: URL?
  private let arrived: () -> Void
  private let answered: () -> Void
  private let lost: () -> Void
  private var accept = ""
  private var saving: [ObjectIdentifier: (from: URL, to: URL)] = [:]
  private var pendingArrival: DispatchWorkItem?

  /// `answered`: the server has begun to answer. `arrived`: the page stands. `lost`: it cannot be reached.
  init(window: NSWindow, answered: @escaping () -> Void, arrived: @escaping () -> Void, lost: @escaping () -> Void) {
    self.window = window
    self.answered = answered
    self.arrived = arrived
    self.lost = lost
    let all = WKWebViewConfiguration()
    // The address changes with every start, so nothing kept here would be found again.
    all.websiteDataStore = .nonPersistent()
    all.preferences.isElementFullscreenEnabled = true
    all.applicationNameForUserAgent = "Hanjang"
    web = PageView(frame: window.contentLayoutRect, configuration: all)
    super.init()
    // Which kinds of file a picker wants: WebKit does not pass this on.
    all.userContentController.add(WeakMessageHandler(self), name: "accept")
    let tell = "addEventListener('click', (e) => { if (e.target.type === 'file') webkit.messageHandlers.accept.postMessage(e.target.accept || ''); }, true);"
    all.userContentController.addUserScript(WKUserScript(source: tell, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = false
    web.allowsLinkPreview = false
    web.isInspectable = UserDefaults.standard.bool(forKey: "inspect") // defaults write com.hanjang.app inspect -bool true
    web.pageZoom = zoom
  }

  deinit {
    pendingArrival?.cancel()
    web.configuration.userContentController.removeScriptMessageHandler(forName: "accept")
  }

  private func cancelArrival() {
    pendingArrival?.cancel()
    pendingArrival = nil
  }

  func load(_ url: URL) {
    cancelArrival()
    home = url
    web.load(URLRequest(url: url))
  }
  private func reopen() { if let home { load(home) } }
  /// The page knows what would be lost on the way and asks. Only one that does not answer is opened anew.
  func goHome() {
    var open = true
    let answer = { [self] (went: Bool) in if open { open = false; if !went { reopen() } } }
    web.evaluateJavaScript("window.hanjangHome ? (window.hanjangHome(), true) : false") { value, _ in answer(value as? Bool ?? false) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { answer(false) }
  }

  // MARK: 페이지에 말 걸기

  /// Call one of the page's own functions, if it has it.
  func call(_ name: String) { web.evaluateJavaScript("void window.\(name)?.()") }

  /// Is work under way? A page that does not answer is not asked twice.
  func busy(_ done: @escaping (Bool) -> Void) {
    var open = true
    let answer = { (busy: Bool) in if open { open = false; done(busy) } }
    web.callAsyncJavaScript("return (await window.hanjangBusy?.()) === true", in: nil, in: .page) { answer((try? $0.get()) as? Bool ?? false) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { answer(false) }
  }

  /// Files opened with the app, given to the page as soon as it can take them.
  func take(_ files: [URL]) {
    let maxBytes = 1024 * 1024 * 1024 // 1 GB, matching server limit
    DispatchQueue.global(qos: .userInitiated).async { [self] in
      var read: [[String: String]] = [], missed: [String] = [], tooBig: [String] = []
      for file in files {
        if let fileSize = (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize, fileSize > maxBytes {
          tooBig.append(file.lastPathComponent)
          continue
        }
        guard let bytes = try? Data(contentsOf: file) else { missed.append(file.lastPathComponent); continue }
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        read.append(["name": file.lastPathComponent.precomposedStringWithCanonicalMapping, "type": type, "base64": bytes.base64EncodedString()])
      }
      let given = """
        for (let n = 0; n < 200 && !window.hanjangTake; n++) await new Promise((go) => setTimeout(go, 50));
        if (!window.hanjangTake) return false;
        window.hanjangTake(files);
        return true;
        """
      DispatchQueue.main.async { [self] in
        if !tooBig.isEmpty { say("파일이 너무 큽니다", "\(tooBig.joined(separator: ", "))\n1GB보다 작은 파일만 넣을 수 있습니다.") }
        else if !missed.isEmpty { say("파일을 읽지 못했습니다", "\(missed.joined(separator: ", "))\n파일이 그 자리에 있는지 확인하고 다시 넣어 주세요.") }
        guard !read.isEmpty else { return }
        web.callAsyncJavaScript(given, arguments: ["files": read], in: nil, in: .page) { [self] in
          if (try? $0.get()) as? Bool == false { say("이 화면에는 자료를 넣을 수 없습니다", "보기 메뉴에서 처음 화면을 누른 뒤에 다시 넣어 주세요.") }
        }
      }
    }
  }

  private func say(_ what: String, _ then: String) {
    guard window.attachedSheet == nil else { return }
    Outside.ask(alert(what, then, "확인"), window) { _ in }
  }

  // MARK: 확대

  var zoom: CGFloat {
    get { UserDefaults.standard.object(forKey: "zoom") as? CGFloat ?? 1 }
    set {
      UserDefaults.standard.set(min(max(newValue, 0.5), 3), forKey: "zoom")
      web.pageZoom = zoom
    }
  }

  // MARK: 오고 가기

  private func ours(_ url: URL) -> Bool { url.scheme == home?.scheme && url.host == home?.host && url.port == home?.port }

  /// Pages of the server open here. The rest of the web, and every new window, belongs to the browser of this Mac.
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    guard let url = action.request.url, let scheme = url.scheme else { return decisionHandler(.cancel) }
    let within = action.targetFrame?.isMainFrame == false
    let made = ["blob", "data"].contains(scheme) // by the page itself
    if action.shouldPerformDownload, ours(url) || made { return decisionHandler(.download) }
    if action.targetFrame != nil, ours(url) { return decisionHandler(.allow) }
    if within, made || scheme == "about" { return decisionHandler(.allow) }
    // A deck shown in a frame may send the person out only when they press a link.
    if action.navigationType == .linkActivated || (!within && action.sourceFrame.isMainFrame) { leave(for: url) }
    decisionHandler(.cancel)
  }
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url, action.sourceFrame.isMainFrame { leave(for: url) }
    return nil
  }
  private func leave(for url: URL) { if ["http", "https", "mailto"].contains(url.scheme) { Outside.open(url) } }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
    let kept = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") == true
    decisionHandler(kept || !response.canShowMIMEType ? .download : .allow)
  }

  func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
    answered()
    cancelArrival()
    let work = DispatchWorkItem { [weak self] in
      self?.pendingArrival = nil
      self?.arrived()
    }
    pendingArrival = work
    // A picture that is slow to come does not hold up the page.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5, execute: work)
  }
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    cancelArrival()
    arrived()
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    cancelArrival()
    if (error as NSError).domain == NSURLErrorDomain, (error as NSError).code != NSURLErrorCancelled { lost() }
  }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    cancelArrival()
    // Everything else here is a page that was left, or that turned into a download.
    if (error as NSError).domain == NSURLErrorDomain, (error as NSError).code != NSURLErrorCancelled { lost() }
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { reopen() }

  // MARK: 묻기

  func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
    Outside.ask(alert(message, "", "확인"), window) { _ in completionHandler() }
  }
  func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
    Outside.ask(alert(message, "", "확인", "취소"), window) { completionHandler($0 == .alertFirstButtonReturn) }
  }
  func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
    let asking = alert(prompt, "", "확인", "취소")
    let line = NSTextField(string: defaultText ?? "")
    line.frame = NSRect(x: 0, y: 0, width: 260, height: 24)
    asking.accessoryView = line
    asking.window.initialFirstResponder = line
    Outside.ask(asking, window) { completionHandler($0 == .alertFirstButtonReturn ? line.stringValue : nil) }
  }

  // MARK: 파일 고르기

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) { accept = message.body as? String ?? "" }

  func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
    let panel = NSOpenPanel()
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection
    panel.canChooseDirectories = parameters.allowsDirectories
    panel.allowedContentTypes = Page.kinds(accept)
    accept = ""
    Outside.choose(panel, window, completionHandler)
  }
  /// ".docx, application/pdf, image/*". Empty, which lets anything through, when a word of it is not known.
  static func kinds(_ accept: String) -> [UTType] {
    let words = accept.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
    let kinds = words.compactMap { $0.hasPrefix(".") ? UTType(filenameExtension: String($0.dropFirst())) : $0 == "image/*" ? .image : UTType(mimeType: $0) }
    return kinds.count == words.count ? kinds : []
  }

  // MARK: 저장

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  /// The file comes down beside the others of the system and is moved when it is whole: a file it replaces is safe until then.
  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
    if let status = (response as? HTTPURLResponse)?.statusCode, status >= 400 {
      completionHandler(nil)
      return say("파일을 저장하지 못했습니다", "PPT 아카이브가 파일을 내주지 못했습니다. 다시 저장해 주세요.")
    }
    let panel = NSSavePanel()
    panel.nameFieldStringValue = suggestedFilename.precomposedStringWithCanonicalMapping
    panel.directoryURL = .downloadsDirectory
    if let kind = UTType(filenameExtension: (suggestedFilename as NSString).pathExtension) { panel.allowedContentTypes = [kind] }
    panel.isExtensionHidden = false
    Outside.choose(panel, window) { [self] places in
      guard let place = places?.first else { return completionHandler(nil) }
      do {
        let desk = try FileManager.default.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: place, create: true)
        saving[ObjectIdentifier(download)] = (desk.appendingPathComponent(place.lastPathComponent), place)
        completionHandler(desk.appendingPathComponent(place.lastPathComponent))
      } catch {
        completionHandler(nil)
        unsaved(place.lastPathComponent)
      }
    }
  }
  func downloadDidFinish(_ download: WKDownload) {
    guard let (from, to) = saving.removeValue(forKey: ObjectIdentifier(download)) else { return }
    do { _ = try FileManager.default.replaceItemAt(to, withItemAt: from) } catch { unsaved(to.lastPathComponent) }
    try? FileManager.default.removeItem(at: from.deletingLastPathComponent())
  }
  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    guard let (from, to) = saving.removeValue(forKey: ObjectIdentifier(download)) else { return } // the person said no
    try? FileManager.default.removeItem(at: from.deletingLastPathComponent())
    unsaved(to.lastPathComponent)
  }
  private func unsaved(_ name: String) {
    say("파일을 저장하지 못했습니다", "\(name)\n디스크에 자리가 있는지 확인하고 다시 저장해 주세요.")
  }
}
