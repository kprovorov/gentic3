// An ordinary app beside the hostile one: renders with the libraries Gentic ships, then says so to
// the top page.
import { BarChart } from "gentic/charts";
import { Page, useLocale } from "gentic/ui";
import { useEffect } from "react";
import { jsx } from "react/jsx-runtime";

export default function Benign() {
  const locale = useLocale();
  useEffect(() => {
    const observer = new MutationObserver(() => {
      if (document.querySelector(".ct-bar") === null) return;
      observer.disconnect();
      parent.parent.postMessage({ probe: "benign", rendered: locale }, "*");
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [locale]);
  return jsx(Page, {
    title: "Benign app",
    children: jsx(BarChart, {
      label: "Spent",
      data: [{ day: "Mon", spent: 3 }],
      x: "day",
      y: "spent",
    }),
  });
}
