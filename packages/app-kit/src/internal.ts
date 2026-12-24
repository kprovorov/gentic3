import { useSyncExternalStore } from "react";

export const cx = (...names: ReadonlyArray<string | false | undefined>) =>
  names.filter(Boolean).join(" ");

/** The sandbox allows inline styles, not stylesheet files. */
export function addStyles(css: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
}

const subscribeToLocale = (onChange: () => void) => {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributeFilter: ["lang"] });
  return () => observer.disconnect();
};

/** The user's Gentic language, such as `pt-BR`. Pass it to `Intl` to format dates and numbers. */
export const useLocale = (): string =>
  useSyncExternalStore(
    subscribeToLocale,
    () => document.documentElement.lang || navigator.language,
  );
