import AppKit
import CoreGraphics
import Foundation
import ApplicationServices
import Carbon

private let browserAppNames: Set<String> = [
  "Google Chrome", "Chromium", "Brave Browser", "Microsoft Edge", "Safari",
  "Arc", "Firefox", "Opera", "Vivaldi", "Dia", "Orion"
]

public typealias TraceCaptureCallback = @convention(c) (UnsafePointer<CChar>?) -> Void
var captureSink: TraceCaptureCallback?

func emitPayload(_ payload: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: payload),
        let line = String(data: data, encoding: .utf8) else { return }
  if let sink = captureSink { line.withCString { sink($0) } }
  else { print(line); fflush(stdout) }
}

func currentFrontmost() -> (appName: String, windowTitle: String, bundleId: String, pid: pid_t) {
  let front = NSWorkspace.shared.frontmostApplication
  let appName = front?.localizedName ?? ""
  let bundleId = front?.bundleIdentifier ?? ""
  let pid = front?.processIdentifier ?? 0
  var windowTitle = ""

  if pid != 0,
     let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] {
    for entry in list {
      let owner = entry[kCGWindowOwnerPID as String] as? pid_t ?? -1
      let layer = entry[kCGWindowLayer as String] as? Int ?? 999
      if owner == pid && layer == 0 {
        windowTitle = entry[kCGWindowName as String] as? String ?? ""
        if !windowTitle.isEmpty { break }
      }
    }
  }
  if pid != 0 && windowTitle.isEmpty {
    let element = AXUIElementCreateApplication(pid)
    var window: CFTypeRef?
    if AXUIElementCopyAttributeValue(element, kAXFocusedWindowAttribute as CFString, &window) == .success,
       let window = window, CFGetTypeID(window) == AXUIElementGetTypeID() {
      var title: CFTypeRef?
      if AXUIElementCopyAttributeValue(window as! AXUIElement, kAXTitleAttribute as CFString, &title) == .success {
        windowTitle = title as? String ?? ""
      }
    }
  }
  return (appName, windowTitle, bundleId, pid)
}

func emitJson(type: String, changeCount: Int, appName: String, windowTitle: String, text: String, hasImage: Bool) {
  let payload: [String: Any] = [
    "type": type,
    "changeCount": changeCount,
    "appName": appName,
    "windowTitle": windowTitle,
    "text": text,
    "hasImage": hasImage,
    "atMs": Int64(Date().timeIntervalSince1970 * 1000)
  ]
  emitPayload(payload)
}



func axSelectionLocation(_ value: CFTypeRef?, maxLength: Int) -> Int? {
  guard let value = value, CFGetTypeID(value) == AXValueGetTypeID() else { return nil }
  let ax = value as! AXValue
  guard AXValueGetType(ax) == .cfRange else { return nil }
  var range = CFRange()
  guard AXValueGetValue(ax, .cfRange, &range), range.location >= 0,
        range.length >= 0, range.location <= maxLength,
        range.length <= maxLength - range.location else { return nil }
  return range.location
}

struct FocusedTextField {
  let element: AXUIElement
  let id: String
  let appName: String
  let title: String
  let pid: pid_t
  var keyboardOnly = false
}

func captureWindowScope(pid: pid_t, window: CFTypeRef?, fallbackTitle: String) -> String {
  if let window = window, CFGetTypeID(window) == AXUIElementGetTypeID() { return "\(pid)|window-\(CFHash(window))" }
  return "\(pid)|\(fallbackTitle)"
}



struct TypingDraft {
  let id = UUID().uuidString
  let baseText: String?
  var text = ""
  var transcript = ""
  var keyCount = 0
  var publishedKeyCount = 0
  var hasInput = false
  var hasPublished = false
  var completed = false

  mutating func observe(_ value: String, preserveIfCleared: Bool) -> Bool {
    guard !completed else { return false }
    if preserveIfCleared && value.isEmpty && text.isEmpty && !transcript.isEmpty {
      text = transcript; hasPublished = true
    }
    if preserveIfCleared && value.isEmpty && !text.isEmpty {
      completed = true
      return true
    }
    guard !hasPublished || value != text else { return false }
    text = value; hasPublished = true
    return true
  }
}

final class TypingMonitor {

