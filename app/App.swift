// The app: one window, the server behind it, and the menus.
import Cocoa
import WebKit

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, NSMenuItemValidation {
  static let name = "PPT 아카이브"
  static let frame = "hanjang"
  enum State { case starting, open, failed }

  private(set) var state = State.starting
  private(set) var server: Server?
  private var retiring: [Server] = []
  private(set) var page: Page!
  let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
  private(set) lazy var cover = Cover(frame: .zero)
  private var limit: Timer?
  private var waiting: [URL] = [] // files that came before the page
  private var watching: NSKeyValueObservation?

  func applicationWillFinishLaunching(_ notification: Notification) {
    NSApp.appearance = NSAppearance(named: .aqua) // the page is light, whatever the Mac is set to
    NSWindow.allowsAutomaticWindowTabbing = false
    NSApp.mainMenu = menus()
  }
  func applicationDidFinishLaunching(_ notification: Notification) {
    page = Page(window: window, answered: { [weak self] in self?.limit?.invalidate() }, arrived: { [weak self] in self?.show() }, lost: { [weak self] in self?.fail(.died) })
    let all = NSView(frame: window.contentLayoutRect)
    for part in [page.web, cover] as [NSView] {
      part.frame = all.bounds
      part.autoresizingMask = [.width, .height]
      all.addSubview(part)
    }
    cover.again.target = self
    cover.again.action = #selector(start)
    window.contentView = all
    window.isReleasedWhenClosed = false
    window.isRestorable = false
    window.collectionBehavior = .fullScreenPrimary
    window.titlebarAppearsTransparent = true // the page's paper goes up to the edge
    window.backgroundColor = Cover.paper
    window.delegate = self
    window.contentMinSize = NSSize(width: 900, height: 640)
    if !window.setFrameUsingName(App.frame) { window.center() }
    watching = page.web.observe(\.title, options: .initial) { [weak self] web, _ in self?.window.title = web.title.flatMap { $0.isEmpty ? nil : $0 } ?? App.name }
    window.makeKeyAndOrderFront(nil)
    start(nil)
  }
  func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

  // MARK: 켜고 끄기

  @objc func start(_ sender: Any?) {
    dismiss()
    state = .starting
    cover.wait()
    cover.isHidden = false
    window.makeFirstResponder(nil)
    let new = Server { [weak self] news in
      switch news {
      case .ready(let url): self?.page.load(url)
      case .ended(let trouble): self?.fail(trouble)
      }
    }
    server = new
    limit = Timer.scheduledTimer(withTimeInterval: Server.patience, repeats: false) { [weak self] _ in self?.fail(.silent) }
    new.start()
  }

  private func show() {
    guard state == .starting, server != nil else { return }
    state = .open
    NSAnimationContext.runAnimationGroup({ _ in cover.animator().alphaValue = 0 }) { [self] in
      cover.isHidden = state == .open
      cover.alphaValue = 1
    }
    window.makeFirstResponder(page.web)
    if !waiting.isEmpty { page.take(waiting) }
    waiting = []
  }

  private func fail(_ trouble: Server.Trouble) {
    guard state != .failed, let server else { return }
    let was = state
    state = .failed
    limit?.invalidate()
    let (what, then) = switch (trouble, was) {
    case (.missing, _): ("PPT 아카이브를 시작하지 못했습니다", "앱에 있어야 할 파일을 찾지 못했습니다.\nPPT 아카이브를 다시 내려받아 응용 프로그램 폴더에 넣어 주세요.")
    case (.silent, _): ("PPT 아카이브가 대답하지 않습니다", "\(Int(Server.patience))초를 기다렸지만 화면이 열리지 않았습니다.\n컴퓨터가 바쁘면 그럴 수 있습니다. 잠시 뒤에 다시 시작을 눌러 주세요.")
    case (.died, .open): ("PPT 아카이브가 멈췄습니다", "다시 시작을 누르면 처음 화면이 열립니다.\n만들던 자료가 있었다면 다시 만들어 주세요.")
    case (.died, _): ("PPT 아카이브를 시작하지 못했습니다", "다시 시작을 눌러 주세요.\n같은 일이 되풀이되면 컴퓨터를 껐다 켠 뒤에 다시 열어 주세요.")
    }
    cover.alphaValue = 1
    cover.isHidden = false
    cover.fail(what, then) { server.log }
    page.web.stopLoading()
    window.makeFirstResponder(cover.again)
    dismiss()
  }

  private func dismiss() {
    limit?.invalidate()
    if let old = server {
      server = nil
      retiring.append(old)
      old.stop(waiting: false) { [weak self] in
        DispatchQueue.main.async { self?.retiring.removeAll { $0 === old } }
      }
    }
  }

  /// Files dropped on the icon in the Dock, or opened with 다음으로 열기.
  func application(_ application: NSApplication, open urls: [URL]) {
    let files = urls.filter(\.isFileURL)
    if state == .open { page.take(files) } else { waiting += files }
    window.makeKeyAndOrderFront(nil)
  }

  // MARK: 끝내기

  /// Go on, unless the page has work under way and the person wants to see it through.
  private func unlessBusy(_ then: String, _ go: String, _ done: @escaping (Bool) -> Void) {
    page.busy { [self] busy in
      if !busy { return done(true) }
      if window.isMiniaturized { window.deminiaturize(nil) }
      Outside.ask(alert("발표 자료를 만드는 중입니다", then, "계속 만들기", go), window) { done($0 == .alertSecondButtonReturn) }
    }
  }
  /// To close the only window is to leave.
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    NSApp.terminate(nil)
    return false
  }
  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    if state != .open { return .terminateNow }
    unlessBusy("지금 끝내면 만들던 자료가 남지 않습니다.", "끝내기") { NSApp.reply(toApplicationShouldTerminate: $0) }
    return .terminateLater
  }
  func applicationWillTerminate(_ notification: Notification) {
    window.orderOut(nil)
    server?.stop(waiting: true)
    for old in retiring { old.stop(waiting: true) }
    retiring.removeAll()
  }

  // MARK: 창

  func windowDidMove(_ notification: Notification) { keepFrame() }
  func windowDidResize(_ notification: Notification) { keepFrame() }
  private func keepFrame() { if !window.styleMask.contains(.fullScreen) { window.saveFrame(usingName: App.frame) } }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    window.makeKeyAndOrderFront(nil)
    return false
  }

  // MARK: 메뉴

  @objc func pick(_ sender: Any?) { page.call("hanjangPick") }
  @objc func settings(_ sender: Any?) { page.call("hanjangSettings") }
  @objc func renew(_ sender: Any?) { again { $0.web.reload() } }
  @objc func home(_ sender: Any?) { page.goHome() }
  private func again(_ go: @escaping (Page) -> Void) {
    unlessBusy("지금 화면을 새로 열면 만들던 자료를 놓칠 수 있습니다.", "새로 열기") { [self] in if $0 { go(page) } }
  }
  @objc func zoomIn(_ sender: Any?) { page.zoom *= 1.1 }
  @objc func zoomOut(_ sender: Any?) { page.zoom /= 1.1 }
  @objc func zoomReset(_ sender: Any?) { page.zoom = 1 }

  /// Everything in the menus that this class does itself needs a page.
  func validateMenuItem(_ item: NSMenuItem) -> Bool { item.action == #selector(about) || state == .open && window.attachedSheet == nil }

  @objc private func about(_ sender: Any?) {
    let words = NSAttributedString(string: "가진 자료로 고칠 수 있는 발표 자료를 만듭니다.", attributes: [.font: NSFont.systemFont(ofSize: 11)])
    NSApp.orderFrontStandardAboutPanel(options: [.version: "", .credits: words])
  }

  private func menus() -> NSMenu {
    func item(_ title: String, _ action: Selector, _ key: String = "", _ keys: NSEvent.ModifierFlags = .command) -> NSMenuItem {
      let one = NSMenuItem(title: title, action: action, keyEquivalent: key)
      one.keyEquivalentModifierMask = keys
      if responds(to: action) { one.target = self }
      return one
    }
    func menu(_ title: String, _ items: [NSMenuItem]) -> NSMenuItem {
      let one = NSMenuItem()
      one.submenu = NSMenu(title: title)
      one.submenu!.items = items
      return one
    }
    let plus = item("확대", #selector(zoomIn), "=") // the same key without shift
    plus.isHidden = true
    plus.allowsKeyEquivalentWhenHidden = true
    let windows = menu("윈도우", [
      item("최소화", #selector(NSWindow.performMiniaturize), "m"),
      item("확대/축소", #selector(NSWindow.performZoom)),
    ])
    let bar = NSMenu()
    bar.items = [
      menu(App.name, [
        item("PPT 아카이브에 관하여", #selector(about)),
        .separator(),
        item("설정…", #selector(settings), ","),
        .separator(),
        item("PPT 아카이브 가리기", #selector(NSApplication.hide), "h"),
        item("기타 가리기", #selector(NSApplication.hideOtherApplications), "h", [.command, .option]),
        item("모두 보기", #selector(NSApplication.unhideAllApplications)),
        .separator(),
        item("PPT 아카이브 종료", #selector(NSApplication.terminate), "q"),
      ]),
      menu("파일", [
        item("자료 넣기…", #selector(pick), "o"),
        .separator(),
        item("닫기", #selector(NSWindow.performClose), "w"),
      ]),
      menu("편집", [
        item("실행 취소", Selector(("undo:")), "z"),
        item("실행 복귀", Selector(("redo:")), "z", [.command, .shift]),
        .separator(),
        item("오려두기", #selector(NSText.cut), "x"),
        item("복사하기", #selector(NSText.copy(_:)), "c"),
        item("붙여넣기", #selector(NSText.paste), "v"),
        item("전체 선택", #selector(NSText.selectAll), "a"),
      ]),
      menu("보기", [
        item("확대", #selector(zoomIn), "+"),
        plus,
        item("축소", #selector(zoomOut), "-"),
        item("실제 크기", #selector(zoomReset), "0"),
        .separator(),
        item("처음 화면", #selector(home), "1"),
        item("새로 고침", #selector(renew), "r"),
        .separator(),
        item("전체 화면 시작", #selector(NSWindow.toggleFullScreen), "f", [.command, .control]),
      ]),
      windows,
    ]
    NSApp.windowsMenu = windows.submenu
    return bar
  }
}
