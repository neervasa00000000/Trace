import AppKit
import Foundation
import ApplicationServices

var capturedNativeMessages: [[String: Any]] = []
func receiveNativeTest(_ line: UnsafePointer<CChar>?) {
  guard let line = line, let data = String(cString: line).data(using: .utf8),
    let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
  capturedNativeMessages.append(value)
}

@main
struct NativeKeyCheck {
  static func main() {
    captureSink = receiveNativeTest
    let monitor = TypingMonitor()
    let field = FocusedTextField(element: AXUIElementCreateSystemWide(), id: "fixture-field", appName: "Fixture Editor", title: "Unsent draft", pid: getpid())
    precondition(captureWindowScope(pid: getpid(), window: field.element, fallbackTitle: "Draft") == captureWindowScope(pid: getpid(), window: field.element, fallbackTitle: "Draft — Edited"))
    precondition(monitor.fieldId(field.element, context: "window A") != monitor.fieldId(field.element, context: "window B"))
    precondition(monitor.fieldId(field.element, context: "window A") == monitor.fieldId(field.element, context: "window A"))
    monitor.fieldResolver = { field }
    func key(_ code: UInt16, _ characters: String, _ flags: NSEvent.ModifierFlags = []) -> NSEvent {
      return NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags,
        timestamp: 0, windowNumber: 0, context: nil, characters: characters,
        charactersIgnoringModifiers: characters, isARepeat: false, keyCode: code)!
    }
    for _ in 0..<21 { monitor.handle(key(0, "a")) }
    precondition(monitor.drafts[field.id]?.keyCount == 21, "Every ordinary key must retain its counter increment")
    precondition(monitor.drafts[field.id]?.transcript == String(repeating: "a", count: 21))
    let draftId = monitor.drafts[field.id]!.id
    monitor.handle(key(123, ""))
    monitor.handle(key(6, "z", .command))
    monitor.handle(key(6, "z", [.command, .shift]))
    precondition(monitor.drafts[field.id]?.keyCount == 24)
    precondition(monitor.drafts[field.id]?.id == draftId)
    monitor.publishDraft(field, value: "unsent text")
    precondition(capturedNativeMessages.contains { $0["type"] as? String == "typed" && $0["text"] as? String == "unsent text" })
    monitor.handle(key(36, "\r"))
    monitor.publishDraft(field, value: "")
    precondition(monitor.drafts[field.id]?.completed == true)
    monitor.handle(key(0, "a"))
    precondition(monitor.drafts[field.id]?.id != draftId)
    precondition(monitor.drafts[field.id]?.keyCount == 1)

    var fallback = field
    fallback.keyboardOnly = true
    monitor.fieldResolver = { fallback }
    let before = capturedNativeMessages.filter { $0["type"] as? String == "typingKey" }.count
    monitor.handle(key(51, "\u{7f}"))
    monitor.handle(key(8, "c", .command))
    precondition(capturedNativeMessages.filter { $0["type"] as? String == "typingKey" }.count == before + 2)
    monitor.fieldResolver = { nil }
    let rejected = capturedNativeMessages.count
    monitor.handle(key(0, "a"))
    precondition(capturedNativeMessages.count == rejected)
    monitor.stop()
    captureSink = nil
    print("Native handle(): exact key counts, unsent text, navigation, undo/redo, separate drafts and keyboard fallback passed; no global monitors enabled.")
  }
}