  var fieldResolver: (() -> FocusedTextField?)?
  var didPressReturn: (() -> Void)?
  var token: Any?
  var localToken: Any?
  var timer: Timer?
  var fieldTimer: Timer?
  var references: [(AXUIElement, String, String)] = []
  var fieldValues: [String: String] = [:]
  var unavailableFields = Set<String>()
  var drafts: [String: TypingDraft] = [:]
  var commitHints: [String: Date] = [:]
  var readVersions: [String: Int] = [:]
  var activeField: FocusedTextField?
  var lastStatus = ""
  var contextApp = ""
  var lastContextApp = ""
  var receivedEvents = 0
  var recordedEvents = 0
  var enhancedPid: pid_t = 0
  var epoch = 0

  func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
  }

  func fieldValue(_ element: AXUIElement) -> String? {
    if let value = attribute(element, kAXValueAttribute) as? String {
      if let placeholder = attribute(element, kAXPlaceholderValueAttribute) as? String,
         !placeholder.isEmpty, value == placeholder { return "" }
      return value.utf16.count <= 32768 ? value : nil
    }
    guard let count = attribute(element, kAXNumberOfCharactersAttribute) as? Int,
          count >= 0, count <= 32768 else { return nil }
    var range = CFRange(location: 0, length: count)
    guard let parameter = AXValueCreate(.cfRange, &range) else { return nil }
    var value: CFTypeRef?
    guard AXUIElementCopyParameterizedAttributeValue(element, kAXStringForRangeParameterizedAttribute as CFString, parameter, &value) == .success else { return nil }
    return value as? String
  }

  func fieldId(_ element: AXUIElement, context: String = "") -> String {
    if let existing = references.first(where: { CFEqual($0.0, element) && $0.2 == context }) { return existing.1 }
    let id = UUID().uuidString
    references.append((element, id, context))
    if references.count > 32 {
      let removedId = references.removeFirst().1
      fieldValues.removeValue(forKey: removedId)
      unavailableFields.remove(removedId)
      drafts.removeValue(forKey: removedId)
      commitHints.removeValue(forKey: removedId)
      readVersions.removeValue(forKey: removedId)
    }
    return id
  }

  func focusedField() -> FocusedTextField? {
    if let fieldResolver = fieldResolver { return fieldResolver() }
    guard AXIsProcessTrusted() else { status("permission"); return nil }
    guard !IsSecureEventInputEnabled() else { status("private"); return nil }
    let info = currentFrontmost()
    contextApp = info.appName
    let blocked = "(?i)whatsapp|1password|bitwarden|keychain|keepass|passwords|sign[ _-]?in|sign[ _-]?up|log[ _-]?in|password|authentication|two.factor|\\b(otp|2fa|sso)\\b"
    guard (info.appName + " " + info.windowTitle).range(of: blocked, options: .regularExpression) == nil else {
      status("private"); return nil
    }
    let app = AXUIElementCreateApplication(info.pid)
    let scope = captureWindowScope(pid: info.pid, window: attribute(app, kAXFocusedWindowAttribute), fallbackTitle: info.windowTitle)
    AXUIElementSetMessagingTimeout(app, 0.1)
    if enhancedPid != info.pid {
      enhancedPid = info.pid
      AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
      AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
      if let window = attribute(app, kAXFocusedWindowAttribute), CFGetTypeID(window) == AXUIElementGetTypeID() {
        AXUIElementSetAttributeValue(window as! AXUIElement, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
      }
    }
    guard let focused = attribute(app, kAXFocusedUIElementAttribute),
          CFGetTypeID(focused) == AXUIElementGetTypeID() else { status("unsupported"); return nil }
    var candidate: CFTypeRef? = focused
    var editableElement: AXUIElement?
    for _ in 0..<8 {
      guard let node = candidate, CFGetTypeID(node) == AXUIElementGetTypeID() else { break }
      let element = node as! AXUIElement
      let role = attribute(element, kAXRoleAttribute) as? String ?? ""
      if (attribute(element, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole {
        status("private"); return nil
      }
      if ["AXWebArea", "AXWindow", "AXApplication", "AXToolbar"].contains(role) { break }
      let textRole = [kAXTextFieldRole, kAXTextAreaRole, kAXComboBoxRole].contains(role)
      let selectableText = attribute(element, kAXSelectedTextRangeAttribute) != nil &&
        (attribute(element, kAXNumberOfCharactersAttribute) as? Int != nil || fieldValue(element) != nil)
      if textRole || selectableText { editableElement = element; break }
      candidate = attribute(element, kAXParentAttribute)
    }
    guard let element = editableElement else {


      status("keyboard")
      let element = focused as! AXUIElement
      return FocusedTextField(element: element, id: fieldId(element, context: scope), appName: info.appName,
        title: info.windowTitle, pid: info.pid, keyboardOnly: true)
    }
    status("ready")
    return FocusedTextField(element: element, id: fieldId(element, context: scope), appName: info.appName, title: info.windowTitle, pid: info.pid)
  }

  func isPageInput(_ element: AXUIElement) -> Bool {
    var current: CFTypeRef? = element
    for _ in 0..<36 {
      guard let node = current, CFGetTypeID(node) == AXUIElementGetTypeID() else { return false }
      let parent = node as! AXUIElement
      switch attribute(parent, kAXRoleAttribute) as? String {
      case "AXWebArea": return true
      case "AXToolbar", "AXWindow", "AXApplication": return false
      default: current = attribute(parent, kAXParentAttribute)
      }
    }
    return false
  }

  func status(_ state: String, force: Bool = false) {
    guard force || state != lastStatus || contextApp != lastContextApp else { return }
    lastStatus = state
    lastContextApp = contextApp
    emitPayload(["type": "typingStatus", "state": state,
      "accessibility": AXIsProcessTrusted(), "inputMonitoring": CGPreflightListenEventAccess(),
      "receivedEvents": receivedEvents, "recordedEvents": recordedEvents,
      "processBundleId": Bundle.main.bundleIdentifier ?? "", "inProcess": captureSink != nil,
      "appName": contextApp])
  }

  func reset() { drafts.removeAll(); commitHints.removeAll(); readVersions.removeAll(); activeField = nil }

  func start() {
    checkPermission()
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
      guard let self = self else { return }
      self.checkPermission(); self.status(self.lastStatus, force: true)
    }
    fieldTimer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in self?.pollField() }
  }

  func stop() {
    epoch += 1
    timer?.invalidate(); timer = nil
    fieldTimer?.invalidate(); fieldTimer = nil
    if let token = token { NSEvent.removeMonitor(token); self.token = nil }
    if let localToken = localToken { NSEvent.removeMonitor(localToken); self.localToken = nil }
    reset(); references.removeAll(); fieldValues.removeAll(); unavailableFields.removeAll()
  }

  func checkPermission() {
    guard AXIsProcessTrusted() else {
      if let token = token { NSEvent.removeMonitor(token); self.token = nil }
      if let localToken = localToken { NSEvent.removeMonitor(localToken); self.localToken = nil }
      reset(); status("permission"); return
    }


    if token == nil {
      token = NSEvent.addGlobalMonitorForEvents(matching: [.keyDown, .leftMouseDown, .rightMouseDown]) { [weak self] event in
        if event.type == .keyDown { self?.handle(event) } else { self?.handleClick() }
      }
      localToken = NSEvent.addLocalMonitorForEvents(matching: [.keyDown, .leftMouseDown, .rightMouseDown]) { [weak self] event in
        if event.type == .keyDown { self?.handle(event) } else { self?.handleClick() }
        return event
      }
      status(token == nil ? "unavailable" : "ready")
    }
  }

  func publishField(_ field: FocusedTextField, _ value: String) {
    guard fieldValues[field.id] != value else { return }
    unavailableFields.remove(field.id)
    fieldValues[field.id] = value
    emitPayload(["type": "fieldText", "fieldId": field.id, "text": value,
      "appName": field.appName, "windowTitle": field.title])
  }

  func pollField() {
    guard let field = focusedField() else { return }
    guard !field.keyboardOnly else { return }
    guard let value = fieldValue(field.element) else {
      if unavailableFields.insert(field.id).inserted { emitPayload(["type": "fieldUnavailable", "fieldId": field.id]) }
      return
    }
    publishDraft(field, value: value)
    if drafts[field.id]?.completed != true { publishField(field, value) }
  }

  func publishDraft(_ field: FocusedTextField, value: String?, expectedId: String? = nil) {
    guard var draft = drafts[field.id], draft.hasInput, !draft.completed,
          expectedId == nil || expectedId == draft.id else { return }
    let preserve = (commitHints[field.id] ?? .distantPast) > Date()
    let display = value ?? draft.transcript
    let transcriptFallback = preserve && display.isEmpty && draft.text.isEmpty && !draft.transcript.isEmpty
    let changed = draft.observe(display, preserveIfCleared: preserve)
    guard changed || draft.keyCount != draft.publishedKeyCount else { return }
    draft.publishedKeyCount = draft.keyCount
    drafts[field.id] = draft
    var payload: [String: Any] = ["type": "typed", "id": draft.id, "draftId": draft.id,
      "fieldId": field.id, "text": draft.text, "typedText": draft.transcript,
      "fullField": value != nil && !transcriptFallback, "appName": field.appName, "windowTitle": field.title,
      "keyCount": draft.keyCount, "preserveOnClear": draft.completed,
      "atMs": Int64(Date().timeIntervalSince1970 * 1000)]
    if let base = draft.baseText { payload["baseText"] = base }
    emitPayload(payload)
    if draft.completed {
      fieldValues[field.id] = ""
      emitPayload(["type": "fieldReset", "fieldId": field.id])
    }
  }

  func scheduleRead(_ field: FocusedTextField, draftId: String) {
    guard !field.keyboardOnly else { return }
    let currentEpoch = epoch
    let version = (readVersions[field.id] ?? 0) + 1
    readVersions[field.id] = version
    for delay in [0.03, 0.12, 0.35, 0.8] {
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self = self, self.epoch == currentEpoch,
              self.readVersions[field.id] == version,
              self.drafts[field.id]?.id == draftId,
              AXIsProcessTrusted(), !IsSecureEventInputEnabled() else { return }
        if let active = self.focusedField(), active.id == field.id {
          let value = self.fieldValue(active.element)
          self.publishDraft(active, value: value, expectedId: draftId)
          if let value = value, self.drafts[field.id]?.completed != true { self.publishField(active, value) }
        } else if currentFrontmost().pid == field.pid,
                  self.fieldValue(field.element) == "",
                  (self.commitHints[field.id] ?? .distantPast) > Date() {


          self.publishDraft(field, value: "", expectedId: draftId)
        }
      }
    }
  }

  func handleClick() {
    guard let field = activeField, let draft = drafts[field.id],
          draft.hasInput, !draft.completed else { return }
    commitHints[field.id] = Date().addingTimeInterval(1)
    scheduleRead(field, draftId: draft.id)
  }

  func observePaste(_ field: FocusedTextField) {
    let clipboard = NSPasteboard.general
    guard let raw = clipboard.string(forType: .string), !raw.isEmpty else { return }
    let changeCount = clipboard.changeCount
    let pasted = raw.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    let pasteId = UUID().uuidString
    emitPayload(["type": "paste", "id": pasteId, "appName": field.appName,
      "windowTitle": field.title, "text": pasted, "changeCount": changeCount])
    guard !field.keyboardOnly else { return }
    let currentEpoch = epoch

    for delay in [0.03, 0.12, 0.3] {
      DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
        guard let self = self, self.epoch == currentEpoch,
              let active = self.focusedField(), active.id == field.id,
              let value = self.fieldValue(active.element) else { return }
        let location = axSelectionLocation(self.attribute(active.element, kAXSelectedTextRangeAttribute), maxLength: value.utf16.count)
        var payload: [String: Any] = ["type": "fieldPaste", "id": pasteId, "fieldId": active.id,
          "text": value, "pastedText": pasted, "appName": field.appName, "windowTitle": field.title,
          "changeCount": changeCount]
        if let location = location { payload["selectionLocation"] = location }
        emitPayload(payload)
        self.publishField(active, value)
      }
    }
  }

  func beginKey(fieldId: String, baseline: String?) -> TypingDraft {
    if drafts[fieldId]?.completed != false {
      drafts[fieldId] = TypingDraft(baseText: baseline)
    }
    var draft = drafts[fieldId]!
    draft.keyCount += 1
    drafts[fieldId] = draft
    return draft
  }

  func handle(_ event: NSEvent) {
    receivedEvents += 1
    guard let field = focusedField() else { return }
    activeField = field
    let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
    var draft = beginKey(fieldId: field.id, baseline: field.keyboardOnly ? nil : fieldValues[field.id])
    let modifiers = [(NSEvent.ModifierFlags.command, "command"), (.control, "control"),
      (.option, "option"), (.shift, "shift")].compactMap { flags.contains($0.0) ? $0.1 : nil }
    emitPayload(["type": "typingKey", "id": UUID().uuidString, "draftId": draft.id,
      "fieldId": field.id, "keyCode": Int(event.keyCode), "key": String((event.characters ?? "").prefix(128)),
      "modifiers": modifiers, "repeat": event.isARepeat,
      "appName": field.appName, "windowTitle": field.title,
      "atMs": Int64(Date().timeIntervalSince1970 * 1000)])
    recordedEvents += 1


    if field.keyboardOnly { return }


    commitHints.removeValue(forKey: field.id)
    let isPasteKey = event.keyCode == 9 || event.charactersIgnoringModifiers?.lowercased() == "v"
    if flags.contains(.command) && !flags.contains(.control) && isPasteKey {
      drafts[field.id] = draft
      observePaste(field)
      scheduleRead(field, draftId: draft.id)
      return
    }
    let isReturn = [36, 76].contains(event.keyCode)
    let shortcut = event.charactersIgnoringModifiers?.lowercased() ?? ""
    let editShortcut = (flags.contains(.command) && ["x", "z"].contains(shortcut)) ||
      (flags.contains(.control) && ["h", "d", "k", "t", "w", "y"].contains(shortcut))
    let deletion = [51, 117].contains(event.keyCode)
    let navigation = [123, 124, 125, 126, 115, 119, 116, 121, 53].contains(event.keyCode)
    if isReturn && !flags.contains(.shift) {


      drafts[field.id] = draft
      commitHints[field.id] = Date().addingTimeInterval(1)
      publishDraft(field, value: fieldValue(field.element) ?? fieldValues[field.id])
      didPressReturn?()
    }

    draft = drafts[field.id] ?? draft
    if editShortcut || deletion || (!navigation && !flags.contains(.command) && !flags.contains(.control)) {
      draft.hasInput = true
      if event.keyCode == 51 { if !draft.transcript.isEmpty { draft.transcript.removeLast() } }
      else if !flags.contains(.command), !flags.contains(.control), let chars = event.characters {
        let printable = chars.unicodeScalars.filter { scalar in
          scalar.value == 9 || scalar.value == 10 || scalar.value == 13 ||
          (!CharacterSet.controlCharacters.contains(scalar) && !(0xF700...0xF8FF).contains(scalar.value))
        }
        draft.transcript += String(String.UnicodeScalarView(printable)).replacingOccurrences(of: "\r", with: "\n")
      }


      if draft.transcript.utf16.count > 32768 { draft.transcript = String(draft.transcript.suffix(16000)) }
    }
    drafts[field.id] = draft
    scheduleRead(field, draftId: draft.id)
  }
}

