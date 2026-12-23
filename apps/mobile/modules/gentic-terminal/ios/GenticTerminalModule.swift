import ExpoModulesCore

public class GenticTerminalModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GenticTerminalSurface")

    // Bumped when native hardware-keyboard handling changes; surfaced in the JS debug
    // logs so a stale native binary is distinguishable from a broken key pipeline.
    Constants([
      "hardwareKeyRevision": 4,
      "outputRevision": 1,
    ])

    View(GenticTerminalView.self) {
      AsyncFunction("writeOutput") { (view: GenticTerminalView, data: String, reset: Bool) in
        view.writeOutput(data, reset: reset)
      }

      AsyncFunction("resetInput") { (view: GenticTerminalView) in
        view.resetInputField()
      }

      Prop("terminalKey") { (view: GenticTerminalView, terminalKey: String) in
        view.terminalKey = terminalKey
      }

      Prop("initialBuffer") { (view: GenticTerminalView, initialBuffer: String) in
        view.initialBuffer = initialBuffer
      }

      Prop("fontSize") { (view: GenticTerminalView, fontSize: Double) in
        view.fontSize = CGFloat(fontSize)
      }

      Prop("fontFamily") { (view: GenticTerminalView, fontFamily: String) in
        view.fontFamily = fontFamily
      }

      Prop("focusRequest") { (view: GenticTerminalView, focusRequest: Double) in
        view.focusRequest = focusRequest
      }

      Prop("readOnly") { (view: GenticTerminalView, readOnly: Bool) in
        view.readOnly = readOnly
      }

      Prop("autoFocus") { (view: GenticTerminalView, autoFocus: Bool) in
        view.autoFocus = autoFocus
      }

      Prop("appearanceScheme") { (view: GenticTerminalView, appearanceScheme: String) in
        view.appearanceScheme = appearanceScheme
      }

      Prop("themeConfig") { (view: GenticTerminalView, themeConfig: String) in
        view.themeConfig = themeConfig
      }

      Prop("backgroundColor") { (view: GenticTerminalView, backgroundColor: String) in
        view.backgroundColorHex = backgroundColor
      }

      Prop("foregroundColor") { (view: GenticTerminalView, foregroundColor: String) in
        view.foregroundColorHex = foregroundColor
      }

      Prop("mutedForegroundColor") { (view: GenticTerminalView, mutedForegroundColor: String) in
        view.mutedForegroundColorHex = mutedForegroundColor
      }

      Prop("captureRequest") { (view: GenticTerminalView, request: Double) in
        view.captureRequest = request
      }

      Prop("sharedGrid") { (view: GenticTerminalView, sharedGrid: [Int]) in
        view.sharedGrid = sharedGrid
      }
      Events("onInput", "onResize", "onCapture", "onPaste")

      OnViewDidUpdateProps { (view: GenticTerminalView) in
        view.applyPendingBuffer()
      }
    }
  }
}
