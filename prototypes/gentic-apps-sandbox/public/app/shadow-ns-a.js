// Entry of an import cycle. shadow-ns-b.js is evaluated first, and there `window` is this
// module's namespace, which already exists and whose own `window` export is itself.
import "./shadow-ns-b.js";
export * as window from "./shadow-ns-a.js";
