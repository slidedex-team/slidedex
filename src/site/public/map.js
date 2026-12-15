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
  const METHOD_LABELS = { land: "No mato", cave: "Na caverna", water: "Na água (precisa de Surf)" };
  const METHOD_ICONS = { land: "sprout", cave: "footprints", water: "waves" };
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
  let tagZoom = 0;
  let tagTimer = 0;
  let tx = 0;
  let ty = 0;
  let selected = null;
  const hidden = new Set();
  const wantsMe = new URLSearchParams(location.search).get("eu") === "1";
  let me = null;
  let mine = true;
  const personal = () => Boolean(me && mine);
  let others = [];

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

  const dpr = () => window.devicePixelRatio || 1;
  // translate em pixels da tela de verdade (monitor com escala 125%/150% também fica alinhado)
  const devicePx = (value) => Math.round(value * dpr()) / dpr();

  /** animate: zoom pelos botões/roda desliza em vez de pular; arrastar e pinça seguem o dedo sem atraso */
  function apply(animate = false) {
    stage.style.transition = animate ? "transform 0.16s ease-out" : "none";
    stage.style.transform = "translate(" + devicePx(tx) + "px," + devicePx(ty) + "px) scale(" + zoom + ")";
    stage.style.setProperty("--inv", String(1 / zoom));
    if (zoom !== tagZoom) scheduleTags();
  }

  /** Etiquetas como as do bot: só com zoom suficiente e sem uma cobrir a outra (as de cima do mapa ganham). */
  function scheduleTags() {
    clearTimeout(tagTimer);
    tagTimer = setTimeout(layoutTags, 200);
  }
  function layoutTags() {
    tagZoom = zoom;
    const tags = [...stage.querySelectorAll(".mk-tag")];
    const big = zoom * 16 >= 26;
    stage.classList.toggle("tags", big);
    if (!big) return;
    for (const tag of tags) tag.classList.remove("off");
    const placed = [];
    const items = tags
      .map((tag) => ({ tag, box: tag.getBoundingClientRect() }))
      .filter((item) => item.box.width > 0)
      .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
    for (const item of items) {
      const hit = placed.some((other) => item.box.left < other.right + 2 && other.left < item.box.right + 2 && item.box.top < other.bottom + 1 && other.top < item.box.bottom + 1);
      if (hit) item.tag.classList.add("off");
      else placed.push(item.box);
    }
  }

  function limits() {
    const fit = Math.min(viewport.clientWidth / view.width, viewport.clientHeight / view.height);
    return { min: Math.min(fit, 1 / dpr()), max: 8 / dpr() };
  }

  function clampPan() {
    const w = view.width * zoom;
    const h = view.height * zoom;
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    tx = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, tx));
    ty = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, ty));
  }

  // Níveis em pixels da tela por pixel do mapa: inteiros ficam perfeitamente nítidos (a escala inicial é sempre um
  // deles); os intermediários deixam cada passo de no máximo ~1,3x para o zoom não pular demais. Abaixo de 1 vale o
  // tamanho que mostra o mapa inteiro.
  const DEVICE_LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8];
  function levels() {
    const { min, max } = limits();
    const list = DEVICE_LEVELS.map((level) => level / dpr()).filter((level) => level >= min - 1e-6 && level <= max + 1e-6);
    if (!list.some((level) => Math.abs(level - min) < 1e-6)) list.push(min);
    return list.sort((a, b) => a - b);
  }

  function snap(value) {
    return levels().reduce((best, level) => (Math.abs(Math.log(level / value)) < Math.abs(Math.log(best / value)) ? level : best));
  }

  function stepZoom(direction, cx, cy) {
    const list = levels();
    const next = direction > 0 ? list.find((level) => level > zoom + 1e-6) : [...list].reverse().find((level) => level < zoom - 1e-6);
    if (next !== undefined) zoomAt(next, cx, cy, true);
  }

  function zoomAt(next, cx, cy, animate = false) {
    const { min, max } = limits();
    next = Math.min(max, Math.max(min, next));
    const ix = (cx - tx) / zoom;
    const iy = (cy - ty) / zoom;
    zoom = next;
    tx = cx - ix * zoom;
    ty = cy - iy * zoom;
    clampPan();
    apply(animate);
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
    history.replaceState(null, "", url + (local && wantsMe ? "&eu=1" : !local && wantsMe ? "?eu=1" : ""));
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
      if (marker.gone) return;
      const now = personal() && me.agora[view.id] && me.agora[view.id][index];
      const later = !personal() && marker.hidden;
      const title = marker.title + (later ? " (aparece mais tarde)" : "");
      const button = el(
        "button",
        { type: "button", class: "mk " + kindOf(marker) + (marker.soon ? " soon" : "") + (later ? " later" : "") + (now && marker.info && marker.info.actions.length ? " live" : ""), style: box(marker), title, "aria-label": title, "data-layer": LAYER_OF[marker.kind], "data-index": String(index) },
        el("span", { class: "pin" }, icon(marker.icon)),
        marker.tag ? el("span", { class: "mk-tag" }, marker.tag) : null,
      );
      button.hidden = hidden.has(LAYER_OF[marker.kind]);
      button.addEventListener("click", (event) => {
        if (moved) return;
        event.stopPropagation();
        selectMarker(marker);
      });
      stage.append(button);
    });
    if (personal() && me.voce && me.voce.view === view.id) {
      const you = el("button", { type: "button", class: "mk you", style: box({ x: me.voce.x, y: me.voce.y, w: 16, h: 16 }), title: "Você está aqui", "aria-label": "Você está aqui" }, el("span", { class: "pin" }, icon("navigation")));
      you.addEventListener("click", (event) => {
        if (moved) return;
        event.stopPropagation();
        showMe();
      });
      stage.append(you);
    }
    renderPlayers();
    tagZoom = 0;
    scheduleTags();
  }

  /** Os outros jogadores do bot onde estão agora; o nome só vem para quem divide um servidor do Discord com eles. */
  function renderPlayers() {
    for (const node of stage.querySelectorAll(".pl")) node.remove();
    for (const other of [...others].sort((a, b) => a.y - b.y)) {
      // no "Meu jogo" o próprio personagem já vem desenhado na imagem
      if (other.view !== view.id || (other.voce && personal())) continue;
      const name = other.voce ? "Você" : other.nome;
      const node = el(
        "div",
        { class: "pl" + (other.voce ? " me" : ""), style: "left:" + other.x + "px;top:" + (other.y - 16) + "px", "data-layer": "players" },
        name ? el("span", { class: "pl-name", style: "font-size:calc(11px*var(--inv));padding:calc(1px*var(--inv)) calc(5px*var(--inv));margin-bottom:calc(2px*var(--inv))" }, name) : null,
        el("img", { src: "/img/personagem/" + (other.menina ? "green" : "red") + "-" + other.lado + ".png", alt: name || "Jogador", width: "16", height: "32" }),
      );
      node.hidden = hidden.has("players");
      stage.append(node);
    }
  }

  function loadPlayers() {
    if (document.hidden) return;
    fetch("/api/jogadores", { credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !Array.isArray(reply.jogadores)) return;
        others = reply.jogadores;
        if (view) renderPlayers();
      })
      .catch(() => {});
  }

  function syncMarkers() {
    for (const entry of Object.values(data.views)) {
      for (const marker of entry.markers) {
        if (!marker.oid) continue;
        if (marker.x0 === undefined) [marker.x0, marker.y0] = [marker.x, marker.y];
        const object = personal() && me.objetos[marker.oid];
        marker.x = object ? object.x : marker.x0;
        marker.y = object ? object.y : marker.y0;
        marker.gone = Boolean(object && !object.visible);
      }
    }
  }

  function mapSrc(id) {
    // a versão da imagem na URL: sem ela, navegador e CDN continuam com o mapa velho (de outro tamanho) depois de um deploy
    const version = (data.views[id] && data.views[id].v) || "";
    return personal() ? "/img/meu-mapa/" + id + ".png?v=" + me.versao + "-" + version : "/img/map/" + id + ".png?v=" + version;
  }

  function ago(time) {
    const minutes = Math.max(0, Math.round((Date.now() - time) / 60000));
    if (minutes < 1) return "agora há pouco";
    if (minutes < 60) return "há " + minutes + " min";
    const hours = Math.round(minutes / 60);
    if (hours < 24) return "há " + hours + " h";
    const days = Math.round(hours / 24);
    return "há " + days + (days === 1 ? " dia" : " dias");
  }

  function goToMe() {
    if (!me || !me.voce) return;
    if (view.id !== me.voce.view) openView(me.voce.view, { x: me.voce.x + 8, y: me.voce.y + 8, area: me.voce.view === data.region });
    else centerOn(me.voce.x + 8, me.voce.y + 8);
    showMe();
  }

  function showMe() {
    selected = null;
    markSelected();
    const parts = [head("navigation", "you", "Você está aqui", me.lugar)];
    parts.push(el("p", { class: "muted" }, "Progresso salvo pelo bot " + ago(me.atualizado) + ". O mapa mostra as pessoas onde elas estão neste momento da sua história, e o painel de cada uma destaca o que vale agora para você."));
    const live = [];
    for (const [viewId, indexes] of Object.entries(me.agora)) {
      for (const index of Object.keys(indexes)) {
        const marker = data.views[viewId].markers[index];
        if (marker && !marker.gone && marker.info && marker.info.actions.length && indexes[index].some((caseIndex) => marker.info.cases[caseIndex].steps.some((step) => step.kind === "do"))) live.push([viewId, marker]);
      }
    }
    if (live.length) {
      parts.push(el("h3", {}, icon("sparkles"), "O que você pode fazer agora"));
      parts.push(el("div", { class: "places" }, live.map(([viewId, marker]) => el("button", { type: "button", onclick: () => openMarker(viewId, marker) }, icon(marker.icon), marker.title + (viewId === data.region ? "" : " (" + data.views[viewId].label + ")")))));
    }
    panel.replaceChildren(...parts);
    panel.scrollTop = 0;
  }

  function openMarker(viewId, marker) {
    if (view.id !== viewId) openView(viewId, { x: marker.x + 8, y: marker.y + 8 });
    else centerOn(marker.x + 8, marker.y + 8);
    selectMarker(marker);
  }

  function conds(when) {
    return el("div", { class: "conds" }, when.map((text) => el("span", { class: "cond" }, text)));
  }

  function stepNode(step) {
    if (step.kind === "do") {
      const label = step.link ? el("a", { href: step.link }, step.text) : el("span", {}, step.text);
      return el("li", { class: "do" }, icon(step.icon || "sparkles"), label);
    }
    if (step.kind === "ask") return el("li", { class: "ask" }, icon("circle-help"), el("span", {}, step.text));
    return el("li", {}, step.text);
  }

  function interactionParts(marker, index) {
    const info = marker.info;
    const now = (personal() && me.agora[view.id] && me.agora[view.id][index]) || [];
    const parts = [];
    if (info.actions.length) {
      parts.push(el("h3", {}, icon("sparkles"), "O que faz"));
      parts.push(el("ul", { class: "acts" }, info.actions.map((action) => el("li", {}, el("span", { class: "act-ic" }, icon(action.icon || "sparkles")), el("div", {}, action.link ? el("a", { href: action.link }, action.text) : el("strong", {}, action.text), action.when.length ? conds(action.when) : null)))));
    }
    if (!info.cases.length) return parts;
    const single = info.cases.length === 1;
    parts.push(el("h3", {}, icon(marker.kind === "sign" ? "scroll-text" : "message-square-quote"), single ? (marker.kind === "sign" ? "O que está escrito" : "O que diz") : "Em cada momento"));
    if (personal() && !single) parts.push(el("p", { class: "muted small" }, now.length ? "Destacado: o que acontece agora no seu jogo." : "Nada disso vale no ponto em que você está agora."));
    info.cases.forEach((entry, caseIndex) => {
      const current = now.includes(caseIndex);
      const steps = el("ul", { class: "say" + (marker.kind === "sign" ? " sign" : "") }, entry.steps.map(stepNode));
      if (single) {
        parts.push(steps);
        return;
      }
      const summary = el("summary", {}, entry.when.length ? conds(entry.when) : el("span", { class: "cond plain" }, "Sempre"), current ? el("span", { class: "now" }, icon("navigation"), "Agora") : null);
      parts.push(el("details", { class: "case" + (current ? " current" : ""), open: !personal() || current || now.length === 0 ? "" : null }, summary, steps));
    });
    return parts;
  }

  function box(rect) {
    return "left:" + rect.x + "px;top:" + rect.y + "px;width:" + rect.w + "px;height:" + rect.h + "px";
  }

  function openView(id, focus) {
    view = data.views[id];
    if (!view) return;
    selected = null;
    img.src = mapSrc(id);
    img.width = view.width;
    img.height = view.height;
    stage.style.width = view.width + "px";
    stage.style.height = view.height + "px";
    renderStage();
    renderCrumbs();
    const indoor = id !== data.region;
    const fit = Math.min(viewport.clientWidth / view.width, viewport.clientHeight / view.height);
    const screen = Math.min(viewport.clientWidth, viewport.clientHeight) * dpr();
    zoom = (indoor ? Math.max(1, Math.min(4, Math.floor(fit * dpr() * 0.92))) : Math.max(1, Math.min(2, Math.floor(screen / 320)))) / dpr();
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
    const later = marker.hidden && !personal();
    const parts = [head(marker.icon, kindOf(marker), marker.title, marker.shop ? "Loja" : marker.soon ? "Em breve" : later ? KIND_LABELS[marker.kind] + " · aparece mais tarde" : KIND_LABELS[marker.kind] || "")];
    if (marker.info) parts.push(...interactionParts(marker, view.markers.indexOf(marker)));
    else if (marker.lines && marker.lines.length) {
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
      parts.push(el("p", {}, "Por enquanto a aventura do SlideDex vai de Pallet Town até Vermilion City. Este lugar aparece no mapa só como paisagem."));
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
    const inside = view.markers.filter((marker) => marker.kind !== "door" && !marker.gone && marker.x >= area.x && marker.x < area.x + area.w && marker.y >= area.y && marker.y < area.y + area.h);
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
    if (pointers.size < 2 && pinch) {
      pinch = null;
      zoomAt(snap(zoom), viewport.clientWidth / 2, viewport.clientHeight / 2, true);
    }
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
  let wheelSum = 0;
  viewport.addEventListener("wheel", (event) => {
    event.preventDefault();
    const rect = viewport.getBoundingClientRect();
    // a roda anda de nível em nível (touchpads mandam passos pequenos: soma até dar um passo)
    wheelSum += event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
    if (Math.abs(wheelSum) < 80) return;
    stepZoom(wheelSum < 0 ? 1 : -1, event.clientX - rect.left, event.clientY - rect.top);
    wheelSum = 0;
  }, { passive: false });
  document.getElementById("zoom-in").addEventListener("click", () => stepZoom(1, viewport.clientWidth / 2, viewport.clientHeight / 2));
  document.getElementById("zoom-out").addEventListener("click", () => stepZoom(-1, viewport.clientWidth / 2, viewport.clientHeight / 2));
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
      for (const node of stage.querySelectorAll("[data-layer]")) node.hidden = hidden.has(node.dataset.layer);
      tagZoom = 0;
      scheduleTags();
    });
  }

  function setupMine() {
    const bar = document.querySelector(".map-bar");
    const toggle = el("label", { class: "chip mine", title: "Mostrar o mapa no ponto da história em que você está" }, el("input", { type: "checkbox", checked: "" }), icon("navigation"), el("span", {}, "Meu jogo"));
    const locate = el("button", { type: "button", class: "chip locate", title: "Ir até onde você está", onclick: () => { if (!mine) toggle.querySelector("input").click(); goToMe(); } }, icon("locate-fixed"), el("span", {}, me.lugar));
    toggle.querySelector("input").addEventListener("change", (event) => {
      mine = event.target.checked;
      syncMarkers();
      const keep = { tx, ty, zoom };
      img.src = mapSrc(view.id);
      renderStage();
      ({ tx, ty, zoom } = keep);
      apply();
      if (selected) selectMarker(selected);
    });
    bar.insertBefore(el("div", { class: "mine-bar" }, toggle, locate), document.getElementById("layers"));
  }

  window.addEventListener("slidedex:eu", (event) => {
    if (!event.detail || !event.detail.jogo) return;
    fetch("/api/eu/mapa", { credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !reply.jogo) return;
        me = reply.jogo;
        loadPlayers();
        syncMarkers();
        setupMine();
        img.src = mapSrc(view.id);
        renderStage();
        if (wantsMe) goToMe();
        else if (selected) selectMarker(selected);
      })
      .catch(() => {});
  });

  loadPlayers();
  setInterval(loadPlayers, 30000);
  document.addEventListener("visibilitychange", loadPlayers);
  fillJump();
  const local = new URLSearchParams(location.search).get("local");
  if (local && data.views[local] && local !== data.region) openView(local);
  else {
    const area = local && data.views[data.region].areas.find((entry) => entry.map === local);
    openView(data.region, area ? { ...centerOf(area), area: true } : undefined);
  }
})();
