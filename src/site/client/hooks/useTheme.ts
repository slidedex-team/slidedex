import { useCallback, useSyncExternalStore } from "react";
import { store } from "../dom.js";

/** O tema (claro ou escuro): o data-theme do <html>, que a casca já põe antes de pintar. Sem escolha, segue o sistema. */
export type Theme = "light" | "dark";

const watchers = new Set<() => void>();
const current = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

function apply(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#a82a18" : "#d83820");
  for (const watcher of watchers) watcher();
}

const system = matchMedia("(prefers-color-scheme: dark)");
system.addEventListener("change", (event) => {
  if (!store.get("tema")) apply(event.matches ? "dark" : "light");
});

export function useTheme(): { theme: Theme; toggle: () => void } {
  const theme = useSyncExternalStore((watcher) => {
    watchers.add(watcher);
    return () => watchers.delete(watcher);
  }, current);
  const toggle = useCallback(() => {
    const next = current() === "dark" ? "light" : "dark";
    store.set("tema", next);
    apply(next);
  }, []);
  return { theme, toggle };
}
