import Foundation
import ApplicationServices

var activeTyping: TypingMonitor?
var activeAppText: AppTextMonitor?

@_cdecl("trace_capture_stop")
public func traceCaptureStop() {
  activeTyping?.stop(); activeTyping = nil
  activeAppText?.stop(); activeAppText = nil
  captureSink = nil
}

@_cdecl("trace_capture_start")
public func traceCaptureStart(_ typing: Int32, _ appText: Int32, _ sink: @escaping TraceCaptureCallback, _ conversationSources: UnsafePointer<CChar>?) {
  traceCaptureStop()
  captureSink = sink
  emitPayload(["type": "captureStatus", "accessibility": AXIsProcessTrusted(), "inProcess": true, "processBundleId": Bundle.main.bundleIdentifier ?? ""])
  if typing != 0 { let monitor = TypingMonitor(); activeTyping = monitor; monitor.start() }
  if appText != 0 {
    let json = conversationSources.map { String(cString: $0) } ?? ""
    let sources = (try? JSONDecoder().decode(ConversationSources.self, from: Data(json.utf8))) ?? ConversationSources()
    let monitor = AppTextMonitor(sources: sources)
    activeAppText = monitor
    activeTyping?.didPressReturn = { [weak monitor] in monitor?.sampleAfterReturn() }
    monitor.start()
  }
}
