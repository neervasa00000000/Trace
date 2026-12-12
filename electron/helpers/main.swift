import AppKit
import Foundation
import ApplicationServices
let args = CommandLine.arguments
if args.contains("--watch") {
  let app = NSApplication.shared
  app.setActivationPolicy(.prohibited)
  let parentPid = getppid()
  Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in
    if getppid() != parentPid { exit(0) }
  }
  let monitor = ClipboardMonitor()
  monitor.start()
  withExtendedLifetime(monitor) { app.run() }
} else {
  let info = currentFrontmost()
  print(info.appName)
  print(info.windowTitle)
}
