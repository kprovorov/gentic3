// An ordinary app beside the hostile one: renders with React, then says so to the top page.
import { useEffect } from "react";
import { jsx } from "react/jsx-runtime";

export default function Benign() {
  useEffect(() => parent.parent.postMessage({ probe: "benign", rendered: true }, "*"), []);
  return jsx("p", { children: "Benign app" });
}
