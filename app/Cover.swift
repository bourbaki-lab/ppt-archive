// What stands in the window while there is no page: "opening", or what went wrong and what to do.
import Cocoa

final class Cover: NSView {
  static let paper = NSColor(srgbRed: 0.980, green: 0.969, blue: 0.945, alpha: 1) // --paper of the page
  private let picture = NSImageView()
  private let title = NSTextField(labelWithString: "")
  private let words = NSTextField(wrappingLabelWithString: "")
  private let spinner = NSProgressIndicator()
  let again = NSButton(title: "다시 시작", target: nil, action: nil)
  let more = NSButton(title: "기록 보기", target: nil, action: nil)
  private let record = NSTextView()
  private let scroll = NSScrollView()
  /// Asked for only when the person wants to see it, so that it holds the very last words.
  private var log: () -> String = { "" }

  var said: String { [title.stringValue, words.stringValue].filter { !$0.isEmpty }.joined(separator: "\n") }
  var shownLog: String? { scroll.isHidden ? nil : record.string }

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    layer?.backgroundColor = Cover.paper.cgColor
    picture.image = NSApp.applicationIconImage
    title.textColor = NSColor(srgbRed: 0.18, green: 0.15, blue: 0.13, alpha: 1)
    title.alignment = .center
    words.font = .systemFont(ofSize: 14)
    words.textColor = NSColor(srgbRed: 0.40, green: 0.36, blue: 0.32, alpha: 1)
    words.alignment = .center
    words.isSelectable = false
    spinner.style = .spinning
    spinner.controlSize = .small
    spinner.isDisplayedWhenStopped = false
    for button in [again, more] { button.bezelStyle = .rounded; button.controlSize = .large }
    again.keyEquivalent = "\r"
    again.bezelColor = NSColor(srgbRed: 0.894, green: 0.341, blue: 0.180, alpha: 1)
    more.target = self
    more.action = #selector(turnLog)

    record.isEditable = false
    record.font = .monospacedSystemFont(ofSize: 11, weight: .regular)
    record.textContainerInset = NSSize(width: 8, height: 8)
    record.autoresizingMask = .width
    record.isVerticallyResizable = true
    scroll.documentView = record
    scroll.hasVerticalScroller = true
    scroll.borderType = .lineBorder

    let buttons = NSStackView(views: [more, again])
    buttons.spacing = 10
    let all = NSStackView(views: [picture, title, words, spinner, buttons, scroll])
    all.orientation = .vertical
    all.spacing = 12
    all.setCustomSpacing(20, after: words)
    all.setCustomSpacing(24, after: buttons)
    all.translatesAutoresizingMaskIntoConstraints = false
    addSubview(all)
    NSLayoutConstraint.activate([
      all.centerXAnchor.constraint(equalTo: centerXAnchor), all.centerYAnchor.constraint(equalTo: centerYAnchor, constant: -20),
      picture.widthAnchor.constraint(equalToConstant: 96), picture.heightAnchor.constraint(equalToConstant: 96),
      words.widthAnchor.constraint(equalToConstant: 520),
      scroll.widthAnchor.constraint(equalToConstant: 700), scroll.heightAnchor.constraint(equalToConstant: 190),
    ])
    wait()
  }
  required init?(coder: NSCoder) { fatalError() }

  func wait() {
    say("PPT 아카이브를 여는 중입니다", nil)
    title.font = .systemFont(ofSize: 15)
    spinner.startAnimation(nil)
  }
  func fail(_ what: String, _ then: String, log: @escaping () -> String) {
    say(what, then)
    title.font = .systemFont(ofSize: 20, weight: .semibold)
    spinner.stopAnimation(nil)
    self.log = log
    NSAccessibility.post(element: self, notification: .layoutChanged, userInfo: [.uiElements: [title, again]])
  }
  private func say(_ what: String, _ then: String?) {
    title.stringValue = what
    words.stringValue = then ?? ""
    for part in [words, again, more] { part.isHidden = then == nil }
    spinner.isHidden = then != nil
    scroll.isHidden = true
    more.title = "기록 보기"
  }

  @objc private func turnLog(_ sender: Any?) {
    scroll.isHidden.toggle()
    more.title = scroll.isHidden ? "기록 보기" : "기록 숨기기"
    let text = log()
    record.string = text.isEmpty ? "남은 기록이 없습니다." : text
    record.scrollToEndOfDocument(nil)
  }
}
