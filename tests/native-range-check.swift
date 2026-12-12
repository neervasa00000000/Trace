import Foundation
import ApplicationServices

@main
struct NativeRangeCheck {
  static func main() {
    precondition(axSelectionLocation("not a range" as CFString, maxLength: 5) == nil)
    var emojiRange = CFRange(location: 2, length: 0)
    precondition(axSelectionLocation(AXValueCreate(.cfRange, &emojiRange), maxLength: "🙂".utf16.count) == 2)
    var invalid = CFRange(location: 999999, length: 0)
    precondition(axSelectionLocation(AXValueCreate(.cfRange, &invalid), maxLength: 2) == nil)
    invalid = CFRange(location: -1, length: 0)
    precondition(axSelectionLocation(AXValueCreate(.cfRange, &invalid), maxLength: 2) == nil)
    invalid = CFRange(location: 1, length: 4)
    precondition(axSelectionLocation(AXValueCreate(.cfRange, &invalid), maxLength: 2) == nil)
    print("Native AX range type, bounds and UTF-16 checks passed.")
  }
}
