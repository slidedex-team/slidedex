(() => {
  const bar = document.querySelector(".filters");
  if (!bar) return;
  const container = document.getElementById(bar.dataset.list);
  const rows = [...container.querySelectorAll("[data-q]")];
  const empty = document.querySelector(".empty");
  const params = new URLSearchParams(location.search);
  for (const field of bar.querySelectorAll("input, select")) {
    const value = params.get(field.name);
    if (value === null) continue;
    if (field.type === "checkbox") field.checked = value === "1";
    else field.value = value;
  }
  const normalize = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  function apply() {
    const filters = {};
    const query = new URLSearchParams();
    for (const field of bar.querySelectorAll("input, select")) {
      const value = field.type === "checkbox" ? (field.checked ? "1" : "") : field.value;
      if (value) query.set(field.name, value);
      if (field.name !== "q" && value) filters[field.name] = value;
    }
    const needle = normalize(query.get("q") ?? "").replace(/^#0*/, "");
    let shown = 0;
    for (const row of rows) {
      let ok = !needle || normalize(row.dataset.q).includes(needle);
      for (const [key, value] of Object.entries(filters)) if (ok && !(row.dataset[key] ?? "").split(" ").includes(value)) ok = false;
      row.hidden = !ok;
      if (ok) shown++;
    }
    if (empty) empty.hidden = shown > 0;
    const search = query.toString();
    history.replaceState(null, "", search ? "?" + search : location.pathname);
  }
  bar.addEventListener("input", apply);
  bar.addEventListener("change", apply);
  apply();
})();
