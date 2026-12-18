import { fold } from "../dom.js";

/** Golpes e Itens: a busca, os filtros (tipo, categoria, bolso, "no jogo") e o endereço com o que está escolhido. */
export function startList(): void {
  const bar = document.querySelector<HTMLElement>(".filters");
  if (!bar) return;
  const container = document.getElementById(bar.dataset.list ?? "");
  if (!container) return;
  const rows = [...container.querySelectorAll<HTMLElement>("[data-q]")];
  const groups = [...container.querySelectorAll<HTMLElement>("[data-group]")];
  const empty = document.querySelector<HTMLElement>(".empty");
  const fields = () => [...bar.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[name], select[name]")];
  const params = new URLSearchParams(location.search);
  for (const field of fields()) {
    const value = params.get(field.name);
    if (value === null) continue;
    if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = value === "1";
    else field.value = value;
  }
  const syncTabs = () => {
    for (const tabs of bar.querySelectorAll<HTMLElement>(".tabs[data-field]")) {
      const field = bar.querySelector<HTMLInputElement>('[name="' + tabs.dataset.field + '"]');
      for (const button of tabs.querySelectorAll<HTMLElement>("button")) button.setAttribute("aria-pressed", String(button.dataset.value === field?.value));
    }
  };
  for (const tabs of bar.querySelectorAll<HTMLElement>(".tabs[data-field]")) {
    tabs.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLElement>("button");
      const field = bar.querySelector<HTMLInputElement>('[name="' + tabs.dataset.field + '"]');
      if (!button || !field) return;
      field.value = button.dataset.value ?? "";
      apply();
    });
  }
  function apply(): void {
    const filters: Record<string, string> = {};
    const query = new URLSearchParams();
    for (const field of fields()) {
      const value = field instanceof HTMLInputElement && field.type === "checkbox" ? (field.checked ? "1" : "") : field.value;
      if (value) query.set(field.name, value);
      if (field.name !== "q" && value) filters[field.name] = value;
    }
    const needle = fold(query.get("q") ?? "").replace(/^#0*/, "");
    let shown = 0;
    for (const row of rows) {
      let ok = !needle || fold(row.dataset.q ?? "").includes(needle);
      for (const [key, value] of Object.entries(filters)) if (ok && !(row.dataset[key] ?? "").split(" ").includes(value)) ok = false;
      row.hidden = !ok;
      if (ok) shown++;
    }
    for (const group of groups) group.hidden = !group.querySelector("[data-q]:not([hidden])");
    if (empty) empty.hidden = shown > 0;
    syncTabs();
    const search = query.toString();
    history.replaceState(null, "", search ? "?" + search : location.pathname);
  }
  bar.addEventListener("input", apply);
  bar.addEventListener("change", apply);
  apply();
}
