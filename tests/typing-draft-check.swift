import Foundation

@main
struct TypingDraftCheck {
  static func main() {
    var draft = TypingDraft(baseText: "")
    let id = draft.id
    precondition(draft.observe("hello", preserveIfCleared: false))
    precondition(draft.observe("hello world", preserveIfCleared: false))
    precondition(draft.id == id)
    precondition(draft.observe("hello brave world", preserveIfCleared: false))
    precondition(draft.observe("hello world", preserveIfCleared: false))
    precondition(draft.observe("hello brave world", preserveIfCleared: false))
    precondition(draft.observe("hello brave world\n", preserveIfCleared: true))
    precondition(!draft.completed && draft.id == id)
    precondition(draft.observe("", preserveIfCleared: true))
    precondition(draft.completed && draft.text == "hello brave world\n")
    precondition(!draft.observe("late sample", preserveIfCleared: false))
    let next = TypingDraft(baseText: "")
    precondition(next.id != draft.id)

    var edit = TypingDraft(baseText: "previous text")
    precondition(edit.observe("previous text", preserveIfCleared: false))
    precondition(edit.observe("", preserveIfCleared: false))
    precondition(!edit.completed && edit.text.isEmpty)
    precondition(edit.observe("新しい文 🙂", preserveIfCleared: false))
    precondition(edit.text == "新しい文 🙂")

    var fastSend = TypingDraft(baseText: "")
    fastSend.transcript = "sent before the first delayed field sample"
    precondition(fastSend.observe("", preserveIfCleared: true))
    precondition(fastSend.completed && fastSend.text == fastSend.transcript)
    print("Typing drafts: edits, undo/redo, paragraph Return, send/clear, late samples, Unicode and fast Send passed.")
  }
}