final class ClipboardMonitor: NSObject {
  let pb = NSPasteboard.general
  var lastChangeCount: Int = 0
  var pasteToken: Any?
  var lastPasteMs: Int64 = 0
  var wasVDown = false

  var cachedText: String = ""
  var cachedHasImage: Bool = false

  func start() {
    lastChangeCount = pb.changeCount
    snapshotCurrentPasteboard(emitCopy: false)

    pasteToken = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] event in
      let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
      if flags.contains(.command) && event.keyCode == 9 {
        self?.emitPaste()
      }
    }

    Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
      self?.tick()
    }
  }

  func tick() {
    let count = pb.changeCount
    if count != lastChangeCount {
      lastChangeCount = count
      snapshotCurrentPasteboard(emitCopy: true)
    }

    let flags = CGEventSource.flagsState(.combinedSessionState)
    let cmdDown = flags.contains(.maskCommand)
    let vDown = cmdDown && CGEventSource.keyState(.combinedSessionState, key: 9)
    if vDown && !wasVDown {
      emitPaste()
    }
    wasVDown = vDown
  }

  func snapshotCurrentPasteboard(emitCopy: Bool) {
    let info = currentFrontmost()
    var text = pb.string(forType: .string) ?? ""
    if text.isEmpty, let url = pb.string(forType: .URL) {
      text = url
    }
    if text.isEmpty,
       let fileUrl = pb.string(forType: .fileURL),
       let u = URL(string: fileUrl) {
      text = u.path
    }
    let imageTypes: [NSPasteboard.PasteboardType] = [.tiff, .png]
    let hasImage = pb.canReadItem(withDataConformingToTypes: imageTypes.map { $0.rawValue })

    cachedText = text
    cachedHasImage = hasImage

    if emitCopy && (!text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || hasImage) {
      emitJson(
        type: "copy",
        changeCount: lastChangeCount,
        appName: info.appName,
        windowTitle: info.windowTitle,
        text: text,
        hasImage: hasImage
      )
    }

  }

  func emitPaste() {
    let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
    if nowMs - lastPasteMs < 320 { return }
    lastPasteMs = nowMs

    if pb.changeCount != lastChangeCount {
      lastChangeCount = pb.changeCount

      snapshotCurrentPasteboard(emitCopy: false)
    }
    let info = currentFrontmost()
    emitJson(
      type: "paste",
      changeCount: lastChangeCount,
      appName: info.appName,
      windowTitle: info.windowTitle,
      text: cachedText,
      hasImage: cachedHasImage
    )
  }
}

