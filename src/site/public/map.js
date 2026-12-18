(() => {
  const data = JSON.parse(document.getElementById("map-data").textContent);
  const viewport = document.getElementById("viewport");
  const stage = document.getElementById("stage");
  const img = document.getElementById("map-img");
  const tileLayer = document.getElementById("tiles");
  const status = document.getElementById("map-status");
  const panel = document.getElementById("panel");
  const panelWrap = document.getElementById("panel-wrap");
  const backButton = document.getElementById("back");
  const refreshButton = document.getElementById("refresh");
  const mobile = window.matchMedia("(max-width: 860px)");
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const crumbs = document.getElementById("crumbs");
  const jump = document.getElementById("jump");
  const jumpLabel = document.getElementById("jump-label");
  const jumpPop = document.getElementById("jump-pop");
  const jumpQuery = document.getElementById("jump-q");
  const jumpList = document.getElementById("jump-list");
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
  // durante a pinça: um desenho por quadro, o tamanho dos marcadores no máximo a cada 120 ms e os blocos de outro
  // nível de detalhe só no fim (trocar blocos no meio do gesto é o que travava no celular)
  let frame = 0;
  let pinching = false;
  let invAt = 0;
  function apply(animate = false) {
    if (pinching && !animate) {
      if (!frame) frame = requestAnimationFrame(paint);
      return;
    }
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    paint(animate);
  }
  function paint(animate = false) {
    frame = 0;
    stage.style.transition = animate === true ? "transform 0.16s ease-out" : "none";
    stage.style.transform = "translate(" + devicePx(tx) + "px," + devicePx(ty) + "px) scale(" + zoom + ")";
    const now = performance.now();
    if (!pinching || now - invAt > 120) {
      invAt = now;
      stage.style.setProperty("--inv", String(1 / zoom));
    }
    if (pinching) return;
    if (zoom !== tagZoom) scheduleTags();
    scheduleTiles();
  }

  // Blocos da região: só os que estão na tela, no nível de detalhe do zoom. O nível mais grosso (o mapa inteiro em
  // poucos blocos pequenos) fica sempre por baixo, então nunca aparece preto enquanto os detalhados carregam.
  const tileNodes = new Map();
  let tileFrame = 0;
  let tileErrors = 0;
  function scheduleTiles() {
    if (!tileFrame) tileFrame = requestAnimationFrame(() => {
      tileFrame = 0;
      updateTiles();
    });
  }
  function tileUrl(level, x, y) {
    const base = personal() ? "/img/meu-mapa/" : "/img/map/";
    return base + view.id + "/t/" + level + "/" + x + "_" + y + ".png?v=" + (personal() ? me.versao + "-" : "") + (view.v || "") + (bust ? "-" + bust : "");
  }
  function updateTiles() {
    if (!view || !view.tiles) {
      tileLayer.replaceChildren();
      tileNodes.clear();
      return;
    }
    const tiles = view.tiles;
    const coarsest = tiles.levels.length - 1;
    const density = zoom * dpr();
    const level = Math.max(0, Math.min(coarsest, Math.floor(Math.log2(1 / density) + 1e-6)));
    const want = new Set();
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    const add = (lv, visibleOnly) => {
      const size = tiles.size;
      const { w, h } = tiles.levels[lv];
      const sx = view.width / w;
      const sy = view.height / h;
      const cols = Math.ceil(w / size);
      const rows = Math.ceil(h / size);
      let [x0, x1, y0, y1] = [0, cols - 1, 0, rows - 1];
      if (visibleOnly) {
        const margin = size * sx * 0.5;
        x0 = Math.max(0, Math.floor((-tx / zoom - margin) / (size * sx)));
        x1 = Math.min(cols - 1, Math.floor(((vw - tx) / zoom + margin) / (size * sx)));
        y0 = Math.max(0, Math.floor((-ty / zoom - margin) / (size * sy)));
        y1 = Math.min(rows - 1, Math.floor(((vh - ty) / zoom + margin) / (size * sy)));
      }
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const key = lv + "/" + x + "_" + y;
          want.add(key);
          const src = tileUrl(lv, x, y);
          const known = tileNodes.get(key);
          if (known) {
            if (known.getAttribute("src") !== src) known.src = src;
            continue;
          }
          const node = el("img", { class: "mt" + (lv === 0 ? " full" : ""), alt: "", draggable: "false", decoding: "async" });
          node.style.cssText = "left:" + x * size * sx + "px;top:" + y * size * sy + "px;width:" + Math.min(size, w - x * size) * sx + "px;height:" + Math.min(size, h - y * size) * sy + "px;z-index:" + (lv === coarsest ? 0 : 1);
          node.addEventListener("error", () => {
            tileErrors++;
            showStatus("Parte do mapa não carregou.", true);
          });
          node.src = src;
          tileLayer.append(node);
          tileNodes.set(key, node);
        }
      }
    };
    add(coarsest, false);
    if (level !== coarsest) add(level, true);
    for (const [key, node] of tileNodes) {
      if (want.has(key)) continue;
      node.remove();
      tileNodes.delete(key);
    }
  }

  /** Aviso em cima do mapa (carregando, erro) com o botão de tentar de novo. */
  let statusTimer = 0;
  function showStatus(text, retry) {
    clearTimeout(statusTimer);
    status.replaceChildren(el("span", {}, text), retry ? el("button", { type: "button", class: "btn", onclick: () => refresh(true) }, icon("refresh-cw"), el("span", {}, "Tentar de novo")) : null);
    status.hidden = false;
  }
  function hideStatus() {
    clearTimeout(statusTimer);
    status.hidden = true;
  }
  // a imagem de um cômodo: escondida até carregar (sem mostrar a anterior esticada no tamanho novo)
  let bust = 0;
  function loadRoomImage(id, keepVisible = false) {
    if (data.views[id].tiles) {
      img.hidden = true;
      img.removeAttribute("src");
      return;
    }
    const src = mapSrc(id) + (bust ? "-" + bust : "");
    if (img.getAttribute("src") === src && !img.hidden) return;
    img.hidden = false;
    if (!keepVisible) img.style.visibility = "hidden";
    statusTimer = setTimeout(() => showStatus("Carregando o mapa…"), 400);
    img.onload = () => {
      if (img.getAttribute("src") !== src) return;
      img.style.visibility = "";
      hideStatus();
    };
    img.onerror = () => {
      if (img.getAttribute("src") !== src) return;
      showStatus("O mapa não carregou.", true);
    };
    img.src = src;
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

  /** A altura do mapa que aparece: no celular a gaveta cobre o pé (64 px fechada, ou o painel aberto inteiro). */
  function visibleHeight() {
    if (!mobile.matches) return viewport.clientHeight;
    const cover = panelWrap.classList.contains("open") ? Math.min(panelWrap.offsetHeight, viewport.clientHeight * 0.72) : 64;
    return Math.max(120, viewport.clientHeight - cover);
  }
  function centerOn(x, y) {
    const visible = visibleHeight();
    tx = viewport.clientWidth / 2 - x * zoom;
    ty = visible / 2 - y * zoom;
    clampPan();
    apply();
  }

  function areaAt(x, y, where = view) {
    return where.areas.find((area) => x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h);
  }

  function urlFor(local) {
    const url = local ? "?local=" + encodeURIComponent(local) : location.pathname;
    return url + (local && wantsMe ? "&eu=1" : !local && wantsMe ? "?eu=1" : "");
  }
  function setUrl(local) {
    history.replaceState({ ...(history.state || {}), view: view.id }, "", urlFor(local));
  }

  // De onde se entra em cada cômodo (a porta no mapa de fora): a trilha "Kanto › Cerulean City › Centro › 2º andar"
  // e o voltar sobem por aqui, até de um andar de cima que não tem saída direta para a região.
  const parents = {};
  (() => {
    const queue = [data.region];
    const seen = new Set(queue);
    while (queue.length) {
      const id = queue.shift();
      for (const marker of data.views[id].markers) {
        const child = marker.go && marker.go.view;
        if (!child || seen.has(child) || !data.views[child]) continue;
        seen.add(child);
        parents[child] = { view: id, x: marker.x + 8, y: marker.y + 8 };
        queue.push(child);
      }
    }
  })();
  function chainOf(id) {
    const chain = [id];
    while (parents[chain[0]]) chain.unshift(parents[chain[0]].view);
    return chain;
  }
  /** Abre o lugar de fora com a porta que leva para dentro (child) no centro. */
  function openParent(child) {
    const parent = parents[child];
    if (!parent) return openView(data.region);
    openView(parent.view, { x: parent.x, y: parent.y, flash: true, area: parent.view === data.region });
  }

  function renderCrumbs() {
    crumbs.replaceChildren();
    const chain = chainOf(view.id);
    // Sevii Islands: fora do mapa de Kanto, a trilha começa pela ilha
    const island = chain[0] !== data.region && ISLANDS.find(([, pattern]) => pattern.test(view.id));
    if (island) crumbs.append(el("span", { class: "muted" }, "Sevii Islands"), icon("chevron-right"));
    if (island && view.label !== island[0]) crumbs.append(el("span", { class: "muted" }, island[0]), icon("chevron-right"));
    chain.forEach((id, index) => {
      const last = index === chain.length - 1;
      if (index > 0) crumbs.append(icon("chevron-right"));
      const label = id === data.region ? "Kanto" : data.views[id].label;
      if (last) crumbs.append(el("span", {}, label));
      else crumbs.append(el("button", { type: "button", onclick: () => openParent(chain[index + 1]) }, label));
      // a cidade ou rota onde fica a porta do prédio
      if (id === data.region && chain.length > 1) {
        const door = parents[chain[1]];
        const area = door && areaAt(door.x, door.y, data.views[data.region]);
        if (area) crumbs.append(icon("chevron-right"), el("button", { type: "button", onclick: () => openView(data.region, { ...centerOf(area), area: true }) }, area.label));
      }
    });
    backButton.hidden = view.id === data.region;
  }

  function renderStage() {
    for (const node of [...stage.children]) if (node !== img && node !== tileLayer) node.remove();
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
    drawTravel();
    tagZoom = 0;
    scheduleTags();
  }

  /**
   * Os jogadores do bot (você também) onde estão agora, como no jogo: a pé, de Bicycle ou surfando, andando de um ponto
   * ao outro quando o bot salva e, viajando, pelo caminho da viagem no ritmo do bot. O nome só vem para quem divide um
   * servidor do Discord com eles.
   */
  // o tamanho de cada desenho, onde fica o bloco do jogador nele e quantos quadros tem a tira (/img/personagem/…)
  const FORMS = { "": { w: 16, h: 32, dx: 0, dy: -16, n: 4 }, bike: { w: 32, h: 32, dx: -8, dy: -16, n: 4 }, surf: { w: 32, h: 40, dx: -8, dy: -20, n: 2 } };
  const FORM_OF = { b: "bike", s: "surf" };
  const FORM_ICON = { bike: "bike", surf: "waves" };
  // o balão em cima do boneco: o que o jogador está fazendo agora (as batalhas em vermelho)
  const BALLOONS = { selvagem: "paw-print", treinador: "swords", jogador: "users", troca: "arrow-left-right", loja: "store", pc: "monitor", minijogo: "gamepad-2", lendo: "ellipsis", viagem: "navigation", parada: "hourglass", centro: "heart-pulse" };
  const FIGHTS = new Set(["selvagem", "treinador", "jogador"]);
  // um bloco a pé (16 quadros a 60 por segundo); de Bicycle e surfando, o dobro da velocidade
  const STEP_MS = { "": 267, bike: 133, surf: 133 };
  function spriteUrl(player, lado, forma, moving) {
    return "/img/personagem/" + (player.menina ? "green" : "red") + "-" + lado + (forma ? "-" + forma : "") + (player.visual ? "-" + player.visual : "") + (moving || forma === "surf" ? "-andando" : "") + ".png" + (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");
  }
  /** Onde está quem viaja agora (pelo relógio do servidor): o ponto do caminho, entre dois blocos, o lado e a forma. */
  function pathSpot(trip, now) {
    const path = trip.caminho;
    if (!path || !path.length) return null;
    const elapsed = Math.max(0, Math.min(now, trip.ate || now) - trip.saida);
    let index = 0;
    while (index + 1 < path.length && path[index + 1].t <= elapsed) index++;
    const from = path[index];
    const to = path[index + 1];
    const spot = { v: from.v, x: from.x, y: from.y, lado: "down", forma: FORM_OF[from.a] || "", index };
    if (to && to.v === from.v && to.t > from.t) {
      const k = Math.min(1, Math.max(0, (elapsed - from.t) / (to.t - from.t)));
      spot.x = from.x + (to.x - from.x) * k;
      spot.y = from.y + (to.y - from.y) * k;
      spot.lado = Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? (to.x > from.x ? "right" : "left") : to.y < from.y ? "up" : "down";
      spot.forma = FORM_OF[to.a] || "";
      spot.passo = (to.t - from.t) / Math.max(1, (to.s ?? index + 1) - (from.s ?? index));
      spot.k = k;
    }
    spot.stopped = Boolean(trip.ate && now >= trip.ate && (!trip.chegada || trip.ate < trip.chegada - 1000));
    return spot;
  }
  /** id → { data, node, anim } de cada jogador; a ordem de chegada não importa (quem está mais embaixo fica na frente). */
  const people = new Map();
  function setPlayers(list, all) {
    const now = performance.now();
    if (all) for (const id of [...people.keys()]) if (!list.some((entry) => entry.id === id)) dropPerson(id);
    for (const entry of list) {
      if (entry.viagem && entry.viagem.caminho) stepCounts(entry.viagem.caminho);
      const known = people.get(entry.id);
      if (!known) {
        people.set(entry.id, { data: entry, node: null, anim: null });
        continue;
      }
      // andou sem viajar: o boneco anda bloco a bloco do ponto de antes até o novo (na mesma vista), como no jogo
      const shown = currentSpot(known, now);
      known.anim = !entry.viagem && shown && shown.v === entry.view ? walkPath(shown, entry, now) : null;
      known.data = entry;
      // o nome, o estado e o balão podem ter mudado: o boneco é montado de novo
      if (known.node) known.node.remove();
      known.node = null;
    }
    others = [...people.values()].map((person) => person.data);
    if (view) renderPlayers();
  }
  /**
   * O caminho bloco a bloco entre dois pontos (primeiro na horizontal, depois na vertical), cada passo no tempo do jogo
   * (mais rápido se a distância é grande, para não ficar para trás do bot). Longe demais (entrou numa porta): pula.
   */
  function walkPath(from, to, now) {
    const sx = Math.round(from.x / 16) * 16;
    const sy = Math.round(from.y / 16) * 16;
    const steps = Math.abs(to.x - sx) / 16 + Math.abs(to.y - sy) / 16;
    if (!steps || steps > 30) return null;
    const points = [{ x: from.x, y: from.y }];
    let x = sx;
    let y = sy;
    while (x !== to.x) points.push({ x: (x += Math.sign(to.x - x) * 16), y });
    while (y !== to.y) points.push({ x, y: (y += Math.sign(to.y - y) * 16) });
    return { points, start: now, step: Math.min(STEP_MS[to.forma || ""], 2500 / steps) };
  }
  function dropPerson(id) {
    const person = people.get(id);
    if (person && person.node) person.node.remove();
    people.delete(id);
  }
  /** Onde o boneco aparece agora: { v, x, y } do canto do bloco, o lado, a forma e se está andando. */
  function currentSpot(person, now) {
    const data = person.data;
    if (data.viagem && data.viagem.caminho) {
      const spot = pathSpot(data.viagem, clock());
      if (spot) return { v: spot.v, x: spot.x - 8, y: spot.y - 8, lado: spot.lado, forma: spot.forma, moving: Boolean(spot.passo) && !spot.stopped, passo: spot.passo, trip: true };
    }
    const anim = person.anim;
    if (anim) {
      const done = Math.max(0, (now - anim.start) / anim.step);
      const index = Math.floor(done);
      if (index < anim.points.length - 1) {
        const a = anim.points[index];
        const b = anim.points[index + 1];
        const k = done - index;
        const lado = b.x !== a.x ? (b.x > a.x ? "right" : "left") : b.y < a.y ? "up" : "down";
        return { v: data.view, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, lado, forma: data.forma || "", moving: true, passo: anim.step };
      }
      person.anim = null;
    }
    return { v: data.view, x: data.x, y: data.y, lado: data.lado, forma: data.forma || "", moving: false };
  }
  function statusText(data) {
    return data.estado || "";
  }
  function personNode(data) {
    const name = data.voce ? "Você" : data.nome;
    const status = statusText(data);
    const formIcon = FORM_ICON[data.forma];
    const label = name ? el("span", { class: "pl-name", style: "font-size:calc(11px*var(--inv));padding:calc(1px*var(--inv)) calc(5px*var(--inv))" }, formIcon ? icon(formIcon) : null, name) : null;
    const balloon = BALLOONS[data.balao] ? el("span", { class: "pl-balloon" + (FIGHTS.has(data.balao) ? " fight" : ""), title: status || null }, icon(BALLOONS[data.balao])) : null;
    const top = label || balloon ? el("span", { class: "pl-top", style: "gap:calc(2px*var(--inv));margin-bottom:calc(2px*var(--inv))" }, balloon, label) : null;
    const node = el("div", { class: "pl" + (data.voce ? " me" : ""), "data-layer": "players", title: [name, status].filter(Boolean).join(" · ") || null, role: "img", "aria-label": [name || "Jogador", status].filter(Boolean).join(", ") }, top, el("span", { class: "pl-sprite" }));
    node.hidden = hidden.has("players");
    return node;
  }
  /** Põe cada boneco no lugar (chamado a cada quadro enquanto alguém anda; parado, nada muda). */
  function placePeople(now = performance.now()) {
    if (!view) return false;
    let busy = false;
    for (const person of people.values()) {
      const data = person.data;
      // viajando, o seu boneco é o da viagem (com o caminho e o Seguir)
      const own = data.voce && walker && walker.isConnected;
      const spot = own ? null : currentSpot(person, now);
      if (!spot || spot.v !== view.id) {
        if (person.node) person.node.style.display = "none";
        continue;
      }
      if (spot.moving || data.viagem) busy = true;
      if (!person.node || !person.node.isConnected) {
        person.node = personNode(data);
        person.key = "";
        stage.append(person.node);
      }
      const form = FORMS[spot.forma] || FORMS[""];
      const sprite = person.node.lastChild;
      const key = spriteUrl(data, spot.lado, spot.forma, spot.moving);
      if (person.key !== key) {
        person.key = key;
        sprite.style.cssText = "width:" + form.w + "px;height:" + form.h + "px;--w:" + form.w + "px;--n:" + form.n + ";background-image:url(\"" + key + "\")";
        person.node.style.width = form.w + "px";
        person.node.style.height = form.h + "px";
      }
      const animated = spot.moving || spot.forma === "surf";
      person.node.classList.toggle("moving", animated);
      person.node.classList.toggle("bike", spot.forma === "bike");
      person.node.classList.toggle("surf", spot.forma === "surf");
      if (animated) {
        const cycle = spot.forma === "surf" ? 1600 : Math.round(Math.min(1600, Math.max(240, (spot.passo || 267) * 2)));
        if (sprite.style.animationDuration !== cycle + "ms") sprite.style.animationDuration = cycle + "ms";
      }
      person.node.style.display = "";
      person.node.style.transform = "translate(" + (spot.x + form.dx).toFixed(2) + "px," + (spot.y + form.dy).toFixed(2) + "px)";
    }
    return busy;
  }
  function renderPlayers() {
    for (const node of stage.querySelectorAll(".pl")) node.remove();
    for (const person of people.values()) person.node = null;
    placePeople();
  }
  function peopleFrame(time) {
    requestAnimationFrame(peopleFrame);
    if (!document.hidden && [...people.values()].some((person) => person.anim || person.data.viagem)) placePeople(time);
  }
  requestAnimationFrame(peopleFrame);

  function loadPlayers() {
    if (document.hidden) return;
    fetch("/api/jogadores", { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !Array.isArray(reply.jogadores)) return;
        if (!travel && reply.agora) skew = reply.agora - Date.now();
        setPlayers(reply.jogadores, true);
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

  /** Vai até o jogador (ou até o boneco, se ele está viajando) já com zoom de perto: umas 13 casas na menor medida. */
  function goToMe() {
    if (!me || !me.voce) return;
    // a viagem ainda não chegou: quando chegar, se ele está andando, vai até o boneco
    if (!travel) loadTravel().then(() => walkerSpot() && goToMe());
    const spot = walkerSpot();
    if (spot) follow = true;
    const where = spot && data.views[spot.v] ? { view: spot.v, x: spot.x, y: spot.y } : { view: me.voce.view, x: me.voce.x + 8, y: me.voce.y + 8 };
    if (view.id !== where.view) openView(where.view, { x: where.x, y: where.y, area: where.view === data.region });
    showMe();
    const close = snap(Math.min(viewport.clientWidth, viewport.clientHeight) / (16 * 13));
    if (close > zoom) zoom = close;
    centerOn(where.x, where.y);
    const area = view.id === data.region ? areaAt(where.x, where.y) : null;
    if (area) {
      current = "a:" + area.map;
      jumpLabel.textContent = area.label;
      setUrl(area.map);
    }
  }

  /** O que o seu personagem está fazendo agora (a pé, de Bicycle, surfando, viajando, em batalha). */
  function selfStatus() {
    const text = me.estado || "a pé";
    return text.charAt(0).toUpperCase() + text.slice(1) + ".";
  }
  function showMe() {
    selected = null;
    markSelected();
    openSheet();
    const parts = [head("navigation", "you", "Você está aqui", me.lugar)];
    parts.push(el("p", { class: "me-status" }, icon(BALLOONS[me.balao] || FORM_ICON[me.forma] || "footprints"), el("span", { id: "me-status" }, selfStatus())));
    parts.push(el("p", { class: "muted" }, "Progresso salvo pelo bot " + ago(me.atualizado) + ". O mapa mostra as pessoas onde elas estão neste momento da sua história, e o painel de cada uma destaca o que vale agora para você."));
    parts.push(el("div", { class: "travel", id: "travel-box" }, travelParts()));
    const live = [];
    for (const [viewId, indexes] of Object.entries(me.agora)) {
      for (const index of Object.keys(indexes)) {
        const marker = data.views[viewId].markers[index];
        if (marker && !marker.gone && marker.info && marker.info.actions.length && indexes[index].some((caseIndex) => marker.info.cases[caseIndex].steps.some((step) => step.kind === "do"))) live.push([viewId, marker]);
      }
    }
    if (live.length) {
      // agrupado por lugar (o seu primeiro, aberto), e as pessoas iguais juntas: "Pescador ×3" vai de um em um
      const groups = new Map();
      for (const [viewId, marker] of live) {
        const where = data.views[viewId];
        const area = viewId === data.region ? areaAt(marker.x + 1, marker.y + 1, where) : null;
        const label = area ? area.label : where.label;
        if (!groups.has(label)) groups.set(label, { here: label === me.lugar, total: 0, items: new Map() });
        const group = groups.get(label);
        const key = marker.icon + "|" + marker.title;
        if (!group.items.has(key)) group.items.set(key, []);
        group.items.get(key).push([viewId, marker]);
        group.total++;
      }
      const sorted = [...groups].sort((a, b) => Number(b[1].here) - Number(a[1].here));
      parts.push(el("h3", {}, icon("sparkles"), "O que você pode fazer agora"));
      parts.push(
        el(
          "div",
          { class: "todo" },
          sorted.map(([label, group], index) =>
            el(
              "details",
              { open: group.here || (index === 0 && sorted.length <= 2) ? "" : null },
              el("summary", {}, el("span", {}, label), el("span", { class: "todo-n" }, String(group.total))),
              el(
                "div",
                { class: "places" },
                [...group.items.values()].map((list) => {
                  let next = 0;
                  return el("button", { type: "button", onclick: () => { const [viewId, marker] = list[next++ % list.length]; openMarker(viewId, marker); } }, icon(list[0][1].icon), list[0][1].title + (list.length > 1 ? " ×" + list.length : ""));
                }),
              ),
            ),
          ),
        ),
      );
    }
    panel.replaceChildren(...parts);
    loadTravel();
    panelWrap.scrollTop = 0;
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

  /**
   * Troca de lugar. how: "push" entra no histórico (o voltar do navegador e do celular volta para cá), "replace" só
   * troca o endereço, "pop" veio do próprio voltar (com o zoom e a posição de quando saiu).
   */
  function openView(id, focus, how = "push") {
    const next = data.views[id];
    if (!next) return;
    if (how === "push" && view) {
      // guarda onde a câmera estava para o voltar trazer de volta igual
      history.replaceState({ ...(history.state || {}), view: view.id, cam: { tx, ty, zoom } }, "");
    }
    const changed = !view || view.id !== id;
    const from = view && view.id;
    if (changed && view) panelWrap.classList.remove("open");
    view = next;
    selected = null;
    img.width = view.width;
    img.height = view.height;
    stage.style.width = view.width + "px";
    stage.style.height = view.height + "px";
    if (changed) {
      tileLayer.replaceChildren();
      tileNodes.clear();
      hideStatus();
      loadRoomImage(id);
    }
    renderStage();
    renderCrumbs();
    const indoor = id !== data.region;
    const fit = Math.min(viewport.clientWidth / view.width, viewport.clientHeight / view.height);
    const screen = Math.min(viewport.clientWidth, viewport.clientHeight) * dpr();
    if (focus && focus.cam) {
      ({ tx, ty, zoom } = focus.cam);
      clampPan();
      apply();
    } else {
      zoom = (indoor ? Math.max(1, Math.min(4, Math.floor(fit * dpr() * 0.92))) : Math.max(1, Math.min(2, Math.floor(screen / 320)))) / dpr();
      const target = focus || (indoor ? { x: view.width / 2, y: view.height / 2 } : centerOf(view.areas.find((area) => area.map === "MAP_PALLET_TOWN")));
      centerOn(target.x, target.y);
    }
    const middle = { x: (viewport.clientWidth / 2 - tx) / zoom, y: (viewport.clientHeight / 2 - ty) / zoom };
    const area = focus && (focus.area || focus.cam) ? areaAt(focus.cam ? middle.x : focus.x, focus.cam ? middle.y : focus.y) : indoor ? view.areas[0] : focus ? areaAt(focus.x, focus.y) : view.areas.find((entry) => entry.map === "MAP_PALLET_TOWN");
    if (focus && focus.flash) flashAt(focus.x, focus.y);
    if (area) showArea(area, true);
    const local = indoor ? id : area && area.map !== "MAP_PALLET_TOWN" ? area.map : "";
    if (how === "push" && changed) history.pushState({ view: id, from, depth: ((history.state && history.state.depth) || 0) + 1 }, "", urlFor(local));
    else history.replaceState({ ...(history.state || {}), view: id }, "", urlFor(local));
    current = indoor ? id : area ? "a:" + area.map : "";
    jumpLabel.textContent = indoor ? view.label : area ? area.label : "Ir para…";
  }

  window.addEventListener("popstate", (event) => {
    const state = event.state;
    if (!state || !state.view || !data.views[state.view]) return;
    openView(state.view, state.cam ? { cam: state.cam } : undefined, "pop");
  });
  backButton.addEventListener("click", () => {
    // sempre sobe um nível (do 2º andar para o térreo, do prédio para a cidade); se veio de lá, volta no histórico
    // para trazer o zoom e a posição de antes
    const parent = parents[view.id];
    const state = history.state;
    if (state && state.depth > 0 && state.from === (parent ? parent.view : data.region)) history.back();
    else openParent(view.id);
  });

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
    openSheet();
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
    panelWrap.scrollTop = 0;
  }

  function showArea(area, quiet) {
    if (!quiet) {
      selected = null;
      markSelected();
      openSheet();
    }
    const parts = [head(area.indoor ? "house" : "map", "area", area.label, area.soon ? "Ainda não está no jogo" : area.indoor ? "Lugar fechado" : "Cidade ou rota")];
    if (area.soon) {
      parts.push(el("p", {}, "Este lugar ainda não está no jogo do SlideDex e aparece no mapa só como paisagem."));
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
    if (personal()) parts.push(el("div", { id: "area-trip", "data-map": area.map }, areaTrip(area.map)));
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
    parts.push(el("p", { class: "hint" }, icon("info"), el("span", {}, touch ? "Toque nas pessoas, placas e portas para ver o que cada uma diz. Arraste para mover o mapa e use dois dedos ou os botões para o zoom." : "Clique nas pessoas, placas e portas para ver o que cada uma diz. Arraste para mover o mapa e use a roda do mouse ou os botões para o zoom.")));
    panel.replaceChildren(...parts);
    panelWrap.scrollTop = 0;
  }

  // A viagem a pé pelo site: o bot é quem anda (ele busca o pedido a cada poucos segundos). Aqui fica a lista de lugares,
  // o caminho desenhado no mapa e o boneco andando por ele até a próxima parada.
  let travel = null;
  let route = null;
  let waiting = null;
  /** O último ponto clicado no mapa (a viagem vai até o bloco exato). */
  let clicked = null;
  /** Diferença entre o relógio do servidor e o daqui: o tempo da viagem vem do bot, não do relógio do computador. */
  let skew = 0;
  const clock = () => Date.now() + skew;
  /** Durante a viagem o mapa acompanha o boneco, como no GPS (até a pessoa arrastar o mapa). */
  let follow = false;
  /** O que mudou desde a última busca da viagem (para não redesenhar o painel à toa a cada poucos segundos). */
  let travelSig = "";
  function countdown(ms) {
    const total = Math.max(0, Math.round(ms / 1000));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = String(total % 60).padStart(2, "0");
    return hours ? hours + ":" + String(minutes).padStart(2, "0") + ":" + seconds : minutes + ":" + seconds;
  }
  function duration(ms) {
    if (ms < 59500) return Math.max(1, Math.round(ms / 1000)) + " s";
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return minutes + " min";
    return Math.floor(minutes / 60) + " h" + (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") + " min" : "");
  }
  function clockAt(time) {
    return new Date(time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }
  function loadTravel(query = "") {
    if (!me) return Promise.resolve(null);
    const sent = Date.now();
    return fetch("/api/eu/viagem" + query, { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !reply.jogo) return null;
        if (reply.agora) skew = reply.agora - Math.round((sent + Date.now()) / 2);
        if (reply.viagem && reply.viagem.caminho) stepCounts(reply.viagem.caminho);
        const sig = JSON.stringify([reply.viagem, reply.pedido, reply.resultado, reply.repels, reply.repelAtivo, reply.bot, reply.canal, reply.podeViajar]);
        const same = query.includes("leve") && sig === travelSig;
        travelSig = sig;
        if (!query.includes("leve")) travel = reply;
        else if (travel) Object.assign(travel, { pedido: reply.pedido, resultado: reply.resultado, viagem: reply.viagem, repels: reply.repels, repelAtivo: reply.repelAtivo, bot: reply.bot });
        else travel = reply;
        if (same) {
          if (travel.viagem && travel.viagem.caminho && travel.viagem.andando) route = travel.viagem.caminho;
          return reply;
        }
        const wasMoving = Boolean(route && travel.viagem && travel.viagem.andando);
        route = travel.viagem && travel.viagem.caminho ? travel.viagem.caminho : route && travel.viagem ? route : null;
        if (!wasMoving && travel.viagem && travel.viagem.andando && query.includes("leve")) follow = true;
        drawTravel();
        renderTripCard();
        const box = document.getElementById("travel-box");
        if (box && !/lugar|ponto/.test(query)) box.replaceChildren(...travelParts());
        const slot = document.getElementById("area-trip");
        if (slot) slot.replaceChildren(...[areaTrip(slot.dataset.map)].filter(Boolean));
        return reply;
      })
      .catch(() => null);
  }
  /** O "Viajar até aqui" do painel de um lugar (some quando já há viagem ou pedido esperando o bot). */
  function areaTrip(map) {
    if (!personal() || !travel || travel.pedido || waiting) return null;
    // o ponto clicado tem o menu dele no mapa; aqui fica só a viagem até o lugar
    const point = null;
    const buttons = [];
    const trip = !travel.viagem && travel.lugares ? travel.lugares.filter((place) => place.mapa === map).sort((a, b) => a.chave.localeCompare(b.chave))[0] : null;
    if (trip) buttons.push(el("button", { type: "button", class: point ? "btn" : "btn primary", onclick: () => showPlan(trip.chave) }, icon("footprints"), el("span", {}, "Viajar até " + trip.nome + " (~" + duration(trip.ms) + ")")));
    return buttons.length ? el("div", { class: "travel-actions" }, buttons) : null;
  }
  function repelLine(info) {
    if (info.repelAtivo > 0) return "Repel ativo: mais " + info.repelAtivo + " passos" + (info.viagem && info.viagem.repel ? " (quando acabar, usa outro)" : "") + ".";
    return info.viagem && info.viagem.repel ? "Sem Repel agora; quando precisar, usa outro." : "Sem Repel: os Pokémon selvagens podem parar a viagem no mato.";
  }
  function repelPicker(label, extra, name) {
    if (!travel.repels.length) return null;
    const select = el("select", { class: "pick-repel", "aria-label": label }, el("option", { value: "" }, label), travel.repels.map((repel) => el("option", { value: repel.item }, repel.label + " (" + repel.count + "×)")));
    select.addEventListener("change", () => {
      if (select.value) send(extra.acao, { ...extra, item: select.value }, name);
    });
    return select;
  }
  function resultNode() {
    if (waiting) return el("p", { class: "travel-note" }, icon("hourglass"), el("span", {}, "Pedido enviado. O bot faz em alguns segundos…"));
    const result = travel && travel.resultado;
    if (!result || clock() - result.at > 120000) return null;
    return el("p", { class: "travel-note" + (result.erro ? " bad" : "") }, icon(result.erro ? "ban" : "check"), el("span", {}, result.erro || result.aviso || "Feito."));
  }
  /** A parada para curar a equipe, a fila de destinos e o select para pôr mais uma cidade nela. */
  function queueParts(trip) {
    const parts = [];
    if (trip.cura) parts.push(el("p", { class: "travel-note" }, icon("heart-pulse"), el("span", {}, "Equipe fraca: antes, uma parada em " + trip.cura + " para curar todo mundo.")));
    const queue = trip.fila || [];
    if (queue.length) parts.push(el("p", { class: "muted small" }, "Depois: " + queue.join(" → ") + "."));
    const towns = trip.cidades || [];
    const controls = [];
    if (towns.length) {
      const label = queue.length ? "Depois, seguir ainda para…" : "Ao chegar, seguir para…";
      const select = el("select", { class: "pick-repel", "aria-label": label }, el("option", { value: "" }, label), towns.map((town) => el("option", { value: town.chave }, town.nome)));
      select.addEventListener("change", () => {
        if (select.value) send("fila", { lugar: select.value });
      });
      controls.push(select);
    }
    if (queue.length) controls.push(el("button", { type: "button", class: "btn", onclick: () => send("limparfila") }, icon("x"), el("span", {}, "Limpar fila")));
    if (controls.length) parts.push(el("div", { class: "travel-actions" }, controls));
    if (queue.length < 3) parts.push(el("p", { class: "muted small" }, "Dá para pôr um ponto exato na fila também: clique nele no mapa e escolha \"Depois, ir até aqui\"."));
    return parts;
  }
  /** O pedaço do painel "Você está aqui" com a viagem: em andamento, parada, ou a lista de lugares. */
  function travelParts() {
    const parts = [el("h3", {}, icon("footprints"), "Viajar a pé")];
    if (!travel) return [...parts, el("p", { class: "muted small" }, "Carregando…")];
    if (!travel.bot && !waiting) parts.push(el("p", { class: "travel-note bad" }, icon("ban"), el("span", {}, "O bot não está respondendo agora (pode estar reiniciando). A viagem que já estava andando continua quando ele voltar.")));
    const note = resultNode();
    if (note) parts.push(note);
    if (waiting) return parts;
    const trip = travel.viagem;
    if (trip && trip.andando) {
      parts.push(el("p", {}, "Viajando até ", el("strong", {}, trip.destino), "."));
      parts.push(el("p", { class: "muted", id: "travel-eta" }, "…"));
      if (trip.total) parts.push(el("div", { class: "travel-progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" }, el("span", { id: "travel-bar", style: "width:0" })), el("p", { class: "muted small", id: "travel-share" }, ""));
      parts.push(el("p", { class: "muted small" }, el("span", { id: "travel-steps" }, ""), repelLine(travel)));
      parts.push(...queueParts(trip));
      parts.push(el("p", { class: "travel-note" }, icon("message-square-quote"), el("span", {}, (trip.conversa ? "A conversa já adiantou " + duration(trip.conversa) + " desta viagem. " : "") + "Cada mensagem sua no chat do Discord adianta a viagem em 15 s, e responder ou mencionar alguém vale 30 s (uma a cada 30 s).")));
      parts.push(el("div", { class: "travel-actions" }, el("button", { type: "button", class: "btn", onclick: () => send("cancelar") }, icon("x"), el("span", {}, "Cancelar viagem")), repelPicker("Usar Repel…", { acao: "repel" })));
      parts.push(el("p", { class: "hint" }, icon("info"), el("span", {}, "Quando algo acontecer no caminho (Pokémon selvagem, treinador, cena), o bot te marca no Discord.")));
      setTimeout(() => updateTripTexts(tripNow()), 0);
      return parts;
    }
    if (trip) {
      parts.push(el("p", {}, "A viagem até ", el("strong", {}, trip.destino), " está parada. Se algo aconteceu no caminho, resolva no Discord e continue."));
      parts.push(el("p", { class: "muted small" }, repelLine(travel)));
      parts.push(...queueParts(trip));
      parts.push(el("div", { class: "travel-actions" }, el("button", { type: "button", class: "btn primary", onclick: () => send("continuar") }, icon("footprints"), el("span", {}, "Continuar viagem")), el("button", { type: "button", class: "btn", onclick: () => send("cancelar") }, icon("x"), el("span", {}, "Cancelar")), travel.repelAtivo > 0 ? null : repelPicker("Continuar com Repel…", { acao: "continuar" })));
      return parts;
    }
    if (!travel.canal) return [...parts, el("p", { class: "muted" }, "Abra o jogo com .jogar num canal do Discord primeiro: os avisos da viagem vão para lá.")];
    if (!travel.podeViajar) return [...parts, el("p", { class: "muted" }, "Daqui não dá para começar uma viagem. Saia para uma rua, rota ou caverna no jogo.")];
    if (!travel.lugares.length) return [...parts, el("p", { class: "hint" }, icon("map-pin"), el("span", {}, "Clique em qualquer ponto do mapa e escolha Viajar até aqui. Ainda não há lugar visitado aonde dê para chegar a pé daqui."))];
    parts.push(el("p", { class: "muted small" }, "A viagem anda na mesma velocidade de andar pelo jogo (correndo, surfando ou de Bicycle quando dá). A viagem anda sozinha no bot."));
    parts.push(el("p", { class: "hint" }, icon("map-pin"), el("span", {}, "Clique em qualquer ponto do mapa (ou use o botão direito) e escolha Viajar até aqui. Vale até para lugares que você ainda não visitou, se o caminho já estiver aberto no seu jogo.")));
    parts.push(el("div", { class: "places" }, travel.lugares.map((place) => el("button", { type: "button", onclick: () => showPlan(place.chave) }, icon("map-pin"), place.nome + " · " + duration(place.ms)))));
    return parts;
  }
  /** Antes de partir: o caminho desenhado, o tempo, os passos e o Repel. */
  function showPlan(key) {
    planFor("?lugar=" + encodeURIComponent(key));
  }
  /** Mostra o trajeto inteiro na tela (o que fica nesta vista), como o Google Maps faz antes de partir. */
  function fitRoute(points) {
    const here = points.filter((point) => point.v === view.id);
    if (!here.length) return;
    const xs = here.map((point) => point.x);
    const ys = here.map((point) => point.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const fit = Math.min(viewport.clientWidth / (x1 - x0 + 96), visibleHeight() / (y1 - y0 + 96));
    const { min } = limits();
    zoom = Math.max(min, Math.min(zoom, snap(fit)));
    centerOn((x0 + x1) / 2, (y0 + y1) / 2);
  }
  /** O ponto exato clicado no mapa (a vista e os pixels): o bot leva até aquele bloco. */
  function showPoint(point) {
    planFor("?ponto=" + encodeURIComponent(point.view + "," + Math.floor(point.x) + "," + Math.floor(point.y)));
  }
  function planFor(query) {
    selected = null;
    markSelected();
    openSheet();
    panel.replaceChildren(head("footprints", "you", "Viagem", "Calculando o caminho…"));
    loadTravel(query).then(() => {
      const plan = travel && travel.plano;
      const back = el("button", { type: "button", class: "btn", onclick: () => { if (!(travel && travel.viagem)) route = null; altRoutes = []; closePointMenu(); drawTravel(); showMe(); } }, icon("x"), el("span", {}, "Cancelar"));
      if (!plan) {
        panel.replaceChildren(head("footprints", "you", "Viagem", (travel && travel.planoErro) || "Não dá para chegar lá daqui agora."), el("p", {}, back));
        return;
      }
      if (plan.fila) {
        const parts = [head("footprints", "you", "Depois: " + plan.nome, "Fila de destinos da viagem")];
        const note = resultNode();
        if (note) parts.push(note);
        if (plan.cheia) parts.push(el("p", { class: "muted" }, "A fila já está cheia (3 destinos). Limpe a fila no painel da viagem para trocar."));
        else parts.push(el("p", {}, "Você está viajando agora. Este ponto entra na fila: quando a viagem chegar (no destino atual e nos que já estão na fila), ela segue sozinha até aqui."));
        parts.push(el("div", { class: "travel-actions" }, plan.cheia ? null : el("button", { type: "button", class: "btn primary", onclick: () => send("fila", { lugar: plan.chave }) }, icon("plus"), el("span", {}, "Pôr na fila")), back));
        panel.replaceChildren(...parts);
        return;
      }
      const rotas = plan.rotas && plan.rotas.length ? plan.rotas : [plan];
      let chosen = rotas.find((rota) => rota.via === plan.via) || rotas[0];
      fitRoute(rotas.flatMap((rota) => rota.caminho));
      // como no Google Maps: os trajetos possíveis em cima (o escolhido em azul no mapa, os outros em cinza), o botão
      // de partir logo embaixo e, por último, o que tem no caminho escolhido
      const render = () => {
        route = chosen.caminho;
        altRoutes = rotas.filter((rota) => rota !== chosen).map((rota) => rota.caminho);
        drawTravel();
        const parts = [head("footprints", "you", "Viagem até " + plan.nome, chosen.nomes.join(" → "))];
        if (rotas.length > 1) parts.push(el("p", { class: "muted small" }, "Escolha o trajeto:"));
        parts.push(
          el(
            "div",
            { class: "routes", role: "radiogroup", "aria-label": "Trajetos" },
            rotas.map((rota) => {
              const facts = [rota.passos.toLocaleString("pt-BR") + " passos", rota.previa ? (rota.previa.mato ? rota.previa.mato + " no mato" : "sem mato") : null, rota.previa ? (rota.previa.treinadores.length ? rota.previa.treinadores.length + (rota.previa.treinadores.length === 1 ? " treinador" : " treinadores") : "sem treinadores") : null].filter(Boolean);
              return el(
                "button",
                { type: "button", role: "radio", class: "route-opt" + (rota === chosen ? " on" : ""), "aria-checked": String(rota === chosen), onclick: () => { chosen = rota; render(); } },
                el("span", { class: "route-name" }, rota.rotulo || "Trajeto"),
                el("strong", { class: "route-time" }, "~" + duration(rota.ms)),
                el("span", { class: "route-facts" }, facts.join(" · ")),
              );
            }),
          ),
        );
        const error = travel && travel.resultado && travel.resultado.erro && clock() - travel.resultado.at < 60000 ? resultNode() : null;
        if (error) parts.push(error);
        parts.push(el("div", { class: "travel-actions" }, el("button", { type: "button", class: "btn primary", onclick: () => send("partir", { lugar: plan.chave, ...(chosen.via ? { via: chosen.via } : {}) }, plan.nome) }, icon("footprints"), el("span", {}, "Partir")), repelPicker("Partir com Repel…", { acao: "partir", lugar: plan.chave, ...(chosen.via ? { via: chosen.via } : {}) }, plan.nome), back));
        parts.push(el("p", { class: "muted small" }, repelLine(travel)));
        if (chosen.previa) parts.push(previewNode(chosen.previa));
        panel.replaceChildren(...parts);
      };
      render();
    });
  }
  /** O que tem no caminho, como as paradas de um trajeto: treinadores, cenas, mato, cavernas e Centros. */
  function previewNode(preview) {
    const goTo = (point) => {
      if (!point) return;
      if (point.v !== view.id) openView(point.v, { x: point.x, y: point.y, flash: true });
      else {
        centerOn(point.x, point.y);
        flashAt(point.x, point.y);
      }
    };
    const rows = [];
    const row = (iconName, title, detail, extra) => rows.push(el("li", {}, el("span", { class: "act-ic" }, icon(iconName)), el("div", {}, el("strong", {}, title), detail ? el("p", { class: "muted small" }, detail) : null, extra || null)));
    if (preview.treinadores.length) {
      const chips = el("div", { class: "places" }, preview.treinadores.map((trainer) => el("button", { type: "button", onclick: () => goTo(trainer.ponto) }, icon("swords"), trainer.nome + " · " + trainer.lugar)));
      row("swords", preview.treinadores.length + (preview.treinadores.length === 1 ? " treinador vê o caminho" : " treinadores veem o caminho"), "Cada um para a viagem para uma batalha. Em Opções, Evitar treinadores desvia quando dá.", chips);
    } else row("swords", "Nenhum treinador no caminho", "Os treinadores que você ainda não enfrentou não enxergam este caminho.");
    if (preview.cenas.length) row("clapperboard", preview.cenas.length === 1 ? "Uma cena da história no caminho" : preview.cenas.length + " cenas da história no caminho", "A viagem para ali e a cena continua no Discord: " + [...new Set(preview.cenas.map((scene) => scene.lugar))].join(", ") + ".");
    if (preview.mato) row("sprout", preview.mato.toLocaleString("pt-BR") + " passos com Pokémon selvagem", "Em " + preview.selvagens.join(", ") + ". Um Repel evita os mais fracos que o primeiro da equipe.");
    else row("sprout", "Sem mato no caminho", "Nenhum Pokémon selvagem deve aparecer.");
    if (preview.cavernas.length) row("mountain", preview.cavernas.length === 1 ? "Passa por uma caverna" : "Passa por " + preview.cavernas.length + " cavernas", preview.cavernas.join(", ") + ".");
    if (preview.centros.length) row("heart-pulse", preview.centros.length === 1 ? "Um Centro Pokémon no caminho" : preview.centros.length + " Centros Pokémon no caminho", preview.centros.join(", ") + ". Com a equipe fraca, a viagem para no primeiro para curar.");
    return el("div", { class: "route-preview" }, el("h3", {}, icon("route"), "No caminho"), el("ul", { class: "acts" }, rows));
  }
  /** Manda o pedido e espera o bot responder (ele busca a cada 3 s). */
  /** O pedido vai pelo WebSocket (com resposta) e, se ele caiu, pelo POST de sempre. */
  function postTravel(body) {
    const store = window.SlideDexLive;
    const viaPost = () => fetch("/api/eu/viagem", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((response) => response.json().catch(() => ({})));
    return store && store.open ? store.request("viagem", body).then((reply) => reply.body || {}, viaPost) : viaPost();
  }
  function send(acao, extra = {}, name = "") {
    const body = { acao, ...extra };
    delete body.acao;
    postTravel({ acao, ...body })
      .then((reply) => {
        if (!reply.ok) {
          travel = { ...(travel || {}), resultado: { id: "", erro: reply.erro || "Não deu para enviar o pedido.", at: clock() } };
          showMe();
          renderTripCard();
          return;
        }
        const id = reply.pedido.id;
        waiting = { id, since: Date.now(), acao, nome: name };
        if (acao === "partir") follow = true;
        showMe();
        // no celular o painel desce: o mapa com o caminho e o cartão da viagem ficam à vista
        if (acao === "partir" && mobile.matches) panelWrap.classList.remove("open");
        renderTripCard();
        // a resposta do bot chega pelos eventos ao vivo (às vezes antes desta resposta); sem eles, pergunta a cada 1,5 s
        if (lastResult && lastResult.id === id) {
          finishWaiting();
          return;
        }
        const tick = () => {
          if (!waiting || waiting.id !== id) return;
          loadTravel("?leve=1").then(() => {
            if (!waiting || waiting.id !== id) return;
            if ((travel && travel.resultado && travel.resultado.id === id) || Date.now() - waiting.since >= 45000) finishWaiting();
            else setTimeout(tick, streamOpen ? 8000 : 1500);
          });
        };
        setTimeout(tick, streamOpen ? 8000 : 1500);
      })
      .catch(() => {});
  }
  /** A resposta do bot ao pedido chegou: a viagem e o painel como ficaram (o mapa e a posição vêm pelo progresso salvo). */
  function finishWaiting() {
    waiting = null;
    loadTravel().then(() => {
      showMe();
      renderTripCard();
    });
  }
  /** O caminho por cima do mapa (só o trecho deste lugar) e o boneco onde ele está agora na viagem. */
  /** Os passos até cada ponto do caminho (um por bloco; trocar de mapa também é um passo). */
  function stepCounts(path) {
    let steps = 0;
    path.forEach((point, index) => {
      const before = path[index - 1];
      if (before) steps += before.v === point.v ? Math.max(1, Math.round((Math.abs(point.x - before.x) + Math.abs(point.y - before.y)) / 16)) : 1;
      point.s = steps;
    });
  }
  /** Os pedaços do caminho que ficam nesta vista, com a linha já andada de cada um (atualizada enquanto ele anda). */
  let trailRuns = [];
  /** Os outros trajetos possíveis (antes de partir), em cinza por baixo do escolhido. */
  let altRoutes = [];
  function drawTravel() {
    if (!view) return;
    for (const node of stage.querySelectorAll(".trail, .walker, .trail-end")) node.remove();
    trailRuns = [];
    if (!route || !route.length) return;
    if (travel && travel.viagem) altRoutes = [];
    for (const alt of altRoutes) {
      const runs = [];
      let run = null;
      for (const point of alt) {
        if (point.v !== view.id) {
          run = null;
          continue;
        }
        if (!run) runs.push((run = []));
        run.push(point.x + "," + point.y);
      }
      if (!runs.length) continue;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "trail alt");
      svg.setAttribute("width", String(view.width));
      svg.setAttribute("height", String(view.height));
      svg.setAttribute("viewBox", "0 0 " + view.width + " " + view.height);
      for (const points of runs) {
        for (const kind of ["casing", "rest"]) {
          const node = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          node.setAttribute("class", kind);
          node.setAttribute("points", points.join(" "));
          svg.append(node);
        }
      }
      stage.append(svg);
    }
    const moving = Boolean(travel && travel.viagem && travel.viagem.andando && travel.viagem.caminho === route);
    let current = null;
    route.forEach((point, index) => {
      if (point.v !== view.id) {
        current = null;
        return;
      }
      if (!current) trailRuns.push((current = { from: index, points: [] }));
      current.points.push(point);
    });
    if (trailRuns.length) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "trail" + (moving ? " moving" : ""));
      svg.setAttribute("width", String(view.width));
      svg.setAttribute("height", String(view.height));
      svg.setAttribute("viewBox", "0 0 " + view.width + " " + view.height);
      const line = (kind, points) => {
        const node = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
        node.setAttribute("class", kind);
        node.setAttribute("points", points);
        svg.append(node);
        return node;
      };
      for (const run of trailRuns) {
        const points = run.points.map((point) => point.x + "," + point.y).join(" ");
        line("casing", points);
        line("rest", points);
        run.done = moving ? line("done", "") : null;
      }
      stage.append(svg);
    }
    const last = route[route.length - 1];
    if (last.v === view.id) stage.append(el("div", { class: "trail-end", style: "left:" + last.x + "px;top:" + last.y + "px", title: "Destino" }, icon("flag")));
    lastDone = "";
    const now = tripNow();
    placeWalker(now);
    updateTrail(now);
  }
  let lastDone = "";
  /** A linha cinza vai do começo do caminho até o boneco. */
  function updateTrail(now) {
    if (!now) return;
    const key = now.index + ":" + Math.round(now.spot.x) + ":" + Math.round(now.spot.y);
    if (key === lastDone) return;
    lastDone = key;
    for (const run of trailRuns) {
      if (!run.done) continue;
      const end = now.index - run.from;
      if (end < 0) {
        run.done.setAttribute("points", "");
        continue;
      }
      const points = run.points.slice(0, end + 1).map((point) => point.x + "," + point.y);
      if (end + 1 < run.points.length && now.spot.v === view.id) points.push(now.spot.x.toFixed(1) + "," + now.spot.y.toFixed(1));
      run.done.setAttribute("points", points.join(" "));
    }
  }
  /**
   * Onde a viagem está agora, pelo relógio do servidor (o bot anda no mesmo ritmo): o ponto do caminho, o boneco entre
   * dois pontos, os passos andados e quanto falta para chegar.
   */
  function tripNow() {
    const trip = travel && travel.viagem;
    if (!trip || !trip.andando || !trip.caminho || !trip.caminho.length) return null;
    const path = trip.caminho;
    const now = clock();
    // o mesmo cálculo dos outros jogadores viajando: o tempo de um bloco faz a caminhada andar no mesmo ritmo
    const spot = pathSpot(trip, now);
    const index = spot.index;
    const from = path[index];
    const to = path[index + 1];
    const walked = (from.s ?? index) + (to ? ((to.s ?? index + 1) - (from.s ?? index)) * (spot.k || 0) : 0);
    return {
      trip,
      index,
      spot,
      steps: Math.round((trip.passos || 0) + walked),
      left: trip.chegada ? Math.max(0, trip.chegada - now) : null,
      // passou da hora da próxima parada antes da chegada: algo apareceu no caminho (o bot avisa em instantes)
      stopped: spot.stopped,
    };
  }
  function walkerSpot() {
    const now = tripNow();
    return now ? now.spot : null;
  }
  let walker = null;
  /** O boneco andando (e o alfinete "Você está aqui" junto com ele). */
  function placeWalker(now = tripNow()) {
    const spot = view && now ? now.spot : null;
    if (!spot || spot.v !== view.id) {
      if (walker) walker.remove();
      walker = null;
      return;
    }
    const form = FORMS[spot.forma] || FORMS[""];
    const src = spriteUrl({ menina: me && me.menina, visual: me && me.visual }, spot.lado, spot.forma, true);
    if (!walker || !walker.isConnected) {
      if (walker) walker.remove();
      walker = el("div", { class: "walker", title: "Você, viajando", role: "img", "aria-label": "Você" }, el("span", { class: "walker-sprite" }));
      stage.append(walker);
      for (const person of people.values()) if (person.data.voce && person.node) person.node.style.display = "none";
    }
    // a tira da caminhada do jogo (passo, parado, outro passo, parado), de Bicycle ou surfando onde a viagem vai assim
    const body = walker.firstChild;
    const url = 'url("' + src + '")';
    if (body.style.backgroundImage !== url) {
      body.style.backgroundImage = url;
      body.style.width = walker.style.width = form.w + "px";
      body.style.height = walker.style.height = form.h + "px";
      body.style.setProperty("--w", form.w + "px");
      body.style.setProperty("--n", String(form.n));
    }
    const moving = (Boolean(spot.passo) && !now.stopped) || spot.forma === "surf";
    walker.classList.toggle("moving", moving);
    if (moving) {
      const cycle = (spot.forma === "surf" ? 1600 : Math.round(Math.min(1600, Math.max(240, spot.passo * 2)))) + "ms";
      if (body.style.animationDuration !== cycle) body.style.animationDuration = cycle;
    }
    walker.style.transform = "translate(" + (spot.x - 8 + form.dx).toFixed(2) + "px," + (spot.y - 8 + form.dy).toFixed(2) + "px)";
    const you = stage.querySelector(".mk.you");
    if (you) {
      you.style.left = Math.round(spot.x - 8) + "px";
      you.style.top = Math.round(spot.y - 8) + "px";
    }
  }
  /**
   * O cartão da viagem em cima do mapa, como o do GPS: para onde, quanto falta (contando), a barra do caminho, Seguir
   * e Cancelar. Aparece também logo depois do Partir, para desfazer se escolheu o lugar errado.
   */
  const tripCard = el("div", { class: "trip-card", role: "status", "aria-live": "polite" });
  tripCard.hidden = true;
  viewport.append(tripCard);
  function renderTripCard() {
    const trip = travel && travel.viagem;
    const leaving = Boolean(waiting && waiting.acao === "partir" && !trip);
    if (!personal() || (!trip && !leaving)) {
      tripCard.hidden = true;
      tripCard.replaceChildren();
      return;
    }
    const busy = Boolean(waiting && !leaving);
    const button = (label, iconName, action, primary) => el("button", { type: "button", class: "btn" + (primary ? " primary" : ""), onclick: action, ...(busy ? { disabled: "" } : {}) }, icon(iconName), el("span", {}, label));
    const parts = [];
    if (leaving) {
      parts.push(el("p", { class: "trip-title" }, icon("footprints"), el("span", {}, "Saindo para " + (waiting.nome || "o destino") + "…")));
      parts.push(el("p", { class: "trip-sub" }, "O bot começa a viagem em alguns segundos. Escolheu errado? Cancele."));
      parts.push(el("div", { class: "trip-actions" }, button("Cancelar", "x", () => send("cancelar"))));
    } else if (trip.andando) {
      parts.push(el("p", { class: "trip-title" }, icon("navigation"), el("span", {}, trip.destino)));
      parts.push(el("div", { class: "trip-row" }, el("p", { class: "trip-time" }, el("strong", { id: "trip-left" }, "…"), el("span", { id: "trip-at" }, "")), el("div", { class: "trip-actions" }, button("Seguir", "locate-fixed", () => { follow = true; goToMe(); if (mobile.matches) panelWrap.classList.remove("open"); }), button("Cancelar", "x", () => send("cancelar")))));
      if (trip.total) parts.push(el("div", { class: "travel-progress" }, el("span", { id: "trip-bar" })));
      parts.push(el("p", { class: "trip-sub", id: "trip-steps" }, ""));
    } else {
      parts.push(el("p", { class: "trip-title" }, icon("pause"), el("span", {}, "Viagem parada: " + trip.destino)));
      parts.push(el("p", { class: "trip-sub" }, "Algo apareceu no caminho. Resolva no Discord e continue daqui."));
      parts.push(el("div", { class: "trip-actions" }, button("Continuar", "footprints", () => send("continuar"), true), button("Cancelar", "x", () => send("cancelar"))));
    }
    if (busy) parts.push(el("p", { class: "trip-sub" }, icon("hourglass"), el("span", {}, waiting.acao === "cancelar" ? " Cancelando…" : " Esperando o bot…")));
    tripCard.replaceChildren(...parts);
    tripCard.hidden = false;
    updateTripTexts(tripNow());
  }
  /** Os números da viagem (no cartão em cima do mapa e no painel), contando a cada segundo. */
  function updateTripTexts(now) {
    if (!now) return;
    const { trip } = now;
    const set = (id, text) => {
      const node = document.getElementById(id);
      if (node && node.textContent !== text) node.textContent = text;
    };
    const share = trip.total ? Math.min(100, (now.steps / trip.total) * 100) : 0;
    for (const id of ["trip-bar", "travel-bar"]) {
      const bar = document.getElementById(id);
      if (bar) bar.style.width = share.toFixed(1) + "%";
    }
    const steps = now.steps.toLocaleString("pt-BR") + (trip.total ? " de " + trip.total.toLocaleString("pt-BR") : "") + " passos";
    if (now.stopped) {
      set("trip-left", "Parando…");
      set("trip-at", "algo apareceu no caminho");
      set("travel-eta", "Algo apareceu no caminho. O bot avisa no Discord em instantes.");
    } else {
      set("trip-left", now.left ? countdown(now.left) : "Chegando…");
      set("trip-at", trip.chegada ? "chega às " + clockAt(trip.chegada) : "");
      set("travel-eta", trip.chegada ? "Chegada prevista às " + clockAt(trip.chegada) + " (faltam " + countdown(now.left) + "), se nada aparecer no caminho." : "Chegando…");
    }
    set("trip-steps", steps + (trip.total ? " · " + Math.floor(share) + "%" : ""));
    set("travel-share", Math.floor(share) + "% do caminho");
    set("travel-steps", steps + " andados. ");
  }
  /** O mapa segue o boneco (só mexe quando ele sai do meio da tela, para não ficar tremendo). */
  function followWalker(spot) {
    if (!view || spot.v !== view.id) {
      if (data.views[spot.v] && view && spot.v !== view.id) openView(spot.v, { x: spot.x, y: spot.y });
      return;
    }
    const sx = tx + spot.x * zoom;
    const sy = ty + spot.y * zoom;
    const width = viewport.clientWidth;
    const height = visibleHeight();
    if (Math.abs(sx - width / 2) > width * 0.12 || Math.abs(sy - height / 2) > height * 0.12) {
      tx += (width / 2 - sx) * 0.08;
      ty += (height / 2 - sy) * 0.08;
      clampPan();
      apply();
    }
  }
  let nextCheck = 0;
  let textsAt = 0;
  let pollAt = 0;
  function tripFrame(time) {
    requestAnimationFrame(tripFrame);
    if (document.hidden || !travel || !travel.viagem || !travel.viagem.andando) return;
    const now = tripNow();
    if (!now) return;
    placeWalker(now);
    if (follow) followWalker(now.spot);
    if (time - textsAt > 200) {
      textsAt = time;
      updateTrail(now);
      updateTripTexts(now);
    }
    // sem os eventos ao vivo: busca a viagem a cada 3 s (a conversa adianta, as paradas chegam)
    if (!streamOpen && time - pollAt > 3000 && !waiting) {
      pollAt = time;
      loadTravel("?leve=1");
    }
    // passou da hora da parada ou da chegada: o bot já andou, busca o progresso de novo
    if (travel.viagem.ate && clock() > travel.viagem.ate + 5000 && Date.now() > nextCheck && !waiting) {
      nextCheck = Date.now() + 30000;
      refresh();
    }
  }
  requestAnimationFrame(tripFrame);

  // O seletor de lugar: as cidades e as rotas de Kanto (cada uma com os prédios e andares de dentro), e as
  // Sevii Islands, cada ilha com os seus lugares. Dá para buscar digitando e andar com as setas do teclado.
  const CITY_ORDER = ["PALLET_TOWN", "VIRIDIAN_CITY", "PEWTER_CITY", "CERULEAN_CITY", "VERMILION_CITY", "LAVENDER_TOWN", "CELADON_CITY", "SAFFRON_CITY", "FUCHSIA_CITY", "CINNABAR_ISLAND", "INDIGO_PLATEAU"];
  const ISLANDS = [
    ["One Island", /^MAP_(ONE_ISLAND|MT_EMBER)/],
    ["Two Island", /^MAP_TWO_ISLAND/],
    ["Three Island", /^MAP_THREE_ISLAND/],
    ["Four Island", /^MAP_FOUR_ISLAND/],
    ["Five Island", /^MAP_FIVE_ISLAND/],
    ["Six Island", /^MAP_SIX_ISLAND/],
    ["Seven Island", /^MAP_(SEVEN_ISLAND|TRAINER_TOWER)/],
  ];
  let current = "";
  let pickerGroups = [];
  let active = -1;
  const fold = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function buildPicker() {
    const region = data.views[data.region];
    const children = {};
    for (const [child, parent] of Object.entries(parents)) (children[parent.view] = children[parent.view] || []).push(child);
    const tree = (id, depth, into, seen) => {
      for (const child of children[id] || []) {
        if (seen.has(child)) continue;
        seen.add(child);
        into.push({ value: child, label: data.views[child].label, depth });
        tree(child, depth + 1, into, seen);
      }
    };
    // cada prédio de Kanto vai para a cidade ou rota onde fica a porta dele
    const byArea = new Map();
    const placed = new Set();
    for (const child of children[data.region] || []) {
      const door = parents[child];
      const area = areaAt(door.x, door.y, region);
      if (!area) continue;
      const list = byArea.get(area.label) || [];
      list.push({ value: child, label: data.views[child].label, depth: 1 });
      placed.add(child);
      tree(child, 2, list, placed);
      byArea.set(area.label, list);
    }
    const seenAreas = new Set();
    const areas = region.areas.filter((area) => !area.soon && !seenAreas.has(area.label) && seenAreas.add(area.label));
    const route = (area) => Number((/ROUTE(\d+)/.exec(area.map) || [])[1]);
    const cityIndex = (area) => {
      const index = CITY_ORDER.findIndex((key) => area.map.includes(key));
      return index < 0 ? CITY_ORDER.length : index;
    };
    const entriesOf = (area) => [{ value: "a:" + area.map, label: area.label, depth: 0, area: true }, ...(byArea.get(area.label) || [])];
    const cities = areas.filter((area) => !route(area)).sort((a, b) => cityIndex(a) - cityIndex(b));
    const routes = areas.filter((area) => route(area)).sort((a, b) => route(a) - route(b));
    const groups = [
      { title: "Cidades", icon: "house", entries: cities.flatMap(entriesOf) },
      { title: "Rotas", icon: "footprints", entries: routes.flatMap(entriesOf) },
    ];
    // Sevii Islands: não estão no mapa de Kanto; cada ilha abre como um mapa próprio
    const rest = Object.keys(data.views).filter((id) => id !== data.region && !placed.has(id) && !parents[id] && !/PROTOTYPE/.test(id));
    for (const [title, pattern] of ISLANDS) {
      const ids = rest.filter((id) => pattern.test(id));
      if (!ids.length) continue;
      const list = [];
      const seen = new Set();
      // a cidade da ilha com os prédios dela (e o 2º andar de cada um); depois o resto da ilha em ordem alfabética
      const add = (id, depth, levels) => {
        if (seen.has(id)) return;
        seen.add(id);
        list.push({ value: id, label: data.views[id].label, depth });
        if (!levels) return;
        for (const marker of data.views[id].markers) {
          const next = marker.go && marker.go.view;
          if (next && ids.includes(next)) add(next, depth + 1, levels - 1);
        }
      };
      const town = ids.find((id) => id === "MAP_" + title.toUpperCase().replace(" ", "_"));
      if (town) add(town, 0, 2);
      const byName = (a, b) => data.views[a].label.localeCompare(data.views[b].label, "pt-BR", { numeric: true });
      for (const id of [...ids].sort(byName)) add(id, town ? 1 : 0, 0);
      groups.push({ title, subtitle: "Sevii Islands", icon: "waves", entries: list });
    }
    pickerGroups = groups;
  }

  function renderPicker() {
    const query = fold(jumpQuery.value.trim());
    const parts = [];
    for (const group of pickerGroups) {
      const whole = query && fold(group.title + " " + (group.subtitle || "")).includes(query);
      // buscando, uma cidade que bate traz junto os lugares de dentro dela
      let keepArea = false;
      const entries = group.entries.filter((entry) => {
        if (!query || whole) return true;
        if (entry.depth === 0) keepArea = fold(entry.label).includes(query);
        return keepArea || fold(entry.label).includes(query);
      });
      if (!entries.length) continue;
      parts.push(el("div", { class: "pick-head" }, icon(group.icon), el("span", {}, group.title), group.subtitle ? el("small", {}, group.subtitle) : null));
      for (const entry of entries) {
        parts.push(
          el(
            "button",
            { type: "button", role: "option", class: "pick-item" + (entry.area ? " area" : "") + (entry.value === current ? " here" : ""), style: "--depth:" + entry.depth, "data-value": entry.value, "aria-selected": entry.value === current ? "true" : "false", onclick: () => choose(entry.value) },
            icon(entry.area ? "map-pin" : entry.depth ? "door-open" : "map"),
            el("span", {}, entry.label),
          ),
        );
      }
    }
    if (!parts.length) parts.push(el("p", { class: "pick-empty" }, "Nenhum lugar com esse nome."));
    jumpList.replaceChildren(...parts);
    active = -1;
  }

  function items() {
    return [...jumpList.querySelectorAll(".pick-item")];
  }
  function highlight(index) {
    const list = items();
    if (!list.length) return;
    active = (index + list.length) % list.length;
    list.forEach((node, at) => node.classList.toggle("active", at === active));
    list[active].scrollIntoView({ block: "nearest" });
  }

  function openPicker() {
    jumpPop.hidden = false;
    jump.setAttribute("aria-expanded", "true");
    jumpQuery.value = "";
    renderPicker();
    const here = jumpList.querySelector(".pick-item.here");
    if (here) {
      here.scrollIntoView({ block: "center" });
      highlight(items().indexOf(here));
    }
    if (!touch) jumpQuery.focus();
  }
  function closePicker() {
    jumpPop.hidden = true;
    jump.setAttribute("aria-expanded", "false");
  }

  function choose(value) {
    closePicker();
    if (!value) return;
    if (value.startsWith("a:")) {
      const region = data.views[data.region];
      const area = region.areas.find((entry) => entry.map === value.slice(2));
      if (view.id !== data.region) openView(data.region, { ...centerOf(area), area: true }, "push");
      else {
        centerOn(...Object.values(centerOf(area)));
        showArea(area);
        setUrl(area.map);
        current = value;
        jumpLabel.textContent = area.label;
      }
    } else openView(value, undefined, "push");
  }

  function fillJump() {
    buildPicker();
    jump.addEventListener("click", () => (jumpPop.hidden ? openPicker() : closePicker()));
    jumpQuery.addEventListener("input", () => {
      renderPicker();
      if (jumpQuery.value.trim()) highlight(0);
    });
    jumpPop.addEventListener("keydown", (event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        highlight(active + (event.key === "ArrowDown" ? 1 : -1));
      } else if (event.key === "Enter") {
        const node = items()[active];
        if (node) {
          event.preventDefault();
          choose(node.dataset.value);
        }
      } else if (event.key === "Escape") {
        closePicker();
        jump.focus();
      }
    });
    document.addEventListener("pointerdown", (event) => {
      if (!jumpPop.hidden && !event.target.closest("#picker")) closePicker();
    });
  }

  // arrastar, pinça e roda do mouse
  const pointers = new Map();
  let moved = false;
  let start = null;
  let pinch = null;
  const onControls = (event) => Boolean(event.target.closest(".map-tools, .map-status, .trip-card"));
  viewport.addEventListener("pointerdown", (event) => {
    if (onControls(event)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      moved = false;
      start = { x: event.clientX, y: event.clientY, tx, ty };
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const rect = viewport.getBoundingClientRect();
      const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      pinch = { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom, ix: (mid.x - tx) / zoom, iy: (mid.y - ty) / zoom, mid };
      pinching = true;
      moved = true;
      follow = false;
      start = null;
      viewport.classList.add("dragging");
    }
  });
  viewport.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const rect = viewport.getBoundingClientRect();
    if (pointers.size >= 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const { min, max } = limits();
      pinch.mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
      zoom = Math.min(max * 1.15, Math.max(min * 0.85, pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.distance)));
      tx = pinch.mid.x - pinch.ix * zoom;
      ty = pinch.mid.y - pinch.iy * zoom;
      apply();
      return;
    }
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    if (!moved) {
      moved = true;
      follow = false;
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
      const { mid } = pinch;
      pinch = null;
      pinching = false;
      zoomAt(snap(zoom), mid.x, mid.y, true);
      // o dedo que ficou continua arrastando dali, sem pular
      const rest = [...pointers.values()][0];
      if (rest) start = { x: rest.x, y: rest.y, tx, ty };
    }
    if (pointers.size === 0) {
      start = null;
      viewport.classList.remove("dragging");
      setTimeout(() => (moved = false), 0);
    }
  };
  viewport.addEventListener("pointerup", end);
  viewport.addEventListener("pointercancel", end);
  /** O menu do ponto clicado (estilo janela do jogo): viajar até ali, ver o lugar ou fechar. Fica preso ao mapa. */
  let pointMenu = null;
  function closePointMenu() {
    if (pointMenu) pointMenu.remove();
    pointMenu = null;
    for (const node of stage.querySelectorAll(".ctx-pin")) node.remove();
  }
  function openPointMenu(point, area) {
    closePointMenu();
    const px = area.x + Math.floor((point.x - area.x) / 16) * 16 + 8;
    const py = area.y + Math.floor((point.y - area.y) / 16) * 16 + 8;
    stage.append(el("div", { class: "ctx-pin", style: "left:" + px + "px;top:" + py + "px" }));
    const options = [];
    const option = (label, action, primary) => options.push(el("button", { type: "button", class: "ctx-opt" + (primary ? " primary" : ""), onclick: (event) => { event.stopPropagation(); closePointMenu(); action(); } }, label));
    let note = null;
    if (!travel) note = "Carregando a viagem…";
    else if (travel.pedido || waiting) note = "Esperando o bot responder o último pedido.";
    else if (travel.viagem) {
      option("Depois, ir até aqui", () => showPoint(point), true);
      option("Cancelar a viagem", () => send("cancelar"));
    }
    else if (!travel.canal) note = "Abra o .jogar num canal do Discord primeiro.";
    else if (!travel.podeViajar) note = "Daqui não dá para começar uma viagem.";
    else option("Viajar até aqui", () => showPoint(point), true);
    option("Ver este lugar", () => showArea(area));
    option("Fechar", () => {});
    pointMenu = el("div", { class: "ctx", role: "menu", style: "left:" + px + "px;top:" + py + "px" }, el("p", { class: "ctx-title" }, area.label), note ? el("p", { class: "ctx-note" }, note) : null, options);
    pointMenu.addEventListener("click", (event) => event.stopPropagation());
    pointMenu.addEventListener("pointerdown", (event) => event.stopPropagation());
    stage.append(pointMenu);
    fitPointMenu(px, py);
    const first = pointMenu.querySelector(".ctx-opt");
    if (first) first.focus({ preventScroll: true });
  }
  /** O menu sempre inteiro na tela: sem espaço embaixo (ou à direita, ou com o painel do celular por cima), vai para o outro lado do ponto. */
  function fitPointMenu(px, py) {
    if (!pointMenu) return;
    const box = viewport.getBoundingClientRect();
    const bottom = box.top + visibleHeight() - 8;
    const right = box.right - 8;
    let rect = pointMenu.getBoundingClientRect();
    let left = px;
    let top = py;
    if (rect.bottom > bottom) top = py - rect.height / zoom;
    if (rect.right > right) left = px - (rect.width + 24) / zoom;
    pointMenu.style.left = left + "px";
    pointMenu.style.top = top + "px";
    rect = pointMenu.getBoundingClientRect();
    // ainda sobrando (tela pequena): encosta na borda
    if (rect.top < box.top + 8) pointMenu.style.top = top + (box.top + 8 - rect.top) / zoom + "px";
    if (rect.left < box.left + 8) pointMenu.style.left = left + (box.left + 8 - rect.left) / zoom + "px";
  }
  function clickMap(event, menu) {
    if (moved || event.target.closest(".mk, .ctx") || onControls(event)) return;
    const rect = viewport.getBoundingClientRect();
    const x = (event.clientX - rect.left - tx) / zoom;
    const y = (event.clientY - rect.top - ty) / zoom;
    const area = areaAt(x, y);
    clicked = area && !area.soon ? { view: view.id, x, y, map: area.map } : null;
    closePointMenu();
    if (!area) return;
    // no seu jogo, o clique abre o menu do ponto (viajar até ali); o painel mostra o lugar sem cobrir o mapa no celular
    if (clicked && personal() && travel) {
      openPointMenu(clicked, area);
      showArea(area, true);
    } else if (menu !== "only") showArea(area);
    if (view.id === data.region && !area.soon) setUrl(area.map);
  }
  viewport.addEventListener("click", (event) => clickMap(event));
  viewport.addEventListener("contextmenu", (event) => {
    if (!personal() || !travel || event.target.closest(".ctx")) return;
    event.preventDefault();
    clickMap(event, "only");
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
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && pointMenu) {
      closePointMenu();
      return;
    }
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
    const findMe = () => {
      if (!mine) toggle.querySelector("input").click();
      goToMe();
    };
    const locate = el("button", { type: "button", class: "chip locate", title: "Ir até onde você está (" + me.lugar + ")", onclick: findMe }, icon("locate-fixed"), el("span", {}, "Ir até mim"));
    // o mesmo botão flutuando junto do zoom (no celular a barra de cima fica escondida atrás do rolar)
    if (!document.getElementById("find-me")) refreshButton.parentElement.insertBefore(el("button", { type: "button", class: "tool find-me", id: "find-me", title: "Ir até mim", "aria-label": "Ir até mim", onclick: findMe }, icon("locate-fixed")), refreshButton);
    toggle.querySelector("input").addEventListener("change", (event) => {
      mine = event.target.checked;
      syncMarkers();
      const keep = { tx, ty, zoom };
      reloadImage();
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
        loadTravel();
        syncMarkers();
        setupMine();
        reloadImage();
        renderStage();
        // abrindo o mapa (sem um lugar na URL), ele já vai até você
        if (wantsMe || !new URLSearchParams(location.search).get("local")) goToMe();
        else if (selected) selectMarker(selected);
      })
      .catch(() => {});
  });

  /** A imagem do lugar atual de novo (outro momento da história, ou depois de um erro). */
  function reloadImage(keepVisible = false) {
    if (view.tiles) scheduleTiles();
    else loadRoomImage(view.id, keepVisible);
  }

  /** Atualizar: o progresso salvo pelo bot, quem está onde e a imagem, sem recarregar a página. */
  let refreshing = false;
  function refresh(retry = false) {
    if (refreshing) return;
    refreshing = true;
    refreshButton.classList.add("spin");
    // depois de um erro, pede as imagens de novo de verdade (sem o cache do navegador)
    if (retry || tileErrors) bust = Date.now() % 1e6;
    tileErrors = 0;
    hideStatus();
    const done = () => {
      refreshing = false;
      refreshButton.classList.remove("spin");
    };
    loadPlayers();
    if (me) loadTravel();
    const mineReady = me
      ? fetch("/api/eu/mapa", { credentials: "same-origin", cache: "no-store" })
          .then((response) => (response.ok ? response.json() : null))
          .then((reply) => {
            if (!reply || !reply.jogo) return;
            me = reply.jogo;
            syncMarkers();
            const locate = document.querySelector(".chip.locate");
            if (locate) locate.title = "Ir até onde você está (" + me.lugar + ")";
          })
          .catch(() => {})
      : Promise.resolve();
    mineReady.then(() => {
      const keep = { tx, ty, zoom };
      reloadImage(true);
      renderStage();
      ({ tx, ty, zoom } = keep);
      apply();
      if (selected) selectMarker(selected);
      setTimeout(done, 600);
    });
  }
  refreshButton.addEventListener("click", () => refresh());

  // celular: o painel é uma gaveta por cima do mapa (puxa pela alça); as camadas ficam num menu
  const handle = document.getElementById("sheet-handle");
  function openSheet() {
    if (mobile.matches) panelWrap.classList.add("open");
  }
  handle.addEventListener("click", () => panelWrap.classList.toggle("open"));
  const layersToggle = document.getElementById("layers-toggle");
  const layersBox = document.getElementById("layers");
  layersToggle.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = layersBox.classList.toggle("open");
    layersToggle.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (event) => {
    if (!layersBox.classList.contains("open") || event.target.closest("#layers")) return;
    layersBox.classList.remove("open");
    layersToggle.setAttribute("aria-expanded", "false");
  });
  // o mapa ocupa o resto da tela abaixo do topo do site (que no celular quebra em duas linhas)
  const app = document.querySelector(".map-app");
  function fitApp() {
    app.style.setProperty("--map-top", Math.max(0, app.getBoundingClientRect().top + window.scrollY) + "px");
  }
  fitApp();
  window.addEventListener("resize", () => {
    fitApp();
    clampPan();
    apply();
  });

  loadPlayers();
  // de reserva (os eventos ao vivo caíram): os outros jogadores e, para quem entrou, o próprio progresso a cada 5 s;
  // com os eventos funcionando, só uma conferida por minuto. Com a aba escondida, para.
  let liveAt = 0;
  let liveBusy = false;
  function live() {
    if (document.hidden || liveBusy) return;
    loadPlayers();
    if (!me) return;
    liveBusy = true;
    fetch("/api/eu", { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        const at = reply && reply.jogo && reply.jogo.atualizado;
        if (!at) return;
        if (!liveAt) liveAt = me.atualizado || at;
        if (at > liveAt) {
          liveAt = at;
          // o bot salvou: posição, mapa e viagem novos (sem mexer no que a pessoa está fazendo no painel)
          if (!waiting && !refreshing) refresh();
        }
      })
      .catch(() => {})
      .finally(() => (liveBusy = false));
  }
  // ao vivo: o site empurra cada mudança na hora (WebSocket): quem andou, mudou de mapa, subiu na Bicycle,
  // começou a surfar, saiu ou parou na viagem, e a resposta do bot aos pedidos feitos aqui
  let streamOpen = false;
  let lastResult = null;
  let backupTimer = 0;
  let tripSig;
  function backup(often) {
    clearInterval(backupTimer);
    backupTimer = setInterval(live, often ? 5000 : 60000);
  }
  function onSelf(update) {
    if (!me) return;
    window.dispatchEvent(new CustomEvent("slidedex:estado", { detail: update }));
    liveAt = Math.max(liveAt, update.atualizado);
    // a história mudou (o que a imagem do mapa mostra): tudo de novo
    if (update.versao !== me.versao) {
      tripSig = update.viagem;
      if (!refreshing) refresh();
      return;
    }
    const moved = JSON.stringify(update.voce) !== JSON.stringify(me.voce);
    Object.assign(me, { lugar: update.lugar, atualizado: update.atualizado, voce: update.voce, estado: update.estado, forma: update.forma, balao: update.balao });
    const you = stage.querySelector(".mk.you");
    if (moved && you && update.voce && update.voce.view === view.id && !walker) {
      you.style.left = update.voce.x + "px";
      you.style.top = update.voce.y + "px";
    } else if (moved && view && (!you || !update.voce || update.voce.view !== view.id)) renderStage();
    const status = document.getElementById("me-status");
    if (status) status.textContent = selfStatus();
    if (update.viagem !== tripSig) {
      tripSig = update.viagem;
      if (!waiting) loadTravel(update.viagem ? "?leve=1" : "");
    }
  }
  function onResult(result) {
    lastResult = result;
    if (travel) travel.resultado = result;
    if (waiting && waiting.id === result.id) finishWaiting();
  }
  // a rede fica no store de public/live.js (WebSocket com reconexão); aqui o mapa só assina
  const store = window.SlideDexLive;
  backup(true);
  if (store) {
    store.on("status", ({ open }) => {
      if (!open && streamOpen) live();
      streamOpen = open;
      backup(!open);
    });
    store.on("players", ({ all, list }) => {
      if (!travel) skew = store.clock() - Date.now();
      setPlayers(list, all);
    });
    store.on("self", onSelf);
    store.on("result", onResult);
    if (store.open) {
      streamOpen = true;
      backup(false);
      setPlayers([...store.players.values()], true);
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) live();
  });
  document.addEventListener("visibilitychange", loadPlayers);
  fillJump();
  const local = new URLSearchParams(location.search).get("local");
  if (local && data.views[local] && local !== data.region) openView(local, undefined, "replace");
  else {
    const area = local && data.views[data.region].areas.find((entry) => entry.map === local);
    openView(data.region, area ? { ...centerOf(area), area: true } : undefined, "replace");
  }
})();
