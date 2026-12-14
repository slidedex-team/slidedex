(() => {
  const data = JSON.parse(document.getElementById("map-data").textContent);
  const viewport = document.getElementById("viewport");
  const stage = document.getElementById("stage");
  const img = document.getElementById("map-img");
  const panel = document.getElementById("panel");
  const crumbs = document.getElementById("crumbs");
  const jump = document.getElementById("jump");
  const KIND_LABELS = { person: "Pessoa", sign: "Placa ou objeto", door: "Entrada", item: "Item", pc: "Computador" };
  const LAYER_OF = { person: "person", sign: "sign", pc: "sign", door: "door", item: "item" };
  const METHOD_LABELS = { land: "No mato", water: "Na água (precisa de Surf)" };
  const METHOD_ICONS = { land: "sprout", water: "waves" };
  const iconTemplate = document.createElement("template");
  function icon(name) {
    iconTemplate.innerHTML = '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (data.icons[name] || "") + "</svg>";
    return iconTemplate.content.firstElementChild;
  }
  function head(iconName, kind, title, subtitle) {
    return el("div", { class: "p-head" }, el("span", { class: "p-ic " + kind }, icon(iconName)), el("div", {}, el("h2", {}, title), subtitle ? el("p", {}, subtitle) : null));
  }
  const kindOf = (marker) => (marker.shop ? "shop" : marker.kind);

  let view = null;
  let zoom = 2;
  let tx = 0;
  let ty = 0;
  let selected = null;
  const hidden = new Set();

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "class") node.className = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of children.flat()) if (child !== null && child !== undefined && child !== false) node.append(child instanceof Node ? child : String(child));
    return node;
  }

  function apply() {
    stage.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + zoom + ")";
    stage.style.setProperty("--inv", String(1 / zoom));
  }

  function limits() {
    const fit = Math.min(viewport.clientWidth / view.width, viewport.clientHeight / view.height);
    return { min: Math.min(fit, 1), max: 6 };
  }

  function clampPan() {
    const w = view.width * zoom;
    const h = view.height * zoom;
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    tx = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, tx));
    ty = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, ty));
  }

  function zoomAt(next, cx, cy) {
    const { min, max } = limits();
    next = Math.min(max, Math.max(min, next));
    const ix = (cx - tx) / zoom;
    const iy = (cy - ty) / zoom;
    zoom = next;
    tx = cx - ix * zoom;
    ty = cy - iy * zoom;
    clampPan();
    apply();
  }

  function centerOn(x, y) {
    tx = viewport.clientWidth / 2 - x * zoom;
    ty = viewport.clientHeight / 2 - y * zoom;
    clampPan();
    apply();
  }

  function areaAt(x, y) {
    return view.areas.find((area) => x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h);
  }

  function setUrl(local) {
    const url = local ? "?local=" + encodeURIComponent(local) : location.pathname;
    history.replaceState(null, "", url);
  }

  function renderCrumbs() {
    crumbs.replaceChildren();
    if (view.id === data.region) crumbs.append(el("span", {}, "Kanto"));
    else crumbs.append(el("button", { type: "button", onclick: () => leaveTo(view.id) }, "Kanto"), icon("chevron-right"), el("span", {}, view.label));
  }

  function leaveTo(fromId) {
    const exit = view.markers.find((marker) => marker.go && marker.go.view === data.region);
    if (exit) openView(data.region, { x: exit.go.x, y: exit.go.y, area: true });
    else openView(data.region);
  }

  function renderStage() {
    for (const node of [...stage.children]) if (node !== img) node.remove();
    for (const area of view.areas) {
      if (view.id !== data.region) continue;
      if (area.soon) stage.append(el("div", { class: "soon-veil", style: box(area) }, el("span", { style: "font-size:calc(12px*var(--inv))" }, area.label + ": em breve")));
      else stage.append(el("div", { class: "area-tag", style: "left:" + (area.x + 4) + "px;top:" + (area.y + 4) + "px;font-size:calc(12px*var(--inv));padding:calc(3px*var(--inv)) calc(6px*var(--inv))" }, area.label));
    }
    view.markers.forEach((marker, index) => {
      const button = el(
        "button",
        { type: "button", class: "mk " + kindOf(marker) + (marker.soon ? " soon" : ""), style: box(marker), title: marker.title, "aria-label": marker.title, "data-layer": LAYER_OF[marker.kind], "data-index": String(index) },
        el("span", { class: "pin" }, icon(marker.icon)),
      );
      button.hidden = hidden.has(LAYER_OF[marker.kind]);
      button.addEventListener("click", (event) => {
        if (moved) return;
        event.stopPropagation();
        selectMarker(marker);
      });
      stage.append(button);
    });
  }

  function box(rect) {
    return "left:" + rect.x + "px;top:" + rect.y + "px;width:" + rect.w + "px;height:" + rect.h + "px";
  }

  function openView(id, focus) {
    view = data.views[id];
    if (!view) return;
    selected = null;
    img.src = "/img/map/" + id + ".png";
    img.width = view.width;
    img.height = view.height;
    stage.style.width = view.width + "px";
    stage.style.height = view.height + "px";
    renderStage();
    renderCrumbs();
    const indoor = id !== data.region;
    const fit = Math.min(viewport.clientWidth / view.width, viewport.clientHeight / view.height);
    zoom = indoor ? Math.max(1, Math.min(5, fit * 0.92)) : Math.max(limits().min, Math.min(4, viewport.clientHeight / (16 * 20)));
    const target = focus || (indoor ? { x: view.width / 2, y: view.height / 2 } : centerOf(view.areas.find((area) => area.map === "MAP_PALLET_TOWN")));
    centerOn(target.x, target.y);
    const area = focus && focus.area ? areaAt(focus.x, focus.y) : indoor ? view.areas[0] : focus ? areaAt(focus.x, focus.y) : view.areas.find((entry) => entry.map === "MAP_PALLET_TOWN");
    if (focus && focus.flash) flashAt(focus.x, focus.y);
    if (area) showArea(area, true);
    setUrl(indoor ? id : area && area.map !== "MAP_PALLET_TOWN" ? area.map : "");
    jump.value = indoor ? id : area ? "a:" + area.map : "";
  }

  function centerOf(area) {
    return { x: area.x + area.w / 2, y: area.y + area.h / 2 };
  }

  function flashAt(x, y) {
    const index = view.markers.findIndex((marker) => x >= marker.x && x < marker.x + marker.w + 16 && y >= marker.y - 16 && y < marker.y + marker.h + 16);
    const node = stage.querySelector('[data-index="' + index + '"]');
    if (node) {
      node.classList.remove("flash");
      void node.offsetWidth;
      node.classList.add("flash");
    }
  }

  function markSelected() {
    for (const node of stage.querySelectorAll(".mk.on")) node.classList.remove("on");
    if (!selected) return;
    const node = stage.querySelector('[data-index="' + view.markers.indexOf(selected) + '"]');
    if (node) node.classList.add("on");
  }

  function selectMarker(marker) {
    selected = marker;
    markSelected();
    const parts = [head(marker.icon, kindOf(marker), marker.title, marker.shop ? "Loja" : marker.soon ? "Em breve" : KIND_LABELS[marker.kind] || "")];
    if (marker.lines.length) {
      parts.push(el("h3", {}, icon(marker.kind === "sign" ? "scroll-text" : "message-square-quote"), marker.kind === "sign" ? "O que está escrito" : "O que diz"));
      parts.push(el("ul", { class: "say" + (marker.kind === "sign" ? " sign" : "") }, marker.lines.map((line) => el("li", {}, line))));
    }
    if (marker.shop) {
      parts.push(el("h3", {}, icon("store"), "À venda"));
      parts.push(el("div", { class: "shop" }, marker.shop.map((entry) => el("a", { href: "/itens/" + entry.name }, el("img", { src: "/img/item/" + entry.name + ".png", width: 24, height: 24, alt: "" }), el("span", {}, entry.label), el("span", { class: "price" }, icon("coins"), el("span", {}, "₽" + entry.price.toLocaleString("pt-BR")))))));
    }
    if (marker.item) parts.push(el("div", { class: "shop" }, el("a", { href: "/itens/" + marker.item.name }, el("img", { src: "/img/item/" + marker.item.name + ".png", width: 24, height: 24, alt: "" }), el("span", {}, marker.item.label), el("span", { class: "price" }, el("span", {}, "Ver item"), icon("arrow-right")))));
    if (marker.go) {
      const target = data.views[marker.go.view];
      const label = marker.go.view === data.region ? "Sair para o mapa" : "Ver " + target.label + " por dentro";
      parts.push(el("p", {}, el("button", { type: "button", class: "btn primary", onclick: () => openView(marker.go.view, { x: marker.go.x, y: marker.go.y, flash: true, area: marker.go.view === data.region }) }, icon(marker.go.view === data.region ? "map" : "door-open"), el("span", {}, label))));
    }
    const area = areaAt(marker.x + 1, marker.y + 1);
    if (area && view.id === data.region) parts.push(el("p", {}, el("button", { type: "button", class: "linkish", onclick: () => showArea(area) }, icon("map-pin"), area.label)));
    panel.replaceChildren(...parts);
    panel.scrollTop = 0;
  }

  function showArea(area, quiet) {
    if (!quiet) {
      selected = null;
      markSelected();
    }
    const parts = [head(area.indoor ? "house" : "map", "area", area.label, area.soon ? "Ainda não está no jogo" : area.indoor ? "Lugar fechado" : "Cidade ou rota")];
    if (area.soon) {
      parts.push(el("p", {}, "Por enquanto a aventura do SlideDex vai de Pallet Town até Viridian City. Este lugar aparece no mapa só como paisagem."));
      panel.replaceChildren(...parts);
      return;
    }
    for (const table of area.encounters) {
      parts.push(el("h3", {}, icon(METHOD_ICONS[table.method] || "sprout"), METHOD_LABELS[table.method] || table.method));
      parts.push(
        el(
          "table",
          {},
          el("thead", {}, el("tr", {}, el("th", {}, "Pokémon"), el("th", {}, "Nível"), el("th", {}, "Chance"))),
          el(
            "tbody",
            {},
            table.rows.map((row) =>
              el(
                "tr",
                {},
                el("td", {}, el("a", { href: "/pokedex/" + row.name }, el("img", { src: "/img/pokemon/" + row.name + "/icon.png", alt: "", width: 32, height: 32 }), row.label)),
                el("td", {}, row.min === row.max ? String(row.min) : row.min + "–" + row.max),
                el("td", {}, row.chance + "%"),
              ),
            ),
          ),
        ),
      );
    }
    if (!area.encounters.length && !area.indoor) parts.push(el("p", { class: "muted" }, "Nenhum Pokémon selvagem aparece aqui."));
    if (area.places.length) {
      parts.push(el("h3", {}, icon("door-open"), "Lugares"));
      parts.push(el("div", { class: "places" }, area.places.map((place) => el("button", { type: "button", onclick: () => openView(place.view) }, icon("house"), place.label))));
    }
    const inside = view.markers.filter((marker) => marker.kind !== "door" && marker.x >= area.x && marker.x < area.x + area.w && marker.y >= area.y && marker.y < area.y + area.h);
    if (inside.length) {
      parts.push(el("h3", {}, icon("map-pin"), "Aqui tem"));
      parts.push(
        el(
          "div",
          { class: "places" },
          inside.map((marker) =>
            el("button", { type: "button", onclick: () => { centerOn(marker.x + 8, marker.y + 8); selectMarker(marker); } }, icon(marker.icon), marker.title),
          ),
        ),
      );
    }
    parts.push(el("p", { class: "hint" }, icon("info"), el("span", {}, "Clique nas pessoas, placas e portas para ver o que cada uma diz. Arraste para mover o mapa e use a roda do mouse ou os botões para o zoom.")));
    panel.replaceChildren(...parts);
    panel.scrollTop = 0;
  }

  function fillJump() {
    const region = data.views[data.region];
    const towns = el("optgroup", { label: "Cidades e rotas" }, region.areas.filter((area) => !area.soon).map((area) => el("option", { value: "a:" + area.map }, area.label)));
    const places = el("optgroup", { label: "Lugares" }, Object.values(data.views).filter((entry) => entry.id !== data.region).map((entry) => el("option", { value: entry.id }, entry.label)));
    jump.replaceChildren(el("option", { value: "" }, "Ir para…"), towns, places);
    jump.addEventListener("change", () => {
      const value = jump.value;
      if (!value) return;
      if (value.startsWith("a:")) {
        const area = region.areas.find((entry) => entry.map === value.slice(2));
        if (view.id !== data.region) openView(data.region, centerOf(area));
        else centerOn(...Object.values(centerOf(area)));
        showArea(area);
        setUrl(area.map);
      } else openView(value);
    });
  }

  // arrastar, pinça e roda do mouse
  const pointers = new Map();
  let moved = false;
  let start = null;
  let pinch = null;
  viewport.addEventListener("pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      moved = false;
      start = { x: event.clientX, y: event.clientY, tx, ty };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const rect = viewport.getBoundingClientRect();
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      moved = true;
      zoomAt(pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance), (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      return;
    }
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) {
      moved = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add("dragging");
    }
    tx = start.tx + dx;
    ty = start.ty + dy;
    clampPan();
    apply();
  });
  const end = (event) => {
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      start = null;
      viewport.classList.remove("dragging");
      setTimeout(() => (moved = false), 0);
    }
  };
  viewport.addEventListener("pointerup", end);
  viewport.addEventListener("pointercancel", end);
  viewport.addEventListener("click", (event) => {
    if (moved || event.target.closest(".mk")) return;
    const rect = viewport.getBoundingClientRect();
    const x = (event.clientX - rect.left - tx) / zoom;
    const y = (event.clientY - rect.top - ty) / zoom;
    const area = areaAt(x, y);
    if (area) {
      showArea(area);
      if (view.id === data.region && !area.soon) setUrl(area.map);
    }
  });
  viewport.addEventListener("wheel", (event) => {
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    zoomAt(zoom * Math.pow(1.0018, -event.deltaY), event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  document.getElementById("zoom-in").addEventListener("click", () => zoomAt(zoom * 1.4, viewport.clientWidth / 2, viewport.clientHeight / 2));
  document.getElementById("zoom-out").addEventListener("click", () => zoomAt(zoom / 1.4, viewport.clientWidth / 2, viewport.clientHeight / 2));
  window.addEventListener("resize", () => { clampPan(); apply(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && selected) {
      const area = areaAt(selected.x + 1, selected.y + 1);
      if (area) showArea(area);
    }
  });
  for (const box of document.querySelectorAll("#layers input")) {
    box.addEventListener("change", () => {
      if (box.checked) hidden.delete(box.dataset.kind);
      else hidden.add(box.dataset.kind);
      for (const node of stage.querySelectorAll(".mk")) node.hidden = hidden.has(node.dataset.layer);
    });
  }

  fillJump();
  const local = new URLSearchParams(location.search).get("local");
  if (local && data.views[local] && local !== data.region) openView(local);
  else {
    const area = local && data.views[data.region].areas.find((entry) => entry.map === local);
    openView(data.region, area ? { ...centerOf(area), area: true } : undefined);
  }
})();