struct ConversationSources: Decodable {
  var hosts: Set<String> = []
  var apps: Set<String> = []
}

final class AppTextMonitor {
  let sources: ConversationSources
  let reader = TypingMonitor()
  var lastText = ""
  var lastKey = ""
  var sequence = 0
  let instanceId = UUID().uuidString
  var state = "off"
  var timer: Timer?
  var pendingSample: DispatchWorkItem?

  init(sources: ConversationSources) { self.sources = sources }

  func emit(_ payload: [String: Any]) {
    emitPayload(payload)
  }

  func setState(_ value: String) {
    if state != value { state = value; emit(["type": "appTextStatus", "state": value, "accessibility": AXIsProcessTrusted()]) }
  }

  func start() {
    tick()
    timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in self?.tick() }
  }

  func stop() {
    timer?.invalidate(); timer = nil
    pendingSample?.cancel(); pendingSample = nil
  }

  func sampleAfterReturn() {
    pendingSample?.cancel()
    let sample = DispatchWorkItem { [weak self] in self?.tick() }
    pendingSample = sample
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: sample)
  }

  func visibleChildren(_ node: AXUIElement) -> [AXUIElement] {
    if let visible = reader.attribute(node, "AXVisibleChildren") as? [AXUIElement], !visible.isEmpty {
      return visible
    }
    return reader.attribute(node, kAXChildrenAttribute) as? [AXUIElement] ?? []
  }

  func webURL(_ node: AXUIElement) -> URL? {
    for name in [kAXURLAttribute, "AXDocument"] {
      let raw = reader.attribute(node, name)
      if let url = (raw as? URL) ?? (raw as? String).flatMap(URL.init(string:)),
         url.scheme != nil { return url }
    }
    return nil
  }

  func isPageWebArea(_ node: AXUIElement) -> Bool {
    let scheme = webURL(node)?.scheme
    return scheme != "chrome-extension" && scheme != "devtools" && scheme != "chrome"
  }



  func conversationTree(_ root: AXUIElement, _ started: Date) -> [[String: Any]] {
    var nodes = 0
    var textBudget = 48000
    var exhausted = false
    func read(_ element: AXUIElement, _ depth: Int) -> [String: Any]? {
      guard nodes < 1500, textBudget > 0, Date().timeIntervalSince(started) < 0.7 else {
        exhausted = true
        return nil
      }
      guard depth < 36 else { return nil }
      nodes += 1
      guard (reader.attribute(element, "AXHidden") as? Bool) != true else { return nil }
      let role = reader.attribute(element, kAXRoleAttribute) as? String ?? ""
      let subrole = reader.attribute(element, kAXSubroleAttribute) as? String ?? ""
      if subrole == kAXSecureTextFieldSubrole ||
         ["AXButton", "AXMenu", "AXMenuBar", "AXMenuItem", "AXToolbar",
          "AXTextField", "AXComboBox", "AXSearchField"].contains(role) ||
         subrole == "AXLandmarkNavigation" || (depth > 0 && role == "AXWebArea") { return nil }
      if role == kAXTextAreaRole {
        var editable: DarwinBoolean = false
        guard AXUIElementIsAttributeSettable(element, kAXValueAttribute as CFString, &editable) == .success,
              !editable.boolValue else { return nil }
      }
      let normalized: String
      switch role {
      case "AXArticle", "AXDocumentArticle": normalized = "article"
      case "AXHeading": normalized = "heading"
      case "AXGroup": normalized = subrole == "AXDocumentArticle" ? "article" : "group"
      case "AXListItem": normalized = "listitem"
      case "AXSection", "AXDocumentRegion": normalized = "section"
      default: normalized = "wrapper"
      }
      var result: [String: Any] = ["role": normalized]
      if normalized == "heading" || depth == 0 { result["key"] = "ax-\(CFHash(element))" }
      if role == kAXStaticTextRole || role == kAXTextAreaRole || normalized == "heading" {
        let value = [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute]
          .lazy.compactMap { self.reader.attribute(element, $0) as? String }
          .first { !$0.isEmpty } ?? ""
        let text = String(value.prefix(min(24000, textBudget))).trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty {
          textBudget -= text.count
          result["text"] = text
          return result
        }
      }
      if ["article", "group", "listitem", "section"].contains(normalized) {
        let title = reader.attribute(element, kAXTitleAttribute) as? String ?? ""
        let label = title.isEmpty ? reader.attribute(element, kAXDescriptionAttribute) as? String ?? "" : title
        if !label.isEmpty, label.count <= 80 { result["label"] = label }
        let domID = reader.attribute(element, "AXDOMIdentifier") as? String ?? ""
        result["key"] = domID.isEmpty || domID.count > 256 ? "ax-\(CFHash(element))" : "dom-\(domID)"
      }


      let children = (reader.attribute(element, kAXChildrenAttribute) as? [AXUIElement]) ?? visibleChildren(element)
      var parts: [[String: Any]] = []


      for child in children.reversed() {
        if let part = read(child, depth + 1) { parts.append(part) }
        if exhausted { break }
      }
      if parts.isEmpty { return nil }
      result["children"] = Array(parts.reversed())
      if exhausted { result["partial"] = true }
      return result
    }
    return read(root, 0).map { [$0] } ?? []
  }

  func activeWebArea(_ root: AXUIElement, app: AXUIElement, started: Date) -> AXUIElement? {


    var focused = reader.attribute(app, kAXFocusedUIElementAttribute)
    var webArea: AXUIElement?
    for _ in 0..<28 {
      guard Date().timeIntervalSince(started) < 0.18, let node = focused,
            CFGetTypeID(node) == AXUIElementGetTypeID() else { break }
      let element = node as! AXUIElement
      if reader.attribute(element, kAXRoleAttribute) as? String == "AXWebArea" {
        webArea = element
      }
      if CFEqual(element, root), let webArea = webArea, isPageWebArea(webArea) { return webArea }
      focused = reader.attribute(element, kAXParentAttribute)
    }
    var remaining = 140
    let searchStarted = Date()
    func find(_ node: AXUIElement, _ depth: Int) -> AXUIElement? {
      guard depth < 18, remaining > 0, Date().timeIntervalSince(searchStarted) < 0.18 else { return nil }
      remaining -= 1
      let role = reader.attribute(node, kAXRoleAttribute) as? String ?? ""
      if role == "AXWebArea" {
        return isPageWebArea(node) ? node : nil
      }
      if ["AXToolbar", "AXMenu", "AXButton"].contains(role) ||
          (reader.attribute(node, "AXHidden") as? Bool) == true { return nil }
      let children = visibleChildren(node)
      for child in children {
        if let area = find(child, depth + 1) { return area }
      }
      return nil
    }
    return find(root, 0)
  }

  func tick() {
    guard AXIsProcessTrusted() else { setState("permission"); return }
    guard !IsSecureEventInputEnabled() else { setState("private"); return }
    let info = currentFrontmost()

    guard info.bundleId != "research.trace.app", info.appName != "Trace" else { setState("self"); return }
    let blocked = "(?i)whatsapp|1password|bitwarden|keychain|keepass|sign[ _-]?in|sign[ _-]?up|log[ _-]?in|password|authentication|two.factor|\\b(otp|2fa|sso)\\b"
    guard (info.appName + " " + info.windowTitle).range(of: blocked, options: .regularExpression) == nil else {
      setState("private"); return
    }
    let pid = info.pid
    let app = AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app, 0.1)
    AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue)
    AXUIElementSetAttributeValue(app, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
    guard let windowRef = reader.attribute(app, kAXFocusedWindowAttribute),
          CFGetTypeID(windowRef) == AXUIElementGetTypeID() else { setState("unsupported"); return }
    let window = windowRef as! AXUIElement
    AXUIElementSetAttributeValue(window, "AXEnhancedUserInterface" as CFString, kCFBooleanTrue)
    let webArea = activeWebArea(window, app: app, started: Date())
    if browserAppNames.contains(info.appName), webArea == nil {
      setState("unsupported"); return
    }
    let document = webArea ?? window
    let url = webArea.flatMap(webURL)
    let webChat = url?.scheme == "https" && sources.hosts.contains(url?.host ?? "")
    let desktopChat = sources.apps.contains(info.bundleId) && (url == nil || url?.scheme == "file" || url?.scheme == "app")
    var conversation: [String: Any]?
    if webChat || desktopChat {
      let nodes = conversationTree(document, Date())
      if !nodes.isEmpty {
        let launchTime = NSRunningApplication(processIdentifier: pid)?.launchDate?.timeIntervalSince1970 ?? 0
        var snapshot: [String: Any] = ["scope": "\(pid)-\(launchTime)-\(CFHash(window))",
          "appId": info.bundleId, "appName": info.appName, "nodes": nodes]
        if webChat, let url = url {
          var page = URLComponents(url: url, resolvingAgainstBaseURL: false)
          page?.query = nil
          page?.fragment = nil
          snapshot["pageUrl"] = page?.url?.absoluteString
        }
        conversation = snapshot
      }
    }
    let started = Date()
    var nodes = 0
    var total = 0
    var seen = Set<String>()
    var parts: [String] = []
    func visit(_ element: AXUIElement, _ depth: Int) {
      guard depth < 22, nodes < 1200, total < 24000, Date().timeIntervalSince(started) < 0.5 else { return }
      nodes += 1
      if (reader.attribute(element, "AXHidden") as? Bool) == true { return }
      if (reader.attribute(element, kAXSubroleAttribute) as? String) == kAXSecureTextFieldSubrole { return }
      let role = reader.attribute(element, kAXRoleAttribute) as? String ?? ""
      if ["AXToolbar", "AXMenu", "AXMenuBar", "AXButton"].contains(role) ||
          (depth > 0 && role == "AXWebArea") { return }
      if [kAXStaticTextRole, kAXTextAreaRole, kAXTextFieldRole, "AXLayoutArea"].contains(role) {
        var value = [kAXValueAttribute, kAXTitleAttribute, kAXDescriptionAttribute]
          .lazy.compactMap { self.reader.attribute(element, $0) as? String }
          .first { !$0.isEmpty } ?? ""
        if value == reader.attribute(element, kAXPlaceholderValueAttribute) as? String { value = "" }
        if let range = reader.attribute(element, kAXVisibleCharacterRangeAttribute) {
          var visible: CFTypeRef?
          if AXUIElementCopyParameterizedAttributeValue(element, kAXStringForRangeParameterizedAttribute as CFString, range, &visible) == .success,
             let visible = visible as? String { value = visible }
        }
        let valueText = String(value.prefix(16000)).trimmingCharacters(in: .whitespacesAndNewlines)
        if !valueText.isEmpty, seen.insert(valueText).inserted {
          parts.append(valueText); total += valueText.count
          return
        }
      }
      let children = visibleChildren(element)
      for child in children { visit(child, depth + 1) }
    }
    visit(document, 0)
    let text = String(parts.joined(separator: "\n").prefix(24000))
    guard !text.isEmpty || conversation != nil else { setState("unsupported"); return }
    setState("ready")
    let key = info.bundleId + "|" + info.windowTitle
    guard conversation != nil || key != lastKey || text != lastText else { return }
    let previous = (key == lastKey) ? lastText : ""
    if key != lastKey { sequence += 1 }
    lastKey = key; lastText = text
    var payload: [String: Any] = ["type": "appText", "id": "observed-\(instanceId)-\(pid)-\(sequence)", "appName": info.appName,
      "windowTitle": info.windowTitle, "text": text, "atMs": Int64(Date().timeIntervalSince1970 * 1000)]
    if let url = url { payload["url"] = url.absoluteString }
    if let conversation = conversation { payload["conversation"] = conversation }
    if !previous.isEmpty, previous != text {
      payload["baseText"] = previous
    }
    emit(payload)
  }
}

