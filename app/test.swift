// Works the app itself, with the stand-in server of test.ts, and says what does not do what it should.
//   trial        everything. The last line about the server names its process, and then the app quits by itself
//   trial hold   opens and stays, to be killed from outside
//   trial leave  opens and quits
import Cocoa
import WebKit

let app = App()
NSApplication.shared.delegate = app
let desk = URL(fileURLWithPath: ProcessInfo.processInfo.environment["TRIAL_DESK"]!)
let shots = ProcessInfo.processInfo.environment["TRIAL_SHOTS"].flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0) }

// Instead of the browser, the panels and the sheets.
var went: [String] = []
var panels: [NSSavePanel] = []
var chosen: [URL]?
var asked: [NSAlert] = []
var reply = NSApplication.ModalResponse.alertFirstButtonReturn
var typed: String?
Outside.open = { went.append($0.absoluteString) }
Outside.choose = { panel, _, done in panels.append(panel); DispatchQueue.main.async { done(chosen) } }
Outside.ask = { alert, _, done in
  asked.append(alert)
  if let typed { (alert.accessoryView as? NSTextField)?.stringValue = typed }
  DispatchQueue.main.async { done(reply) }
}

@MainActor func check(_ what: String, _ good: Bool, _ seen: Any = "") { print(good ? "좋음  \(what)" : "틀림  \(what)  →  \(seen)"); fflush(stdout) }
@MainActor func until(_ seconds: Double = 10, _ ready: () async -> Bool) async -> Bool {
  let end = Date(timeIntervalSinceNow: seconds)
  while Date() < end { if await ready() { return true }; try? await Task.sleep(for: .milliseconds(40)) }
  return false
}
@MainActor func rest(_ seconds: Double) async { try? await Task.sleep(for: .seconds(seconds)) }
@MainActor func js(_ script: String) async -> Any? { try? await app.page.web.callAsyncJavaScript(script, arguments: [:], contentWorld: .page) }
@MainActor func text(_ script: String) async -> String { await js("return JSON.stringify(\(script)) ?? ''") as? String ?? "대답 없음" }

/// Press a thing where a hand would.
@MainActor func press(_ id: String, frame: Bool = false) async {
  let find = frame ? "const f = document.querySelector('iframe'), a = f.getBoundingClientRect(), b = f.contentDocument.getElementById(id).getBoundingClientRect(); return [a.x + b.x + 20, a.y + b.y + 8]" : "const b = document.getElementById(id).getBoundingClientRect(); return [b.x + 20, b.y + b.height / 2]"
  guard let at = (try? await app.page.web.callAsyncJavaScript(find, arguments: ["id": id], contentWorld: .page)) as? [Double] else { return check("\(id) 자리를 찾는다", false) }
  let web = app.page.web, place = web.convert(NSPoint(x: at[0] * web.pageZoom, y: web.isFlipped ? at[1] * web.pageZoom : web.bounds.height - at[1] * web.pageZoom), to: nil)
  for kind in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
    let event = NSEvent.mouseEvent(with: kind, location: place, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: app.window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
    if kind == .leftMouseDown { web.mouseDown(with: event) } else { web.mouseUp(with: event) }
  }
}
/// Press ⌘ with a key, as the menus see it.
@MainActor @discardableResult func key(_ letter: String, _ code: UInt16, _ more: NSEvent.ModifierFlags = []) -> Bool {
  let event = NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: more.union(.command), timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: app.window.windowNumber, context: nil, characters: letter, charactersIgnoringModifiers: letter, isARepeat: false, keyCode: code)!
  return NSApp.mainMenu!.performKeyEquivalent(with: event)
}

