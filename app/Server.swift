// hanjang itself, run out of sight by the bun that came inside the app.
import Foundation

/// It lives as long as its standard input stays open, so it ends with this app however the app ends: the system closes
/// the pipe even when the app is killed.
final class Server {
  /// Why there is nothing to show.
  enum Trouble { case missing, died, silent }
  enum News { case ready(URL), ended(Trouble) }

  /// How long it may take until the first page answers.
  static var patience = 20.0

  private let process = Process()
  private let hold = Pipe()
  private let told: (News) -> Void
  private let lock = NSLock()
  private var heard = Data() // what it has complained about, the end of it
  private var over = false // on the main queue

  /// `told` hears the address, and that the server has ended, unless `stop` ended it. Always on the main queue.
  init(told: @escaping (News) -> Void) { self.told = told }

  var pid: Int32 { process.processIdentifier }

  func start() {
    let home = Bundle.main.resourceURL!.appendingPathComponent("hanjang")
    var script = home.appendingPathComponent("src/cli.ts").path
    var bun = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/bun")
    #if TRIAL
    let trial = ProcessInfo.processInfo.environment
    if let other = trial["HANJANG_SERVER"] { script = other }
    if let other = trial["HANJANG_BUN"] { bun = URL(fileURLWithPath: other) }
    #endif
    process.executableURL = bun
    process.arguments = ["--no-install", "--no-env-file", script, "app", "--under-parent"]
    process.currentDirectoryURL = home
    process.environment = surroundings()
    process.standardInput = hold
    let out = Pipe(), err = Pipe()
    process.standardOutput = out
    process.standardError = err

    var said = Data(), known = false
    out.fileHandleForReading.readabilityHandler = { [weak self] pipe in
      let more = pipe.availableData
      if more.isEmpty { pipe.readabilityHandler = nil } // closed
      if known { return } // read on, so that the pipe never fills
      said.append(more)
      if said.count > 65_536 { said.removeFirst(said.count - 65_536) }
      guard let url = Server.address(in: said) else { return }
      known = true
      said.removeAll(keepingCapacity: false)
      self?.tell(.ready(url))
    }
    err.fileHandleForReading.readabilityHandler = { [weak self] pipe in
      let more = pipe.availableData
      if more.isEmpty { pipe.readabilityHandler = nil }
      guard let self else { return }
      lock.withLock { self.heard = (self.heard + more).suffix(32_000) }
    }
    process.terminationHandler = { [weak self] _ in self?.tell(.ended(.died)) }
    do { try process.run() } catch {
      out.fileHandleForReading.readabilityHandler = nil
      err.fileHandleForReading.readabilityHandler = nil
      tell(.ended(.missing))
    }
  }

  private func tell(_ news: News) {
    DispatchQueue.main.async { [weak self] in if let self, !over { told(news) } }
  }

  /// The line {"url":"http://127.0.0.1:…"}. Only an address of this Mac counts.
  static func address(in said: Data) -> URL? {
    struct Line: Decodable { let url: URL }
    let whole = said.split(separator: 10, omittingEmptySubsequences: false).dropLast()
    return whole.lazy.compactMap { try? JSONDecoder().decode(Line.self, from: $0).url }.first { $0.scheme == "http" && $0.host == "127.0.0.1" }
  }

  /// The last lines of its error output.
  var log: String {
    let text = String(decoding: lock.withLock { heard }, as: UTF8.self).replacingOccurrences(of: "\u{1B}\\[[0-9;]*m", with: "", options: .regularExpression)
    return text.split(separator: "\n", omittingEmptySubsequences: false).suffix(60).joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  /// Close its input, which tells it to end, and send it away if it does not. `waiting` keeps the app until it is gone,
  /// five seconds at most.
  func stop(waiting: Bool, done: (() -> Void)? = nil) {
    over = true
    try? hold.fileHandleForWriting.close()
    let out = { [self] in
      defer { done?() }
      if !process.isRunning || gone(within: 3) { return }
      process.terminate()
      if !gone(within: 1.5) { kill(pid, SIGKILL) }
    }
    if waiting { out() } else { DispatchQueue.global().async(execute: out) }
  }
  private func gone(within seconds: Double) -> Bool {
    let end = Date(timeIntervalSinceNow: seconds)
    while process.isRunning, Date() < end { usleep(20_000) }
    return !process.isRunning
  }

  /// Bun by itself would report its crashes, and keep a folder of its own in the person's home.
  private func surroundings() -> [String: String] {
    var all = ProcessInfo.processInfo.environment
    all["DO_NOT_TRACK"] = "1"
    all["BUN_ENABLE_CRASH_REPORTING"] = "0"
    all["BUN_RUNTIME_TRANSPILER_CACHE_PATH"] = URL.cachesDirectory.appendingPathComponent("\(Bundle.main.bundleIdentifier ?? "com.hanjang.app")/bun").path
    return all
  }
}
