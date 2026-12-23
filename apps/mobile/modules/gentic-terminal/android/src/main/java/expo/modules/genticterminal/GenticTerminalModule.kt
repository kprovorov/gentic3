package expo.modules.genticterminal

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class GenticTerminalModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("GenticTerminalSurface")

    // Bumped when native hardware-keyboard handling changes; surfaced in the JS debug
    // logs so a stale native binary is distinguishable from a broken key pipeline.
    Constants(
      "hardwareKeyRevision" to 2,
      "outputRevision" to 1,
    )

    View(GenticTerminalView::class) {
      AsyncFunction("writeOutput") { view: GenticTerminalView, data: String, reset: Boolean ->
        view.writeOutput(data, reset)
      }

      // The Android input field already clears after every change.
      AsyncFunction("resetInput") { _: GenticTerminalView -> }

      Prop("terminalKey") { view: GenticTerminalView, terminalKey: String ->
        view.terminalKey = terminalKey
      }

      Prop("initialBuffer") { view: GenticTerminalView, initialBuffer: String ->
        view.initialBuffer = initialBuffer
      }

      Prop("fontSize") { view: GenticTerminalView, fontSize: Double ->
        view.fontSize = fontSize.toFloat()
      }

      Prop("fontFamily") { view: GenticTerminalView, fontFamily: String ->
        view.fontFamily = fontFamily
      }

      Prop("focusRequest") { view: GenticTerminalView, focusRequest: Double ->
        view.focusRequest = focusRequest
      }

      Prop("readOnly") { view: GenticTerminalView, readOnly: Boolean ->
        view.readOnly = readOnly
      }

      Prop("autoFocus") { view: GenticTerminalView, autoFocus: Boolean ->
        view.autoFocus = autoFocus
      }

      Prop("appearanceScheme") { view: GenticTerminalView, appearanceScheme: String ->
        view.appearanceScheme = appearanceScheme
      }

      Prop("themeConfig") { view: GenticTerminalView, themeConfig: String ->
        view.themeConfig = themeConfig
      }

      Prop("backgroundColor") { view: GenticTerminalView, backgroundColor: String ->
        view.backgroundColorHex = backgroundColor
      }

      Prop("foregroundColor") { view: GenticTerminalView, foregroundColor: String ->
        view.foregroundColorHex = foregroundColor
      }

      Prop("mutedForegroundColor") { view: GenticTerminalView, mutedForegroundColor: String ->
        view.mutedForegroundColorHex = mutedForegroundColor
      }

      Prop("captureRequest") { view: GenticTerminalView, request: Double ->
        view.captureRequest = request
      }

      Prop("sharedGrid") { view: GenticTerminalView, sharedGrid: List<Int> ->
        view.sharedGrid = sharedGrid
      }
      Events("onInput", "onResize", "onCapture")

      OnViewDidUpdateProps { view: GenticTerminalView ->
        view.applyPendingBuffer()
      }

      OnViewDestroys { view: GenticTerminalView ->
        view.cleanup()
      }
    }
  }
}