/// Files coming from the Finder over the window.
final class Drag: NSObject, NSDraggingInfo {
  let draggingPasteboard = NSPasteboard(name: .init("hanjang-trial-\(UUID().uuidString)"))
  let draggingLocation: NSPoint
  init(_ files: [URL], at: NSPoint) { draggingLocation = at; super.init(); draggingPasteboard.clearContents(); draggingPasteboard.writeObjects(files as [NSURL]) }
  var draggingDestinationWindow: NSWindow? { app.window }
  var draggingSourceOperationMask: NSDragOperation { [.copy, .generic] }
  var draggedImageLocation: NSPoint { draggingLocation }
  var draggedImage: NSImage? { nil }
  var draggingSource: Any? { nil }
  let draggingSequenceNumber = Int.random(in: 1...9999)
  func slideDraggedImage(to: NSPoint) {}
  var draggingFormation = NSDraggingFormation.default
  var animatesToDestination = false
  lazy var numberOfValidItemsForDrop = draggingPasteboard.pasteboardItems?.count ?? 0
  func enumerateDraggingItems(options: NSDraggingItemEnumerationOptions = [], for view: NSView?, classes: [AnyClass], searchOptions: [NSPasteboard.ReadingOptionKey: Any] = [:], using block: (NSDraggingItem, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
  var springLoadingHighlight: NSSpringLoadingHighlight { .none }
  func resetSpringLoading() {}
}
@MainActor func drop(_ files: [URL], on id: String) async -> Bool {
  guard let at = (try? await app.page.web.callAsyncJavaScript("const b = document.getElementById(id).getBoundingClientRect(); return [b.x + 60, b.y + 60]", arguments: ["id": id], contentWorld: .page)) as? [Double] else { return false }
  let web = app.page.web, drag = Drag(files, at: web.convert(NSPoint(x: at[0], y: web.isFlipped ? at[1] : web.bounds.height - at[1]), to: nil))
  _ = web.draggingEntered(drag)
  // WebKit asks the page whether it takes this, and knows the answer only after a moment.
  _ = await until(5) { let may = web.draggingUpdated(drag); try? await Task.sleep(for: .milliseconds(60)); return !may.isEmpty }
  let ready = web.prepareForDragOperation(drag), done = ready && web.performDragOperation(drag)
  web.concludeDragOperation(drag)
  return done
}

@MainActor func picture(_ name: String) {
  guard let shots, let all = app.window.contentView?.superview, let image = all.bitmapImageRepForCachingDisplay(in: all.bounds) else { return }
  all.cacheDisplay(in: all.bounds, to: image)
  try? image.representation(using: .png, properties: [:])?.write(to: shots.appendingPathComponent(name + ".png"))
}
@MainActor func note(_ name: String, _ words: String) -> URL {
  let file = desk.appendingPathComponent(name)
  try! words.write(to: file, atomically: true, encoding: .utf8)
  return file
}
@MainActor func names(_ alert: NSAlert?) -> [String] { alert?.buttons.map(\.title) ?? [] }
@MainActor func restart(_ mode: String) { setenv("TRIAL_MODE", mode, 1); app.cover.again.performClick(nil) }
@MainActor func opened() async -> Bool { await until(20) { app.state == .open && app.cover.isHidden } }
@MainActor func alive(_ pid: Int32) -> Bool { kill(pid, 0) == 0 }

@MainActor func opening() async {
  check("처음에는 여는 중이라고 말한다", app.state == .starting && !app.cover.isHidden && app.cover.said == "PPT 아카이브를 여는 중입니다", app.cover.said)
  picture("여는 중")
  app.application(NSApp, open: [note("먼저 온 자료.docx", "먼저")])
  let open = await opened()
  let page = await text("document.querySelector('h1').textContent")
  check("서버가 알려 준 주소가 열린다(늦는 그림을 기다리지 않는다)", open && page.contains("시험 화면"), page)
  check("제목이 창에 뜬다", app.window.title == "PPT 아카이브 시험", app.window.title)
  let facts = await js("return await (await fetch('/facts')).json()") as? [String: Any] ?? [:]
  check("서버를 정한 말로, 앱 안의 폴더에서 켠다", facts["args"] as? [String] == ["app", "--under-parent"] && (facts["cwd"] as? String)?.hasSuffix("trial.app/Contents/Resources/hanjang") == true, facts)
  check("bun이 고장 소식을 바깥으로 보내지 않는다", facts["quiet"] as? String == "0")
  check("페이지는 앱 안인 줄 알 수 있다", (facts["seen"] as? String)?.contains("Hanjang") == true, facts["seen"] ?? "")
  let early = await until { await text("seen.taken.map((f) => f.name + '|' + f.text)").contains("먼저") }
  check("페이지보다 먼저 온 자료도 전해진다", early)
}

@MainActor func files() async {
  let one = note("가상 매출.xlsx", "하나"), two = note("가상 메모.pdf", "둘 둘")
  chosen = [one, two]
  await press("files")
  let got = await until { await text("seen.files.map((f) => f.name + '|' + f.text)") == "[\"가상 매출.xlsx|하나\",\"가상 메모.pdf|둘 둘\"]" }
  let kinds = panels.last?.allowedContentTypes.compactMap(\.preferredFilenameExtension) ?? []
  check("파일 고르기: 여러 개를 골라 내용까지 닿는다", got && (panels.last as? NSOpenPanel)?.allowsMultipleSelection == true)
  check("파일 고르기: 페이지가 바라는 종류만 고를 수 있다", Set(kinds) == ["docx", "pptx", "xlsx", "pdf", "html"], kinds)
  await press("one")
  let single = await until(3) { panels.count == 2 }
  check("파일 고르기: 하나만 받는 칸은 하나만", single && (panels.last as? NSOpenPanel)?.allowsMultipleSelection == false && panels.last?.allowedContentTypes == [.image])
  chosen = nil
  await press("odd")
  let odd = await until(3) { panels.count == 3 }
  check("파일 고르기: 모르는 종류가 섞이면 막지 않는다", odd && panels.last?.allowedContentTypes == [], panels.last?.allowedContentTypes ?? [])

  chosen = [two]
  let pressed = key("o", 31)
  let picked = await until { await text("[seen.picked, seen.files[0]?.name]") == "[1,\"가상 메모.pdf\"]" }
  check("⌘O가 페이지의 파일 고르기를 연다", pressed && picked)

  let dropped = await drop([one, two], on: "zone")
  let landed = await until(5) { await text("seen.drops.map((f) => f.name + '|' + f.text)") == "[\"가상 매출.xlsx|하나\",\"가상 메모.pdf|둘 둘\"]" }
  check("끌어다 놓은 파일이 페이지에 닿는다", dropped && landed, await text("seen.drops"))
  _ = await drop([two], on: "save")
  await rest(0.5)
  check("받는 곳이 아닌 데 놓아도 화면이 바뀌지 않는다", await text("document.querySelector('h1').textContent").contains("시험 화면") && went.isEmpty, went)

  let big = desk.appendingPathComponent("큰 자료.pdf")
  try! Data(count: 330_000_000).write(to: big)
  app.application(NSApp, open: [note("독에 놓은 자료.html", "<p>독</p>"), big])
  let docked = await until(20) { await text("seen.taken.slice(1).map((f) => [f.name, f.type, f.text.length])") == "[[\"독에 놓은 자료.html\",\"text/html\",8],[\"큰 자료.pdf\",\"application/pdf\",330000000]]" }
  check("독에 놓은 자료가 이름과 종류와 내용으로 전해진다(330MB까지 해 봄)", docked)
  asked = []
  app.application(NSApp, open: [desk.appendingPathComponent("없는 자료.pdf")])
  let told = await until(3) { asked.count == 1 }
  check("읽지 못한 자료는 말해 준다", told && asked[0].messageText == "파일을 읽지 못했습니다", asked.map(\.messageText))
}

@MainActor func questions() async {
  asked = []
  reply = .alertFirstButtonReturn
  let yes = await js("return confirm('지울까요?')") as? Bool
  reply = .alertSecondButtonReturn
  let no = await js("return confirm('지울까요?')") as? Bool
  check("확인 창이 예와 아니요를 돌려준다", yes == true && no == false && asked.map(\.messageText) == ["지울까요?", "지울까요?"] && names(asked.first) == ["확인", "취소"], "\(yes as Any) \(no as Any) \(names(asked.first))")
  reply = .alertFirstButtonReturn
  let done = await js("alert('다 됐습니다.'); return 'after'") as? String
  check("알림 창을 닫으면 페이지가 이어진다", done == "after" && names(asked.last) == ["확인"])
  typed = "새 이름"
  let line = await js("return prompt('이름', '옛 이름')") as? String
  typed = nil
  check("한 줄 묻기가 적은 글을 돌려준다", line == "새 이름", line ?? "")
}

@MainActor func links() async {
  await rest(0.3)
  check("틀 안의 덱은 스스로 새 창을 띄우지 못한다", went.isEmpty, went)
  let port = app.page.home!.port!
  for (id, address) in [("out", "https://example.com/link"), ("blank", "https://example.com/blank"), ("open", "https://example.com/open"), ("own", "http://127.0.0.1:\(port)/facts?own"), ("go", "https://example.com/go")] {
    went = []
    await press(id)
    _ = await until(3) { !went.isEmpty }
    await rest(0.25)
    check("브라우저로 한 번만 나간다: \(address.replacingOccurrences(of: "\(port)", with: "…"))", went == [address], went)
  }
  went = []
  await press("in", frame: true)
  _ = await until(3) { !went.isEmpty }
  check("틀 안의 링크도 누르면 브라우저로 간다", went == ["https://example.com/frame"], went)
  went = []
  await press("settings-app")
  await rest(0.4)
  check("웹이 아닌 주소는 열지 않는다", went.isEmpty, went)
  let stays = await text("[location.pathname, seen.files.length]")
  check("있던 화면은 그대로다", stays == "[\"/\",1]", stays)
}

@MainActor func saving() async {
  let holds = { (file: URL) in try? String(contentsOf: file, encoding: .utf8) }
  for (id, name, words) in [("save", "가상 발표.pptx", "PK deck"), ("report", "가상 보고.pdf", "PK report"), ("blob", "조각.pptx", "PK blob")] {
    let place = desk.appendingPathComponent(UUID().uuidString + " " + name)
    chosen = [place]
    panels = []
    await press(id)
    let saved = await until(5) { holds(place) == words }
    check("저장: \(name)", saved && panels.first?.nameFieldStringValue == name && panels.first?.directoryURL?.lastPathComponent == "Downloads", "\(holds(place) ?? "없음") \(panels.first?.nameFieldStringValue ?? "")")
  }
  let old = note("있던 발표.pptx", "옛것")
  chosen = [old]
  await press("save")
  check("저장: 같은 이름의 옛 파일을 바꾼다", await until(5) { holds(old) == "PK deck" }, holds(old) ?? "")
  chosen = nil
  asked = []
  panels = []
  await press("save")
  _ = await until(3) { !panels.isEmpty }
  await rest(0.4)
  check("저장: 취소하면 아무 말도 하지 않는다", panels.count == 1 && asked.isEmpty, asked.map(\.messageText))
  try! "지킬 것".write(to: old, atomically: true, encoding: .utf8)
  chosen = [old]
  await press("none")
  let told = await until(5) { !asked.isEmpty }
  check("저장: 내려받지 못하면 말하고 옛 파일을 지킨다", told && asked[0].messageText == "파일을 저장하지 못했습니다" && holds(old) == "지킬 것", "\(asked.map(\.informativeText)) \(holds(old) ?? "")")
  await rest(0.2)
  check("저장: 화면은 그대로다", await text("document.querySelector('h1').textContent").contains("시험 화면"))
}

@MainActor func keys() async {
  let web = app.page.web
  key("0", 29)
  key("+", 24, .shift)
  let shifted = web.pageZoom
  key("=", 24)
  let plain = web.pageZoom
  key("-", 27)
  let less = web.pageZoom
  check("⌘+ ⌘- 로 크기를 바꾼다", shifted > 1.05 && plain > shifted && abs(less - shifted) < 0.001, [shifted, plain, less])
  check("바꾼 크기를 기억한다", UserDefaults.standard.double(forKey: "zoom") == less)
  key("0", 29)
  check("⌘0 으로 돌아온다", web.pageZoom == 1, web.pageZoom)
  key(",", 43)
  check("⌘, 가 설정을 연다", await until(3) { await text("seen.settings") == "1" })

  let born = await text("seen.born")
  key("r", 15)
  let fresh = await until(5) { let now = await text("window.seen?.born"); return Int(now) != nil && now != born }
  check("⌘R 이 새로 연다", fresh)
  _ = await js("window.hanjangHome = () => { window.wentHome = true }")
  let stays = await text("seen.born")
  key("1", 18)
  let asks = await until(3) { await text("window.wentHome") == "true" }
  await rest(0.3)
  let same = await text("seen.born")
  check("처음 화면은 페이지에 맡긴다. 새로 열어 자료를 버리지 않는다", asks && same == stays)
  _ = await js("delete window.hanjangHome")
  key("1", 18)
  check("대답 없는 페이지는 새로 연다", await until(5) { let now = await text("window.seen?.born"); return Int(now) != nil && now != stays })
  _ = await js("window.working = true")
  let kept = await text("seen.born")
  asked = []
  reply = .alertFirstButtonReturn
  key("r", 15)
  let told = await until(3) { asked.count == 1 }
  await rest(0.5)
  let now = await text("seen.born")
  check("만드는 중에는 새로 열기 전에 묻는다", told && names(asked[0]) == ["계속 만들기", "새로 열기"] && now == kept)
  _ = await js("window.working = false")

  app.window.setContentSize(NSSize(width: 300, height: 200))
  let least = app.window.contentRect(forFrameRect: app.window.frame).size
  check("창은 900×640보다 작아지지 않는다", app.window.contentMinSize == NSSize(width: 900, height: 640), least)
  app.window.setFrame(NSRect(x: 120, y: 120, width: 1010, height: 720), display: true)
  let again = NSWindow(contentRect: .zero, styleMask: app.window.styleMask, backing: .buffered, defer: true)
  check("창 크기를 기억한다", again.setFrameUsingName(App.frame) && again.frame.size == NSSize(width: 1010, height: 720), again.frame)
  check("뒤로 가는 손짓은 꺼져 있다", !web.allowsBackForwardNavigationGestures)
}

@MainActor func failing() async {
  let first = app.server!.pid, port = app.page.home!.port
  _ = await js("void fetch('/die')")
  let stopped = await until(5) { app.state == .failed }
  check("서버가 죽으면 말한다", stopped && !app.cover.isHidden && app.cover.said.hasPrefix("PPT 아카이브가 멈췄습니다") && !alive(first), app.cover.said)
  check("기록은 보자고 할 때만 보인다", app.cover.shownLog == nil)
  picture("멈춤")
  app.cover.more.performClick(nil)
  check("기록에 마지막 말이 있다", app.cover.shownLog == "가상 서버가 켜짐\n엔진이 뜻밖에 멈춤", app.cover.shownLog ?? "")
  picture("멈춤, 기록")
  restart("")
  let back = await opened(), clean = await text("seen.taken")
  check("다시 시작하면 새 서버로 열린다", back && app.server!.pid != first && app.page.home!.port != port && clean == "[]")

  kill(app.server!.pid, SIGKILL)
  check("서버를 강제로 꺼도 말한다", await until(5) { app.state == .failed })
  restart("dies")
  check("켜지다 죽으면 말한다", await until(5) { app.state == .failed } && app.cover.said.hasPrefix("PPT 아카이브를 시작하지 못했습니다"), app.cover.said)
  app.cover.more.performClick(nil)
  check("그 까닭이 기록에 있다", app.cover.shownLog?.hasSuffix("설정 파일을 읽지 못함") == true, app.cover.shownLog ?? "")
  Server.patience = 2
  for (mode, what) in [("silent", "주소를 말하지 않는 서버"), ("mute", "대답하지 않는 서버")] {
    restart(mode)
    _ = await until(1.5) { app.server != nil && app.server!.pid > 0 }
    let pid = app.server!.pid, waited = Date()
    let told = await until(6) { app.state == .failed }, took = Date().timeIntervalSince(waited), cleared = await until(5) { !alive(pid) }
    check("\(what)는 기다리다 말하고 치운다", told && app.cover.said.hasPrefix("PPT 아카이브가 대답하지 않습니다") && took > 1.5 && cleared, app.cover.said)
  }
  Server.patience = 20
  restart("deaf")
  check("닿지 않는 주소도 말한다", await until(8) { app.state == .failed } && app.cover.said.hasPrefix("PPT 아카이브를 시작하지 못했습니다"), app.cover.said)
  let bun = ProcessInfo.processInfo.environment["HANJANG_BUN"]!
  setenv("HANJANG_BUN", "/nowhere/bun", 1)
  restart("")
  check("앱에 파일이 빠졌으면 다시 받으라고 한다", await until(5) { app.state == .failed } && app.cover.said.contains("다시 내려받아"), app.cover.said)
  app.cover.more.performClick(nil)
  check("기록이 없으면 없다고 한다", app.cover.shownLog == "남은 기록이 없습니다.", app.cover.shownLog ?? "")
  setenv("HANJANG_BUN", bun, 1)
  restart("")
  check("그 뒤에도 다시 열린다", await opened())
}

/// What ⌘W does to the window in front. Not from within a task: while the app asks, nothing else would run.
@MainActor func close() { RunLoop.main.perform { app.window.performClose(nil) } }

@MainActor func leaving() async {
  _ = await js("window.working = true")
  asked = []
  // Here the sheet is the real one: it has to work while the app is held between staying and going.
  Outside.ask = { alert, window, done in
    asked.append(alert)
    alert.window.alphaValue = 0
    alert.beginSheetModal(for: window, completionHandler: done)
  }
  close()
  let told = await until(4) { app.window.attachedSheet != nil }
  asked.first?.buttons[0].performClick(nil)
  await rest(0.8)
  let still = await text("window.working")
  check("만드는 중에 창을 닫으면 묻고, '계속 만들기'면 그대로 있다", told && names(asked[0]) == ["계속 만들기", "끝내기"] && app.window.isVisible && app.window.attachedSheet == nil && app.state == .open && still == "true", asked.map(\.messageText))
  print("서버 \(app.server!.pid)")
  fflush(stdout)
  close()
  _ = await until(4) { app.window.attachedSheet != nil }
  asked.last?.buttons[1].performClick(nil)
}

@MainActor func work() async {
  _ = await until { app.page != nil }
  app.window.alphaValue = 0
  switch CommandLine.arguments.last {
  case "hold", "leave":
    _ = await opened()
    print("서버 \(app.server!.pid)")
    fflush(stdout)
    if CommandLine.arguments.last == "leave" { RunLoop.main.perform { NSApp.terminate(nil) } }
  default:
    await opening()
    await files()
    await questions()
    await links()
    await saving()
    await keys()
    await failing()
    await leaving()
  }
}
Task { @MainActor in await work() }
NSApplication.shared.run()
