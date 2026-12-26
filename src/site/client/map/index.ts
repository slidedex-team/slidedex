import { byId, el, icon, mobile } from "../dom.js";
import { CARD_OPENED, NOW_OPENED } from "./corner.js";
import { searchMatches, searchScore } from "./search.js";
import { ago, clockAt, countdown, duration } from "../format.js";
import * as live from "../live.js";
import { account, avatar, photoUrl } from "../account.js";
import type { Player } from "../types.js";
import { carryLag, currentSpot, FORM_ICON, FORMS, BALLOONS, nameOf, pathSpot, spriteUrl, statusIcon, statusLine, stepCounts, walkAhead, walkPath } from "./people.js";
import { coverPerson, guestChanged, guestOf, hidePerson, personLooks, personNode, placeLabel, placePerson, sortNames, type Person } from "./sprites.js";
import { updateTiles as drawTiles } from "./tiles.js";
import { inBox, screenBox } from "./cull.js";
import { createScene, type Guest } from "./scene.js";
import { darkBands, litPixels, seenInDark, type Darkness } from "./dark.js";
import { mapChange } from "./follow.js";
import { pinCanvas } from "./eventpin.js";
import { spread } from "./pinpixels.js";
import { emojiNodes } from "../components/Emoji.js";
import { boot } from "../boot.js";
import { EDITIONS, editionsOf, type EditionId } from "../../../domain/games.js";

/**
 * O que fica marcado nos lugares do mapa (quem manda são as faixas do canto, no Mapa.tsx): o lugar do Surto e o das
 * aparições do servidor, cada um com o nome, a espécie e o que vale ali.
 */
export interface MapMark {
  nome: string;
  emoji: string;
  mapa: string;
  efeito: string;
  especie?: string;
  /** missao: os lugares onde dá para cumprir uma missão (só o contorno e uma etiqueta, sem balão) */
  tom: "evento" | "aparicao" | "missao";
  hp?: number;
}
const marks = new Map<string, MapMark[]>();
const eventWatchers = new Set<() => void>();
let goToPlace: ((map: string) => boolean) | null = null;

export function setMapMarks(source: string, list: MapMark[]): void {
  if (list.length) marks.set(source, list);
  else marks.delete(source);
  for (const watcher of eventWatchers) watcher();
}

const allMarks = () => [...marks.values()].flat();

/** Leva o mapa aberto até um lugar de Kanto (o do Surto); sem mapa aberto, devolve false. */
export function showPlaceOnMap(map: string): boolean {
  return goToPlace ? goToPlace(map) : false;
}

/**
 * O mapa em tela cheia: os blocos de Kanto e das Sevii Islands, as pessoas, placas e portas de cada lugar, quem está
 * jogando agora (ao vivo) e, para quem entrou, o mapa no ponto da história dele e a viagem a pé pelo site.
 * jogo: o seu jogo (GET /api/eu/mapa), já pedido antes; com ele o mapa abre direto onde você está.
 */
export function startMap(data: any, jogo: any = null): () => void {
  // ao sair da tela (o React desmonta o mapa), tudo para: os eventos da página, o ao vivo, os quadros e os relógios
  const stop = new AbortController();
  const alive = () => !stop.signal.aborted;
  const offs: (() => void)[] = [];
  const listen = (target: EventTarget, type: string, listener: (event: any) => void, options: AddEventListenerOptions = {}) => target.addEventListener(type, listener, { ...options, signal: stop.signal });
  const liveOn: typeof live.on = (type, listener) => {
    const off = live.on(type, listener);
    offs.push(off);
    return off;
  };
  const mapx = byId("mapx");
  const viewport = byId("viewport");
  const stage = byId("stage");
  const img = byId<HTMLImageElement>("map-img");
  const tileLayer = byId("tiles");
  const status = byId("map-status");
  const loader = byId("map-loading");
  const panel = byId("panel");
  const playersPanel = byId("panel-players");
  const panelWrap = byId("panel-wrap");
  const backButton = byId("back");
  const backLabel = byId("back-label");
  const findMeButton = byId("find-me");
  const followSlot = byId("follow-slot");
  const sheetTop = byId("sheet-top");
  const sheetHandle = byId("sheet-handle");
  const panelHead = panelWrap.querySelector<HTMLElement>(".panel-h")!;
  /**
   * No celular o painel é a gaveta do Google Maps: baixa (a alça, o resumo e as abas), na metade do mapa ou quase a
   * tela toda. Puxa pela alça, pelo resumo ou pelas abas; o mapa em cima continua mexendo.
   */
  type SheetState = "peek" | "half" | "full";
  let sheet: SheetState = "peek";
  const followBox = el("div", { class: "follow-box" });
  const lensBox = el("div", { class: "follow-box" });
  followSlot.replaceChildren(lensBox, followBox);
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const jump = byId("jump");
  const jumpLabel = byId("jump-label");
  const jumpPop = byId("jump-pop");
  const jumpQuery = byId<HTMLInputElement>("jump-q");
  const jumpList = byId("jump-list");
  const KIND_LABELS = { person: "Pessoa", sign: "Placa ou objeto", door: "Entrada", item: "Item", pc: "Computador" };
  const LAYER_OF = { person: "person", sign: "sign", pc: "sign", door: "door", item: "item" };
  const METHOD_LABELS = { land: "No mato", cave: "Na caverna", water: "Na água (precisa de Surf)", "old-rod": "Pescando com a Old Rod", "good-rod": "Pescando com a Good Rod", "super-rod": "Pescando com a Super Rod", "rock-smash": "Quebrando rochas com Rock Smash" };
  const METHOD_ICONS = { land: "sprout", cave: "footprints", water: "waves", "old-rod": "fish", "good-rod": "fish", "super-rod": "fish", "rock-smash": "mountain" };
  function head(iconName, kind, title, subtitle?) {
    return el("div", { class: "p-head" }, el("span", { class: "p-ic " + kind }, icon(iconName)), el("div", {}, el("h2", {}, title), subtitle ? el("p", {}, subtitle) : null));
  }
  const kindOf = (marker) => (marker.shop ? "shop" : marker.kind);

  /** A cidade em que a região abre: a de quem começa o jogo. */
  const homeTown = data.region === "hoenn" ? "MAP_LITTLEROOT_TOWN" : "MAP_PALLET_TOWN";

  let view: any = null;
  let zoom = 2;
  let tagZoom = 0;
  let tagTimer = 0;
  let tx = 0;
  let ty = 0;
  let selected: any = null;
  // as camadas desligadas (o seletor de camadas) ficam guardadas: quem escondeu as aparições não vê elas de novo ao voltar
  const LAYERS_KEY = "sd-mapa-camadas";
  const hidden = new Set<any>(
    (() => {
      try {
        const saved = JSON.parse(localStorage.getItem(LAYERS_KEY) || "[]");
        return Array.isArray(saved) ? saved.filter((entry) => typeof entry === "string") : [];
      } catch {
        return [];
      }
    })(),
  );
  // o endereço de quando a página abriu (o mapa reescreve a URL ao abrir o lugar)
  const opened = new URLSearchParams(location.search);
  const wantsMe = opened.get("eu") === "1";
  /** O bloco exato de um aviso do Discord ou do "Acontecendo" (?local=…&x=…&y=…): o mapa abre nele, com um alfinete. */
  const tile = (() => {
    const map = opened.get("local");
    const [x, y] = ["x", "y"].map((key) => (/^\d{1,3}$/.test(opened.get(key) ?? "") ? Number(opened.get(key)) : NaN));
    const id = map && data.views[map] ? map : data.region;
    const area = map && data.views[id].areas.find((entry) => entry.map === map && !entry.soon);
    if (!area || Number.isNaN(x) || Number.isNaN(y)) return null;
    const spot = { map, view: id, tx: x, ty: y, x: (area.ox ?? area.x) + x! * 16, y: (area.oy ?? area.y) + y! * 16 };
    return spot.x >= area.x && spot.x < area.x + area.w && spot.y >= area.y && spot.y < area.y + area.h ? spot : null;
  })();
  let me: any = null;
  // a versão que a pessoa pediu para ver nos lugares; sem pedir, a dela
  let editionSeen: EditionId | null = null;
  /**
   * Vendo pelo jogo de outro jogador (de quem divide servidor com você): o mapa, as pessoas, as portas e as árvores
   * ficam como estão na história dele. me passa a ser o jogo dele; o seu fica guardado em mine até voltar.
   */
  let lens: { id: string; nome: string } | null = null;
  let mine: any = null;
  /** O seu jogo, mesmo vendo pelo de outro (a viagem, o seu boneco andando). */
  const own = () => (lens ? mine : me);
  /** O ?de= das imagens e dos pedidos do mapa enquanto vê pelo jogo de outro. */
  const lensQuery = (first: boolean) => (lens ? (first ? "?" : "&") + "de=" + encodeURIComponent(lens.id) : "");
  // o mapa é o do seu jogo (sem jogo: o começo do jogo) ou, vendo pelo de outro, o dele
  const personal = () => Boolean(me);
  /** A versão do chão no endereço das imagens do mapa (a casca já traz; só muda quando muda o desenho). */
  let accountVersion: string = (boot.dados?.["/api/eu"]?.body as any)?.mapa || data.versao || "";
  const mapVersion = () => (me && me.chao) || accountVersion;
  const storyVersion = () => (me && me.versao) || accountVersion;
  /** As pessoas mudam com a história e com a viagem andando (a árvore que ela corta no caminho). */
  const actorsVersion = () => storyVersion() + "/" + ((me && me.viagem) || "");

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
      if (!frame) frame = requestAnimationFrame(() => paint());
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
    cullMarkers();
    if (zoom !== tagZoom) scheduleTags();
    scheduleTiles();
  }

  // a camada do que se mexe: blocos animados e as pessoas do jogo (entre o mapa e os marcadores)
  // o tamanho fica guardado: perguntar ao navegador a cada quadro refaz o layout da página
  const room = { vw: viewport.clientWidth, vh: viewport.clientHeight };
  const sized = new ResizeObserver(() => Object.assign(room, { vw: viewport.clientWidth, vh: viewport.clientHeight }));
  sized.observe(viewport);
  const scene = createScene(() => ({ tx: devicePx(tx), ty: devicePx(ty), zoom, ...room }), data.animacao, () => clock());
  offs.push(() => scene.destroy(), () => sized.disconnect());
  // o marcador de quem anda (na área dele ou indo para o lugar novo) vai junto com o boneco
  scene.onFrame((now) => {
    for (const entry of markerNodes) {
      if (!entry.oid || !entry.node.isConnected) continue;
      const spot = scene.spotOf(entry.oid, now);
      const value = spot && (spot.x !== entry.x || spot.y !== entry.y) ? (spot.x - entry.x).toFixed(2) + "px " + (spot.y - entry.y).toFixed(2) + "px" : "";
      if (entry.shift !== value) {
        entry.shift = value;
        entry.node.style.translate = value;
      }
      const head = scene.headOf(entry.oid);
      if (entry.head !== head) {
        entry.head = head;
        entry.node.style.setProperty("--rise", head + "px");
      }
      // a árvore que a viagem cortou (ou a pessoa que saiu no fim da cena): o marcador some junto
      const gone = scene.gone(entry.oid);
      if (Boolean(entry.gone) !== gone) {
        entry.gone = gone;
        entry.node.classList.toggle("mk-gone", gone);
      }
      // com o balão "!!" do VS Seeker, o alfinete sai: o balão fica no lugar dele, em cima da cabeça como no jogo
      const rematch = scene.rematch(entry.oid);
      if (entry.node.classList.contains("rematch") !== rematch) entry.node.classList.toggle("rematch", rematch);
    }
  });

  // Na página só ficam os marcadores perto da tela: Kanto tem mais de 500, e cada um a mais deixa o arrastar e o zoom
  // mais pesados (o navegador recalcula todos a cada passo do zoom). Os de fora esperam aqui, prontos para voltar.
  let markerLayer: HTMLElement = el("div", { class: "mk-layer" });
  let markerNodes: { node: HTMLElement; x: number; y: number; w: number; h: number; oid?: string; shift?: string; head?: number; gone?: boolean }[] = [];
  let shownMarkers = "";
  let culledAt = { tx: NaN, ty: NaN, zoom: NaN, size: "" };
  function cullMarkers() {
    if (!view) return;
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    // com a folga de 240 px, só vale olhar de novo depois de andar uns 120 px (arrastar não refaz a lista a cada quadro)
    if (zoom === culledAt.zoom && culledAt.size === vw + "x" + vh && Math.abs(tx - culledAt.tx) < 120 && Math.abs(ty - culledAt.ty) < 120) return;
    culledAt = { tx, ty, zoom, size: vw + "x" + vh };
    const area = screenBox({ tx, ty, zoom, vw, vh }, 240);
    const wanted = markerNodes.filter((entry) => inBox(entry, area));
    const key = wanted.map((entry) => markerNodes.indexOf(entry)).join(",");
    if (key === shownMarkers) return;
    shownMarkers = key;
    const shown = markerLayer.children;
    if (wanted.length === shown.length && wanted.every((entry, index) => shown[index] === entry.node)) return;
    markerLayer.replaceChildren(...wanted.map((entry) => entry.node));
    tagZoom = 0;
    scheduleTags();
  }

  // Blocos da região: só os que estão na tela, no nível de detalhe do zoom. O nível mais grosso (o mapa inteiro em
  // poucos blocos pequenos) fica sempre por baixo, então nunca aparece preto enquanto os detalhados carregam.
  const tileNodes = new Map<any, any>();
  let tileFrame = 0;
  let tileErrors = 0;
  function scheduleTiles() {
    if (!tileFrame) tileFrame = requestAnimationFrame(() => {
      tileFrame = 0;
      updateTiles();
    });
  }
  function tileUrl(level, x, y) {
    return "/img/mapa/" + view.id + "/t/" + level + "/" + x + "_" + y + ".png?v=" + mapVersion() + "-" + (view.v || "") + (bust ? "-" + bust : "") + lensQuery(false);
  }
  function updateTiles() {
    if (!view) return;
    drawTiles(tileLayer, tileNodes, view, { tx, ty, zoom, vw: viewport.clientWidth, vh: viewport.clientHeight }, tileUrl, () => {
      tileErrors++;
      setLoading(false);
      showStatus("Parte do mapa não carregou.", true);
    });
    if (loadingTiles === view.id) watchCoarse();
  }

  /** Aviso em cima do mapa (carregando, erro) com o botão de tentar de novo. */
  let statusTimer = 0;
  function showStatus(text, retry?) {
    clearTimeout(statusTimer);
    status.replaceChildren(...[el("span", {}, text), retry ? el("button", { type: "button", class: "btn", onclick: () => refresh(true) }, icon("refresh-cw"), el("span", {}, "Tentar de novo")) : null].filter((node): node is HTMLElement => Boolean(node)));
    status.hidden = false;
  }
  function hideStatus() {
    clearTimeout(statusTimer);
    status.hidden = true;
  }
  // a Poké Ball girando enquanto o cômodo ou os blocos do lugar novo carregam (o lugar anterior não fica esticado atrás)
  let loadingTiles = "";
  const SHARP_MS = 900;
  function setLoading(on) {
    loader.hidden = !on;
    mapx.classList.toggle("loading", on);
    if (!on) loadingTiles = "";
  }
  function watchCoarse() {
    const id = loadingTiles;
    const tiles = [...tileLayer.querySelectorAll<HTMLImageElement>("img.mt")];
    const coarse = tiles.filter((node) => node.style.zIndex === "0");
    if (!coarse.length) return;
    const ready = (nodes: HTMLImageElement[]) => Promise.all(nodes.map((node) => node.decode().catch(() => undefined)));
    // o mapa aparece já nítido; na internet lenta, depois de um tempo aparece o borrado e os detalhes entram por cima
    void ready(coarse)
      .then(() => Promise.race([ready(tiles), new Promise((resolve) => setTimeout(resolve, SHARP_MS))]))
      .then(() => {
        if (alive() && loadingTiles === id) setLoading(false);
      });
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
    if (!keepVisible) {
      img.style.visibility = "hidden";
      setLoading(true);
    }
    img.onload = () => {
      if (img.getAttribute("src") !== src) return;
      img.style.visibility = "";
      setLoading(false);
      hideStatus();
    };
    img.onerror = () => {
      if (img.getAttribute("src") !== src) return;
      setLoading(false);
      showStatus("O mapa não carregou.", true);
    };
    // o mesmo cômodo com a história nova: a imagem antiga fica até a nova estar pronta (sem piscar)
    if (keepVisible && img.getAttribute("src") && img.style.visibility !== "hidden") {
      img.dataset.next = src;
      const next = new Image();
      next.src = src;
      void next
        .decode()
        .catch(() => undefined)
        .then(() => {
          if (img.dataset.next !== src) return;
          delete img.dataset.next;
          img.src = src;
        });
      return;
    }
    delete img.dataset.next;
    img.src = src;
  }

  /** Etiquetas como as do bot: só com zoom suficiente e sem uma cobrir a outra (as de cima do mapa ganham). */
  function scheduleTags() {
    clearTimeout(tagTimer);
    tagTimer = setTimeout(() => alive() && layoutTags(), 200);
  }
  function layoutTags() {
    tagZoom = zoom;
    const tags = [...stage.querySelectorAll<HTMLElement>(".mk-tag")];
    const big = zoom * 16 >= 26;
    stage.classList.toggle("tags", big);
    stage.classList.toggle("far", zoom * 16 < 12);
    if (!big) return;
    for (const tag of tags) tag.classList.remove("off");
    const placed: any[] = [];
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

  /** A altura do mapa que aparece: no celular a gaveta cobre o pé (o tanto dela que aparece no estado de agora). */
  function visibleWidth() {
    return mobile.matches || panelWrap.classList.contains("closed") ? viewport.clientWidth : panelWrap.offsetLeft;
  }
  function visibleHeight() {
    if (!mobile.matches) return viewport.clientHeight;
    return Math.max(120, viewport.clientHeight - sheetHeights()[sheet]);
  }
  /** As três alturas da gaveta do celular (o quanto dela aparece, em px). */
  function sheetHeights(): Record<SheetState, number> {
    const total = mapx.clientHeight;
    const bar = mapx.querySelector<HTMLElement>(".mtop");
    const top = bar ? bar.offsetTop + bar.offsetHeight + 8 : 64;
    const full = Math.max(160, total - top);
    const style = getComputedStyle(panelWrap);
    const peek = Math.min(full, Math.round((parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0) + sheetHandle.offsetHeight + sheetTop.offsetHeight + panelHead.offsetHeight));
    const half = Math.min(full, Math.max(peek + 120, Math.round(total * 0.5)));
    return { peek, half, full };
  }
  /** Põe a gaveta na altura do estado (ou em shown px, seguindo o dedo); no computador, o painel do lado como era. */
  function placeSheet(shown?: number) {
    if (!mobile.matches) {
      panelWrap.style.removeProperty("height");
      panelWrap.style.removeProperty("transform");
      mapx.style.removeProperty("--sheet-h");
      delete mapx.dataset.sheet;
      return;
    }
    const heights = sheetHeights();
    const visible = shown ?? heights[sheet];
    panelWrap.style.height = heights.full + "px";
    panelWrap.style.transform = "translateY(" + (heights.full - visible) + "px)";
    mapx.style.setProperty("--sheet-h", visible + "px");
    mapx.dataset.sheet = visible > heights.half + 1 ? "full" : sheet;
    panelWrap.classList.toggle("open", sheet !== "peek");
    sheetHandle.setAttribute("aria-expanded", String(sheet !== "peek"));
  }
  function setSheet(state: SheetState) {
    sheet = state;
    placeSheet();
  }
  function centerOn(x, y) {
    const visible = visibleHeight();
    // com o painel aberto, o meio é o da parte do mapa que aparece
    tx = visibleWidth() / 2 - x * zoom;
    ty = visible / 2 - y * zoom;
    clampPan();
    apply();
  }

  function areaAt(x, y, where = view) {
    return where.areas.find((area) => x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h);
  }

  function urlFor(local) {
    const url = local ? "?local=" + encodeURIComponent(local) : location.pathname;
    if (tile && local === tile.map) return url + "&x=" + tile.tx + "&y=" + tile.ty;
    return url + (local && wantsMe ? "&eu=1" : !local && wantsMe ? "?eu=1" : "");
  }
  function setUrl(local) {
    history.replaceState({ ...(history.state || {}), view: view.id }, "", urlFor(local));
  }

  // De onde se entra em cada cômodo (a porta no mapa de fora): a trilha "Kanto › Cerulean City › Centro › 2º andar"
  // e o voltar sobem por aqui, até de um andar de cima que não tem saída direta para a região.
  const parents: any = {};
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

  /** O voltar sobe um nível: do 2º andar para o térreo, do prédio para a cidade, da cidade para Kanto. */
  function renderCrumbs() {
    const parent = parents[view.id];
    backButton.hidden = view.id === data.region;
    backLabel.textContent = !parent || parent.view === data.region ? data.views[data.region].label : data.views[parent.view].label;
  }

  /**
   * Montar o palco de novo (história nova) sem piscar: cada etiqueta, marcador e alfinete guarda o HTML com que nasceu
   * e, se o novo nasce igual, o de antes fica onde está (sem sair e voltar da página, o que recomeça a animação dele).
   */
  const born = new WeakMap<Element, string>();
  let pool: Map<string, Element[]> | null = null;
  let rendering = false;
  function poolOf(nodes: Iterable<Element>) {
    const map = new Map<string, Element[]>();
    for (const node of nodes) {
      const sig = born.get(node);
      if (sig) map.set(sig, [...(map.get(sig) || []), node]);
    }
    return map;
  }
  function keep<T extends Element>(node: T, extra = ""): T {
    const sig = node.outerHTML + extra;
    const kept = (pool?.get(sig)?.shift() as T | undefined) || node;
    born.set(kept, sig);
    return kept;
  }
  /** Os nós que o palco quer, na ordem: os que já estão no lugar não se mexem; os outros entram, e os que sobraram saem. */
  function settleStage(order: Element[]) {
    const want = [...[...stage.children].filter((node) => node === img || node === tileLayer), ...order];
    const wanted = new Set(want);
    for (const node of [...stage.children]) if (!wanted.has(node)) node.remove();
    want.forEach((node, index) => {
      const at = stage.children[index] || null;
      if (at === node) return;
      if (node.isConnected && "moveBefore" in stage) (stage as any).moveBefore(node, at);
      else stage.insertBefore(node, at);
    });
  }
  function renderStage() {
    const before = [...stage.children];
    pool = poolOf([...before, ...markerNodes.map((entry) => entry.node)]);
    const stay = new Set<Element>([...scene.layers, walker, ...[...people.values()].map((person) => person.node)].filter((node): node is HTMLElement => Boolean(node)));
    for (const node of before) if (node !== img && node !== tileLayer && !born.has(node) && !stay.has(node)) node.remove();
    const order: Element[] = [];
    (stage as any).append = (...nodes: Element[]) => void order.push(...nodes);
    rendering = true;
    try {
      buildStage();
    } finally {
      delete (stage as any).append;
      rendering = false;
      pool = null;
    }
    settleStage(order);
    cullMarkers();
    layoutTags();
  }
  function buildStage() {
    stage.append(...scene.layers);
    scene.invalidate();
    scene.setView(view.id, view.anim || 0, view.v || "");
    scene.loadActors(actorsVersion());
    markerLayer = keep(el("div", { class: "mk-layer" }));
    markerNodes = [];
    shownMarkers = "";
    culledAt = { tx: NaN, ty: NaN, zoom: NaN, size: "" };
    // os lugares fechados pela moderação para você: um véu com "Fechado" (em Kanto, no contorno; dentro, no mapa todo)
    const closed = new Set<string>(personal() && !lens && me.fechados ? me.fechados : []);
    if (closed.has(view.id)) stage.append(keep(el("div", { class: "soon-veil closed-veil", style: box({ x: 0, y: 0, w: view.width, h: view.height }) }, el("span", { style: "font-size:calc(var(--fs-1)*var(--inv))" }, "Fechado pela moderação"))));
    for (const area of view.areas) {
      if (view.id !== data.region) continue;
      if (!area.soon && closed.has(area.map)) stage.append(keep(el("div", { class: "soon-veil closed-veil", style: box(area), "data-tip": area.label + ": fechado pela moderação do servidor" }, el("span", { style: "font-size:calc(var(--fs-1)*var(--inv))" }, "Fechado"))));
      if (area.soon) stage.append(keep(el("div", { class: "soon-veil", style: box(area) }, el("span", { style: "font-size:calc(var(--fs-1)*var(--inv))" }, area.label + ": em breve"))));
      else stage.append(keep(el("div", { class: "area-tag", style: "left:" + (area.x + 4) + "px;top:" + (area.y + 4) + "px;font-size:calc(var(--fs-1)*var(--inv));padding:calc(3px*var(--inv)) calc(6px*var(--inv))" }, area.label)));
    }
    const addMarker = (marker, index: string) => {
      const now = personal() && me.agora[view.id] && me.agora[view.id][index];
      const later = !personal() && marker.hidden;
      const title = marker.title + (later ? " (aparece mais tarde)" : "");
      const fresh = el(
        "button",
        { type: "button", class: "mk " + kindOf(marker) + (marker.soon ? " soon" : "") + (later ? " later" : "") + (now && marker.info && marker.info.actions.length ? " live" : ""), style: box(marker), "data-tip": title, "aria-label": title, "data-layer": LAYER_OF[marker.kind], "data-index": index },
        el("span", { class: "pin" }, icon(marker.icon)),
        marker.tag ? el("span", { class: "mk-tag" }, marker.tag) : null,
      );
      fresh.addEventListener("click", (event) => {
        if (moved) return;
        event.stopPropagation();
        if (!pickStacked(event)) selectMarker((fresh as any).marker);
      });
      const button = keep(fresh);
      button.hidden = hidden.has(LAYER_OF[marker.kind]);
      (button as any).marker = marker;
      markerNodes.push({ node: button, x: marker.x, y: marker.y, w: marker.w, h: marker.h, ...(marker.oid ? { oid: marker.oid } : {}) });
    };
    stage.append(markerLayer);
    view.markers.forEach((marker, index) => {
      if (!marker.gone) addMarker(marker, String(index));
    });
    // os itens escondidos que o Itemfinder já mostrou no mapa em que você está (no bot: "Ver: Item escondido")
    if (personal() && me.escondidos) me.escondidos.forEach((spot, index) => spot.view === view.id && addMarker({ x: spot.x, y: spot.y, w: 16, h: 16, kind: "item", icon: "search", title: "Item escondido", tag: "Item escondido", lines: ["O Itemfinder mostrou um item escondido aqui. No Discord, vá até ele e examine o lugar para pegar."] }, "e" + index));
    cullMarkers();
    renderDark();
    if (personal() && !lens && me.voce && me.voce.view === view.id) {
      const fresh = el("button", { type: "button", class: "mk you", style: box({ x: me.voce.x, y: me.voce.y, w: 16, h: 16 }), "data-tip": "Você está aqui", "aria-label": "Você está aqui" }, el("span", { class: "pin" }, icon("navigation")));
      fresh.addEventListener("click", (event) => {
        if (moved) return;
        event.stopPropagation();
        if (!pickStacked(event)) showMe();
      });
      stage.append(keep(fresh));
    }
    if (tile && tile.view === view.id) stage.append(keep(el("div", { class: "tile-pin", style: box({ x: tile.x, y: tile.y, w: 16, h: 16 }), "data-tip": "Foi aqui" }, icon("map-pin"))));
    renderPlayers();
    drawTravel();
    paintEvent();
    tagZoom = 0;
  }

  /**
   * O lugar do Surto e o das aparições: o Pokémon num balão (com a barra de HP na aparição). Em Kanto, no meio da rota
   * ou cidade, com o contorno dela; o que está num lugar fechado (caverna, floresta, andar de baixo) aparece na porta
   * que leva até ele, em cada mapa do caminho (Kanto, a entrada, o andar de cima) e, no próprio mapa, no meio dele.
   */
  function paintEvent() {
    // sozinho (o evento mudou): os alfinetes iguais aos de antes ficam; dentro do renderStage, ele já cuida disso
    const alone = !rendering;
    const before = alone ? [...stage.querySelectorAll(".ev-zone,.ev-pin,.ms-zone,.ms-pin")] : [];
    if (alone) pool = poolOf(before);
    const used = new Set<Element>();
    const put = (node: Element) => {
      used.add(node);
      if (!alone || !node.isConnected) stage.append(node);
    };
    try {
      if (view) {
        paintMissions(put);
        paintEvents(put);
      }
    } finally {
      if (alone) {
        pool = null;
        for (const node of before) if (!used.has(node)) node.remove();
      }
    }
  }
  function paintEvents(put: (node: Element) => void) {
    const off = hidden.has("eventos");
    const zones = new Set<string>();
    const pins: { mark: MapMark; x: number; y: number }[] = [];
    for (const mark of allMarks()) {
      if (mark.tom === "missao") continue;
      const spots: { x: number; y: number }[] = [];
      if (view.id === data.region)
        for (const area of view.areas.filter((entry) => entry.map === mark.mapa && !entry.soon)) {
          const key = mark.tom + "|" + area.x + "," + area.y;
          if (!zones.has(key)) {
            zones.add(key);
            const zone = keep(el("div", { class: "ev-zone " + mark.tom, style: box(area), "data-layer": "eventos" }));
            zone.hidden = off;
            put(zone);
          }
          spots.push(centerOf(area));
        }
      if (!spots.length) {
        const chain = chainOf(mark.mapa);
        const at = chain.indexOf(view.id);
        if (at >= 0 && at === chain.length - 1) spots.push({ x: view.width / 2, y: view.height / 2 });
        else if (at >= 0) {
          const door = parents[chain[at + 1]];
          spots.push({ x: door.x, y: door.y - 16 });
        }
      }
      for (const spot of spots) pins.push({ mark, ...spot });
    }
    // vários no mesmo lugar (duas aparições na mesma rota, o Surto e uma aparição) ficam lado a lado, até 3 por linha
    const groups = new Map<string, typeof pins>();
    for (const pin of pins) {
      const key = Math.round(pin.x) + "," + Math.round(pin.y);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(pin);
    }
    for (const group of groups.values())
      group.forEach(({ mark, x, y }, index) => {
        const [ox, oy] = spread(index, group.length);
        const pin = keep(el(
          "div",
          { class: "ev-pin " + mark.tom, style: "left:" + x + "px;top:" + y + "px;--ox:" + ox + ";--oy:" + oy, "data-tip": mark.nome, "data-layer": "eventos" },
          pinCanvas(mark.tom === "evento" ? "evento" : "aparicao", mark.especie, mark.hp),
          mark.especie ? null : el("b", { class: "ev-emoji" }, ...emojiNodes(mark.emoji)),
        ), "|" + mark.especie + "|" + mark.hp);
        pin.hidden = off;
        put(pin);
      });
  }
  /**
   * Os lugares das missões: o contorno azul da rota (ou do andar, dentro da caverna) e uma etiqueta no canto; o que fica
   * num lugar fechado ganha a etiqueta na porta de cada mapa do caminho. Várias missões no mesmo lugar: uma etiqueta só.
   */
  function paintMissions(put: (node: Element) => void) {
    const off = hidden.has("missoes");
    const byMap = new Map<string, string[]>();
    for (const mark of allMarks()) {
      if (mark.tom !== "missao") continue;
      if (!byMap.has(mark.mapa)) byMap.set(mark.mapa, []);
      if (!byMap.get(mark.mapa)!.includes(mark.nome)) byMap.get(mark.mapa)!.push(mark.nome);
    }
    const chips = new Map<string, { x: number; y: number; names: Set<string> }>();
    const chip = (x: number, y: number, names: string[]) => {
      const key = Math.round(x) + "," + Math.round(y);
      if (!chips.has(key)) chips.set(key, { x, y, names: new Set() });
      for (const name of names) chips.get(key)!.names.add(name);
    };
    for (const [map, names] of byMap) {
      const areas = view.areas.filter((entry) => entry.map === map && !entry.soon);
      for (const area of areas) {
        const zone = keep(el("div", { class: "ms-zone", style: box(area), "data-layer": "missoes" }));
        zone.hidden = off;
        put(zone);
        const middle = centerOf(area);
        chip(middle.x, middle.y, names);
      }
      if (areas.length) continue;
      const chain = chainOf(map);
      const at = chain.indexOf(view.id);
      if (at >= 0 && at < chain.length - 1) {
        const door = parents[chain[at + 1]];
        chip(door.x, door.y - 16, names);
      }
    }
    for (const { x, y, names } of chips.values()) {
      const list = [...names];
      const node = keep(el("div", { class: "ms-pin", style: "left:" + x + "px;top:" + y + "px", "data-tip": "Missão: " + list.join("; "), "data-layer": "missoes" }, icon("scroll-text"), list.length > 1 ? el("b", null, String(list.length)) : null));
      node.hidden = off;
      put(node);
    }
  }
  eventWatchers.add(paintEvent);
  offs.push(() => eventWatchers.delete(paintEvent));
  goToPlace = (map) => {
    const area = data.views[data.region].areas.find((entry) => entry.map === map);
    if (area) openView(data.region, { ...centerOf(area), area: true });
    else if (data.views[map]) openView(map);
    else return false;
    return true;
  };
  offs.push(() => {
    goToPlace = null;
  });

  /**
   * Os jogadores do bot (você também) onde estão agora, como no jogo: a pé, de Bicycle ou surfando, andando de um ponto
   * ao outro quando o bot salva e, viajando, pelo caminho da viagem no ritmo do bot. O nome só vem para quem divide um
   * servidor do Discord com eles.
   */
  const people = new Map<string, Person>();
  /** O jogador escolhido (cartão aberto) e o que o mapa está seguindo. */
  let picked: string | null = null;
  /** Seguindo alguém: só para quando você aperta Parar (arrastar o mapa só pausa; recarregar ou voltar ao mapa continua). */
  const FOLLOW_KEY = "slidedex.seguindo";
  let following: string | null = null;
  let followPaused = false;
  let followHere = false;
  let followData: any = null;
  try {
    following = localStorage.getItem(FOLLOW_KEY) || null;
    if (following) followData = JSON.parse(localStorage.getItem(FOLLOW_KEY + ".quem") || "null");
  } catch {}
  const wantsPlayer = new URLSearchParams(location.search).get("jogador");
  function setPlayers(list: Player[], all: boolean) {
    const now = performance.now();
    if (all) for (const id of [...people.keys()]) if (!list.some((entry) => entry.id === id)) dropPerson(id);
    for (const entry of list) {
      if (entry.viagem?.caminho) stepCounts(entry.viagem.caminho);
      const known = people.get(entry.id);
      if (!known) {
        people.set(entry.id, { data: entry, node: null, anim: null });
        continue;
      }
      // andou sem viajar: o boneco anda bloco a bloco do ponto de antes até o novo (na mesma vista), como no jogo; o
      // bot salvando de novo no mesmo lugar (sem o caminho) não corta a caminhada que ainda está indo até lá
      const ahead = known.data.view === entry.view ? walkAhead(known.anim, now) : [];
      const shown = currentSpot(known, now, clock());
      const sameSpot = known.anim && known.data.view === entry.view && known.data.x === entry.x && known.data.y === entry.y && !entry.viagem;
      if (!sameSpot) known.anim = !entry.viagem && shown.v === entry.view ? walkPath(shown, entry, now, ahead) : null;
      if (entry.viagem) carryLag(known.data.viagem, entry.viagem, clock());
      const before = personLooks(known.data);
      known.data = entry;
      // o nome, o estado ou o balão mudaram: só então o boneco é montado de novo (montar de novo à toa pisca)
      if (before !== personLooks(entry)) {
        known.node?.remove();
        known.node = null;
        known.label = undefined;
      }
    }
    if (following && people.has(following) && !followHere) {
      // recarregou a página (ou a pessoa voltou para o mapa) seguindo alguém: volta até ela e continua
      if (view && !followPaused) focusPlayer(following, false);
      renderFollow();
    } else if (following && all && !people.has(following) && !followBox.firstChild) renderFollow();
    if (view) {
      placeLights();
      placePeople();
    }
    schedulePlayersPanel();
    if (picked && people.has(picked)) renderPlayerCard();
    lensCheck();
    showWanted();
  }
  /** Vindo do perfil (Ver no mapa): leva até o jogador assim que o mapa abriu e ele chegou na lista. */
  function showWanted() {
    if (!view || !wantsPlayer || shownWanted || !people.has(wantsPlayer)) return;
    shownWanted = true;
    focusPlayer(wantsPlayer, true);
  }
  let shownWanted = false;
  function dropPerson(id: string) {
    people.get(id)?.node?.remove();
    people.delete(id);
    if (picked === id) closePlayerCard();
    if (following === id) renderFollow();
  }
  /** Na caverna escura cada boneco fica no próprio nó, em cima do círculo aceso dele; no resto, na camada das pessoas. */
  const unlit = () => Boolean(view?.escura) && !(me && me.mapa === view.id && !me.escuro);
  /** O seu boneco viajando, na camada das pessoas. */
  let walkerGuest: Guest | null = null;
  let namedAt = 0;
  let namedZoom = 0;
  /** Põe cada boneco no lugar (a cada quadro). Quem está fora da tela ou parado não mexe na página. */
  function placePeople(now = performance.now()) {
    if (!view) return;
    const dark = unlit();
    const area = screenBox({ tx, ty, zoom, vw: room.vw, vh: room.vh }, 96);
    const guests: Guest[] = [];
    const off = hidden.has("players");
    let changed = false;
    for (const person of people.values()) {
      const data = person.data;
      // viajando, o seu boneco é o da viagem (com o caminho e o Seguir)
      const own = data.voce && walker && walker.isConnected;
      const since = person.anim?.start;
      const spot = own ? null : currentSpot(person, now, clock());
      if (!spot || spot.v !== view.id || !inBox({ x: spot.x - 8, y: spot.y - 24, w: 32, h: 40 }, area)) {
        if (person.spot) changed = true;
        hidePerson(person);
        continue;
      }
      if (!person.spot) changed = true;
      person.spot = spot;
      // o palco foi montado de novo (história nova): o mesmo boneco volta, sem piscar
      if (person.node && (!person.node.isConnected || rendering)) stage.append(person.node);
      if (!person.node) {
        person.node = personNode(data);
        person.node.hidden = hidden.has("players");
        person.node.classList.toggle("sel", data.id === picked);
        person.key = "";
        person.put = undefined;
        person.named = undefined;
        stage.append(person.node);
        namedAt = 0;
      }
      if (dark) {
        placePerson(person, spot);
        continue;
      }
      placeLabel(person, spot);
      if (off) continue;
      const guest = guestOf(data, spot, now, since);
      if (guestChanged(person.guest, guest)) changed = true;
      person.guest = guest;
      guests.push(guest);
    }
    if (walkerGuest && walker?.isConnected && !dark) guests.push(walkerGuest);
    scene.setGuests(guests, changed);
    if (now - namedAt > 250 || zoom !== namedZoom) {
      namedAt = now;
      namedZoom = zoom;
      sortNames(people.values(), zoom, (id) => id === picked || id === following);
    }
  }
  /**
   * Caverna escura: o servidor manda o mapa preto e, de cada jogador que está nela, só o círculo aceso em volta dele
   * (luz). Onde você está com Flash a caverna já vem clara; no seu escuro, o véu cobre os círculos fora do seu.
   */
  function placeLights() {
    const alone = !rendering;
    const before = alone ? [...stage.querySelectorAll<HTMLElement>(".luz")] : [];
    if (alone) pool = poolOf(before);
    const used = new Set<Element>();
    try {
      if (view && view.escura && !(me && me.mapa === view.id && !me.escuro)) addLights(used, alone);
    } finally {
      if (alone) {
        pool = null;
        for (const node of before) if (!used.has(node)) node.remove();
      }
    }
  }
  function addLights(used: Set<Element>, alone: boolean) {
    for (const person of people.values()) {
      const luz = person.data.luz;
      if (!luz || person.data.view !== view.id) continue;
      const node = keep(el("img", { class: "luz", src: luz.src, alt: "", draggable: "false", style: "left:" + luz.x + "px;top:" + luz.y + "px;width:" + (2 * luz.raio + 1) + "px;height:" + (2 * luz.raio + 1) + "px" }));
      used.add(node);
      if (!alone || !node.isConnected) stage.append(node);
    }
  }
  function renderPlayers() {
    placeLights();
    placePeople();
  }
  scene.onFrame((time) => {
    placePeople(time);
    if (following && !followPaused) {
      const person = people.get(following);
      if (person) {
        const spot = currentSpot(person, time, clock());
        followWalker({ v: spot.v, x: spot.x + 8, y: spot.y + 8 });
      }
    }
  });

  /**
   * A caverna escura em que você está sem Flash, como a tela do bot: preto fora do círculo em volta do seu boneco e,
   * fora do alcance, as pessoas, placas, portas e itens nem aparecem. Fora dela (ou para quem não está nela) a
   * caverna já vem preta do servidor, com só o círculo de cada jogador que está lá dentro.
   */
  let veil: HTMLElement | null = null;
  function darkness(): Darkness | null {
    return personal() && me.escuro && me.voce && view && me.voce.view === view.id ? me.escuro : null;
  }
  function renderDark() {
    veil?.remove();
    veil = null;
    const dark = darkness();
    stage.classList.toggle("escuro", Boolean(dark));
    if (!dark) return;
    const size = 2 * dark.raio + 1;
    const hole = el("canvas", { class: "dark-hole", width: size, height: size });
    const context = hole.getContext("2d");
    if (context) {
      const pixels = context.createImageData(size, size);
      const lit = litPixels(dark.raio);
      for (let i = 0; i < lit.length; i++) pixels.data[i * 4 + 3] = lit[i] ? 0 : 255;
      context.putImageData(pixels, 0, 0);
    }
    veil = el("div", { class: "dark-veil", "aria-hidden": "true" }, hole, el("i"), el("i"), el("i"), el("i"));
    stage.append(veil);
    updateDark();
  }
  function updateDark() {
    const dark = darkness();
    if (!dark || !veil) return;
    // o círculo fica onde o bot salvou você: é ali que o servidor recortou a luz (o mapa em volta vem preto)
    const spot = me.voce;
    const cx = spot.x + 8;
    const cy = spot.y + 8;
    const [hole, ...slots] = [...veil.children] as HTMLElement[];
    hole!.style.transform = "translate(" + (cx - dark.raio) + "px," + (cy - dark.raio) + "px)";
    const bands = darkBands(view.width, view.height, cx, cy, dark.raio);
    slots.forEach((slot, index) => {
      const band = bands[index];
      slot.hidden = !band;
      if (band) slot.style.cssText = box(band);
    });
    let changed = false;
    for (const { node } of markerNodes) {
      const rect = { x: parseFloat(node.style.left), y: parseFloat(node.style.top), w: parseFloat(node.style.width), h: parseFloat(node.style.height) };
      const off = !seenInDark(rect, me.voce, dark.alcance);
      if (node.classList.contains("dark-off") !== off) {
        node.classList.toggle("dark-off", off);
        changed = true;
      }
    }
    if (changed) {
      tagZoom = 0;
      scheduleTags();
    }
  }

  /** A aba Jogadores do painel: quem está jogando agora e quem jogou há pouco (cada um leva até o boneco). */
  let panelTimer = 0;
  function schedulePlayersPanel() {
    if (!panelTimer) panelTimer = window.setTimeout(() => alive() && renderPlayersPanel(), 250);
  }
  function renderPlayersPanel() {
    panelTimer = 0;
    const all = [...people.values()].map((person) => person.data);
    // quem joga fica em ordem de nome: pela hora do último passo, a lista trocava de lugar embaixo do dedo
    const on = all.filter((player) => player.online).sort((a, b) => Number(Boolean(b.voce)) - Number(Boolean(a.voce)) || Number(Boolean(b.nome)) - Number(Boolean(a.nome)) || (a.nome ?? a.id).localeCompare(b.nome ?? b.id, "pt-BR"));
    byId("panel-open-n").textContent = String(on.length);
    if (playersPanel.hidden) return;
    const off = all.filter((player) => !player.online).sort((a, b) => b.atualizado - a.atualizado).slice(0, 30);
    const kept = new Map([...playersPanel.querySelectorAll<HTMLElement>(".prow")].map((node) => [node.dataset.sig, node]));
    const row = (player: Player) => {
      const sig = JSON.stringify([player.id, player.id === picked, player.foto, player.online ? statusLine(player) : ago(player.atualizado) + player.lugar, statusIcon(player), nameOf(player)]);
      return kept.get(sig) ?? rowOf(player, sig);
    };
    const rowOf = (player: Player, sig: string) =>
      el(
        "button",
        { type: "button", class: "prow" + (player.online ? "" : " off") + (player.id === picked ? " sel" : ""), "data-sig": sig, onclick: () => focusPlayer(player.id, true) },
        avatar(player, 40),
        el("span", { class: "mid" }, el("span", { class: "nm" }, nameOf(player)), el("span", { class: "st" }, icon(statusIcon(player)), el("span", null, player.online ? statusLine(player) : ago(player.atualizado) + " · " + player.lugar))),
        icon("chevron-right", "go"),
      );
    const parts: Node[] = [];
    parts.push(el("h4", null, "Jogando agora · " + on.length));
    parts.push(...(on.length ? on.map(row) : [el("p", { class: "muted p-empty" }, "Ninguém jogando neste momento.")]));
    if (off.length) parts.push(el("h4", null, "Jogaram há pouco"), ...off.map(row));
    const now = playersPanel.childNodes;
    if (parts.length === now.length && parts.every((node, index) => node === now[index] || node.isEqualNode(now[index]!))) return;
    const scrolled = playersPanel.scrollTop;
    playersPanel.replaceChildren(...parts);
    playersPanel.scrollTop = scrolled;
  }

  /** Leva o mapa até o jogador (abre o prédio dele, se for o caso) e mostra o cartão. */
  function focusPlayer(id: string, card: boolean) {
    const person = people.get(id);
    if (!person) return;
    const spot = currentSpot(person, performance.now(), clock());
    if (!data.views[spot.v]) return;
    if (view.id !== spot.v) openView(spot.v, { x: spot.x + 8, y: spot.y + 8, area: spot.v === data.region });
    const close = snap(Math.min(viewport.clientWidth, viewport.clientHeight) / (16 * 13));
    if (close > zoom) zoom = close;
    centerOn(spot.x + 8, spot.y + 8);
    const area = view.id === data.region ? areaAt(spot.x + 8, spot.y + 8) : null;
    if (area) {
      current = "a:" + area.map;
      jumpLabel.textContent = area.label;
    }
    if (card) showPlayerCard(id);
    if (mobile.matches) setSheet("peek");
  }

  /** Abre o mapa já no lugar do jogador (vindo do perfil dele, ou seguindo ele desde antes). */
  function openOnPlayer(id: string) {
    const spot = currentSpot(people.get(id)!, performance.now(), clock());
    if (data.views[spot.v]) openView(spot.v, { x: spot.x + 8, y: spot.y + 8, area: spot.v === data.region }, "replace");
    else openView(data.region, undefined, "replace");
    focusPlayer(id, false);
  }

  /** O cartão do jogador: o que está fazendo, as insígnias, o título e a equipe, com Ver perfil e Seguir. */
  let playerCard: HTMLElement | null = null;
  function showPlayerCard(id: string) {
    picked = id;
    for (const node of stage.querySelectorAll<HTMLElement>(".pl")) node.classList.toggle("sel", (node as HTMLElement).dataset.id === id);
    renderPlayerCard();
    schedulePlayersPanel();
  }
  function renderPlayerCard() {
    const person = picked ? people.get(picked) : undefined;
    if (!person) return closePlayerCard();
    const p = person.data;
    const card = p.cartao;
    const rows: HTMLElement[] = [el("div", null, el("span", null, "Onde"), el("b", null, p.lugar))];
    if (card) rows.push(el("div", null, el("span", null, "Insígnias"), el("b", null, card.insignias + " de 8")));
    if (card?.titulo) rows.push(el("div", null, el("span", null, "Título"), el("b", null, card.titulo)));
    if (!p.online) rows.push(el("div", null, el("span", null, "Visto"), el("b", null, ago(p.atualizado))));
    const team = card?.equipe.length ? el("div", { class: "pop-team" }, card.equipe.map((slug) => (slug === "egg" ? el("span", { class: "egg" }, icon("egg")) : el("img", { class: "px", src: "/img/pokemon/" + slug + "/icon.png", alt: "", width: 40, height: 40, loading: "lazy" })))) : null;
    const node = el(
      "div",
      { class: "pop player-pop", role: "dialog", "aria-label": nameOf(p) },
      el("button", { type: "button", class: "icon-btn x", "aria-label": "Fechar", onclick: closePlayerCard }, icon("x")),
      el("div", { class: "pop-h" }, el("img", { class: "px pop-photo", src: photoUrl(p), alt: "", width: 64, height: 64 }), el("div", null, el("h3", null, nameOf(p)), el("p", null, p.online ? (p.estado ? p.estado.charAt(0).toUpperCase() + p.estado.slice(1) : "Jogando agora") : "Fora do jogo"))),
      el("div", { class: "rows" }, rows),
      team,
      el(
        "div",
        { class: "acts" },
        p.nome && !p.voce ? el("a", { class: "btn btn-s btn-ghost", href: "/perfil/" + encodeURIComponent(p.nome) }, "Ver perfil") : p.voce ? el("a", { class: "btn btn-s btn-ghost", href: p.nome ? "/perfil/" + encodeURIComponent(p.nome) : "/perfil" }, "Meu perfil") : null,
        following === p.id ? el("button", { type: "button", class: "btn btn-s btn-ink", onclick: stopFollowing }, "Parar de seguir") : el("button", { type: "button", class: "btn btn-s btn-ink", onclick: () => startFollowing(p.id) }, icon("locate-fixed"), "Seguir"),
      ),
      // quem divide servidor com você: ver o mapa como está no jogo dele (as pessoas, as portas, as árvores e as cenas)
      p.nome && !p.voce
        ? el(
            "button",
            { type: "button", class: "btn btn-s btn-ghost lens-btn", "data-tip": "Ver o mapa como está no jogo de " + p.nome, onclick: () => (lens?.id === p.id ? leaveLens() : enterLens(p.id, p.nome ?? "")) },
            icon(lens?.id === p.id ? "arrow-left" : "eye"),
            lens?.id === p.id ? "Voltar para o seu mapa" : "Ver pelo jogo de " + p.nome,
          )
        : null,
      meetPart(p),
    );
    if (playerCard) {
      // o mesmo cartão com o conteúdo novo: não anima de novo nem volta para o começo
      const scrolled = playerCard.scrollTop;
      node.style.animation = "none";
      playerCard.replaceWith(node);
      node.scrollTop = scrolled;
    } else {
      if (mobile.matches && !condBox.hidden) setCondition(false, false);
      mapx.append(node);
      // um cartão por vez no canto: abrir o do jogador recolhe a lista do "Agora no mapa"
      window.dispatchEvent(new CustomEvent(CARD_OPENED));
    }
    playerCard = node;
  }
  /** O convite de batalha ou troca que saiu deste mapa: quem foi chamado, e a resposta do bot com o link do Discord. */
  let meeting: { id: string; com: string; since: number; erro?: string; aviso?: string; link?: string } | null = null;
  const meetIds = new Set<string>();
  /** Batalhar e trocar com o jogador escolhido: o convite abre no tópico do Discord de quem clicou. */
  function meetPart(p: Player): HTMLElement | null {
    if (p.voce || !p.nome || !own()) return null;
    const asked = meeting?.com === p.id && Date.now() - meeting.since < 10 * 60_000 ? meeting : null;
    const note = (text: string, bad = false) => el("p", { class: "meet-note" + (bad ? " bad" : ""), role: "status" }, text);
    const parts: (HTMLElement | null)[] = [el("h4", null, "Batalhar ou trocar com " + p.nome)];
    if (asked?.aviso) parts.push(note(asked.aviso), asked.link ? el("a", { class: "btn btn-s btn-ink meet-go", href: asked.link, target: "_blank", rel: "noopener" }, "Abrir no Discord", icon("arrow-right")) : null);
    else if (asked?.erro) parts.push(note(asked.erro, true));
    const busy = Boolean(meeting && !meeting.erro && !meeting.aviso);
    if (!p.online) parts.push(note("Fora do jogo agora. Dá para chamar quando voltar."));
    else if (p.viagem) parts.push(note("Viajando agora. Dá para chamar quando a viagem parar."));
    else if (busy && asked) parts.push(note("Enviando o convite…"));
    else {
      const ask = (label: string, name: string, body: object, full = label) => el("button", { type: "button", class: "btn btn-s btn-ghost", "aria-label": full, disabled: busy, onclick: () => invite(p.id, body) }, icon(name), label);
      parts.push(el("div", { class: "meet-acts" }, ask("Simples", "swords", { acao: "batalhar", formato: "single" }, "Batalha simples"), ask("Dupla", "swords", { acao: "batalhar", formato: "double" }, "Batalha dupla"), ask("Trocar Pokémon", "arrow-left-right", { acao: "trocar" })));
    }
    return el("div", { class: "meet" }, parts);
  }
  function invite(com: string, body: object) {
    if (meeting && !meeting.erro && !meeting.aviso) return;
    const asked = { id: "", com, since: Date.now() } as NonNullable<typeof meeting>;
    const fail = (erro: string) => {
      if (meeting !== asked) return;
      asked.erro = erro;
      if (picked) renderPlayerCard();
    };
    meeting = asked;
    renderPlayerCard();
    postTravel({ ...body, com }).then(
      (reply) => {
        if (!reply.ok) return fail(reply.erro || "Não deu para enviar o convite.");
        asked.id = reply.pedido.id;
        meetIds.add(asked.id);
        if (lastResult && lastResult.id === asked.id) return meetAnswer(lastResult);
        const tick = () => {
          if (!alive() || meeting !== asked || asked.erro || asked.aviso) return;
          if (Date.now() - asked.since >= 45_000) return fail("O bot demorou para responder. Tente de novo em instantes.");
          loadTravel("?leve=1").then(() => setTimeout(tick, streamOpen ? 8000 : 1500));
        };
        setTimeout(tick, streamOpen ? 8000 : 1500);
      },
      () => fail("Sem conexão com o site. Tente de novo."),
    );
  }
  /** A resposta do bot ao convite (ao vivo ou na busca de reserva); a de uma viagem não é daqui. */
  function meetAnswer(result: any): boolean {
    if (!result || !meetIds.has(result.id)) return false;
    if (meeting?.id === result.id && !meeting!.erro && !meeting!.aviso) {
      if (result.erro) meeting!.erro = result.erro;
      else Object.assign(meeting!, { aviso: result.aviso || "Convite enviado.", link: result.link });
      if (picked) renderPlayerCard();
    }
    return true;
  }
  listen(window, NOW_OPENED, () => playerCard && closePlayerCard());
  function closePlayerCard() {
    playerCard?.remove();
    playerCard = null;
    picked = null;
    for (const node of stage.querySelectorAll<HTMLElement>(".pl.sel")) node.classList.remove("sel");
    schedulePlayersPanel();
  }
  /** Seguir: o mapa vai junto com o boneco (até arrastar o mapa ou parar na pílula embaixo). */
  function startFollowing(id: string) {
    following = id;
    followPaused = false;
    follow = false;
    try {
      localStorage.setItem(FOLLOW_KEY, id);
    } catch {}
    if (people.has(id)) focusPlayer(id, false);
    renderFollow();
    if (picked) renderPlayerCard();
  }
  /** A pílula de baixo: quem você segue, Voltar quando arrastou o mapa (pausa) e Parar, o único jeito de desligar. */
  function renderFollow() {
    const person = following ? people.get(following) : null;
    if (person) {
      followData = person.data;
      try {
        localStorage.setItem(FOLLOW_KEY + ".quem", JSON.stringify(person.data));
      } catch {}
    }
    followHere = Boolean(person);
    if (!following || !followData) return followBox.replaceChildren();
    // saiu do mapa (fechou o jogo, ou o site deixou de ver): a pílula fica, e quando ele voltar o mapa segue de novo
    const away = !person;
    const back = followPaused && !away ? el("button", { type: "button", onclick: () => startFollowing(following!) }, "Voltar") : null;
    const label = away ? nameOf(followData) + " saiu do mapa" : (followPaused ? "Seguindo (pausado) " : "Seguindo ") + nameOf(followData);
    followBox.replaceChildren(el("div", { class: "follow" + (followPaused || away ? " paused" : ""), role: "status" }, avatar(followData, 30), el("span", null, label), back, el("button", { type: "button", onclick: stopFollowing }, "Parar")));
  }
  function pauseFollowing() {
    if (!following || followPaused) return;
    followPaused = true;
    renderFollow();
  }
  /** Ver pelo jogo de outro: busca o mapa dele (só de quem divide servidor com você) e troca tudo o que o mapa mostra. */
  let lensAt = 0;
  let lensBusy = false;
  function enterLens(id: string, nome: string) {
    if (lensBusy) return;
    lensBusy = true;
    fetch("/api/eu/mapa?de=" + encodeURIComponent(id), { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !reply.jogo) {
          showStatus("Não deu para abrir o mapa de " + nome + " agora.");
          statusTimer = setTimeout(hideStatus, 4000);
          return;
        }
        if (!lens) mine = me;
        lens = { id, nome };
        me = reply.jogo;
        lensAt = me.atualizado || 0;
        scene.setSubject(id);
        lensBox.replaceChildren(
          el("div", { class: "follow lens", role: "status" }, icon("eye"), el("span", null, "Vendo pelo jogo de " + nome), el("button", { type: "button", onclick: leaveLens }, "Voltar")),
        );
        syncMarkers();
        reloadImage(true);
        renderStage();
        focusPlayer(id, true);
      })
      .catch(() => {})
      .finally(() => (lensBusy = false));
  }
  function leaveLens() {
    if (!lens) return;
    lens = null;
    me = mine;
    mine = null;
    scene.setSubject("");
    lensBox.replaceChildren();
    syncMarkers();
    if (picked) renderPlayerCard();
    refresh();
  }
  /** O outro jogador salvou: o mapa dele de novo (as imagens só mudam se a história dele mudou). */
  function lensCheck() {
    if (!lens || lensBusy) return;
    const person = people.get(lens.id);
    if (!person || person.data.atualizado <= lensAt) return;
    lensAt = person.data.atualizado;
    const asked = lens;
    lensBusy = true;
    fetch("/api/eu/mapa" + lensQuery(true), { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !reply.jogo || asked !== lens) return;
        const changed = reply.jogo.versao !== me.versao || JSON.stringify(reply.jogo.escuro || null) !== JSON.stringify(me.escuro || null) || JSON.stringify(reply.jogo.escondidos || null) !== JSON.stringify(me.escondidos || null);
        const tripChanged = (reply.jogo.viagem || null) !== (me.viagem || null);
        me = reply.jogo;
        syncMarkers();
        if (tripChanged && !changed) scene.loadActors(actorsVersion());
        if (changed) {
          const keep = { tx, ty, zoom };
          reloadImage(true);
          renderStage();
          ({ tx, ty, zoom } = keep);
          apply();
        }
      })
      .catch(() => {})
      .finally(() => (lensBusy = false));
  }
  function stopFollowing() {
    following = null;
    followPaused = false;
    followData = null;
    followHere = false;
    try {
      localStorage.removeItem(FOLLOW_KEY);
      localStorage.removeItem(FOLLOW_KEY + ".quem");
    } catch {}
    followBox.replaceChildren();
    if (picked) renderPlayerCard();
  }
  stage.addEventListener("click", (event) => {
    const node = (event.target as Element).closest<HTMLElement>(".pl");
    if (!node || moved) return;
    event.stopPropagation();
    if (!pickStacked(event)) showPlayerCard(node.dataset.id ?? "");
  });

  /**
   * Um jogador ou NPC parado na porta cobre o marcador dela, e num lugar cheio há vários jogadores no mesmo bloco: com
   * mais de uma coisa embaixo do clique, um menu pequeno pergunta qual delas. De quem está em blocos diferentes vale o que
   * aparece na frente. Devolve false quando só tem uma e o clique segue normal.
   */
  function pickStacked(event: MouseEvent): boolean {
    const seen = new Set<HTMLElement>();
    for (const element of document.elementsFromPoint(event.clientX, event.clientY)) {
      const node = element.closest<HTMLElement>(".mk, .pl");
      if (node && !node.hidden && stage.contains(node) && !node.classList.contains("mk-gone")) seen.add(node);
    }
    // você aparece duas vezes (o boneco e o marcador "Você está aqui"): fica um só
    const players = [...seen].flatMap((node) => (node.classList.contains("pl") ? [people.get(node.dataset.id ?? "")] : [])).filter((person): person is Person => Boolean(person?.spot));
    const front = players.reduce<Person | null>((best, person) => (!best || person.spot!.y > best.spot!.y ? person : best), null);
    const behind = new Set(players.filter((person) => Math.abs(person.spot!.y - front!.spot!.y) >= 8 || Math.abs(person.spot!.x - front!.spot!.x) >= 8).map((person) => person.node));
    const nodes = [...seen].filter((node) => !behind.has(node) && !(node.classList.contains("you") && [...seen].some((other) => other.classList.contains("me"))));
    if (nodes.length === 1 && front && nodes[0] === front.node) {
      showPlayerCard(front.data.id);
      return true;
    }
    if (nodes.length < 2) return false;
    nodes.sort((a, b) => Number(b.classList.contains("me")) - Number(a.classList.contains("me")) || Number(a.classList.contains("pl")) - Number(b.classList.contains("pl")) || (a.dataset.tip ?? "").localeCompare(b.dataset.tip ?? "", "pt-BR"));
    closePointMenu();
    const rect = viewport.getBoundingClientRect();
    const px = (event.clientX - rect.left - tx) / zoom;
    const py = (event.clientY - rect.top - ty) / zoom;
    const options = nodes.map((node) => {
      const marker = (node as any).marker;
      const label = node.classList.contains("pl") ? (node.dataset.tip ?? "Jogador").split(" · ")[0]! : marker ? marker.title : "Você está aqui";
      const action = () => (node.classList.contains("pl") ? showPlayerCard(node.dataset.id ?? "") : marker ? selectMarker(marker) : showMe());
      return el("button", { type: "button", class: "ctx-opt", onclick: (click) => { click.stopPropagation(); closePointMenu(); action(); } }, label);
    });
    pointMenu = el("div", { class: "ctx", role: "menu", style: "left:" + px + "px;top:" + py + "px;max-width:none" }, el("p", { class: "ctx-title" }, "O que tem aqui"), el("div", { class: "ctx-list" }, options));
    pointMenu.addEventListener("wheel", (wheel) => wheel.stopPropagation());
    pointMenu.addEventListener("click", (click) => click.stopPropagation());
    pointMenu.addEventListener("pointerdown", (down) => down.stopPropagation());
    stage.append(pointMenu);
    fitPointMenu(px, py);
    const first = pointMenu.querySelector(".ctx-opt");
    if (first) first.focus({ preventScroll: true });
    return true;
  }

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
    // caverna escura: o servidor manda só o que você vê dela (com Flash, tudo; sem, o que está perto; fora dela, nada)
    for (const entry of Object.values<any>(data.views)) if (entry.escura) entry.markers = (me && me.marcadores && me.marcadores[entry.id]) || [];
    for (const entry of Object.values<any>(data.views)) {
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
    return "/img/mapa/" + id + ".png?v=" + mapVersion() + "-" + version + lensQuery(false);
  }


  /**
   * Vai até o jogador (ou até o boneco, se ele está viajando) já com zoom de perto: umas 13 casas na menor medida.
   * panel: abre o painel "Você está aqui" (acompanhando você de um mapa para outro, o painel fica como estava).
   */
  function goToMe(panel = true, opening = false) {
    if (lens) return focusPlayer(lens.id, false);
    if (!me || !me.voce) return;
    // a viagem ainda não chegou: quando chegar, se ele está andando, vai até o boneco
    if (!travel) loadTravel().then(() => walkerSpot() && goToMe(panel));
    if (walkerSpot()) follow = true;
    const where = mySpot()!;
    if (!view || view.id !== where.view) openView(where.view, { x: where.x, y: where.y, area: where.view === data.region }, opening ? "replace" : "push");
    else {
      reloadImage(true);
      renderStage();
    }
    // no celular, ir até você mostra o mapa: o painel fica só na alça (quem quiser, puxa)
    if (panel) showMe(false);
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

  /** O ponto do mapa em que você está agora; viajando, o do boneco no caminho (o ao vivo já traz, antes de a viagem chegar). */
  function mySpot(): { view: string; x: number; y: number } | null {
    const spot = walkerSpot();
    if (spot && data.views[spot.v]) return { view: spot.v, x: spot.x, y: spot.y };
    const self = [...people.values()].find((person) => person.data.voce && person.data.viagem);
    const live = self && currentSpot(self, performance.now(), clock());
    if (live && data.views[live.v]) return { view: live.v, x: live.x + 8, y: live.y + 8 };
    return me && me.voce ? { view: me.voce.view, x: me.voce.x + 8, y: me.voce.y + 8 } : null;
  }

  /** O que o seu personagem está fazendo agora (a pé, de Bicycle, surfando, viajando, em batalha). */
  function selfStatus() {
    const text = me.estado || "a pé";
    return text.charAt(0).toUpperCase() + text.slice(1) + ".";
  }
  /** open: false só redesenha o painel já aberto (a história mudou ou você trocou de mapa), sem mexer na aba nem na rolagem. */
  function showMe(expand = true, open = true) {
    selected = null;
    markSelected();
    if (open) openSheet(expand, "voce");
    const scroll = panel.scrollTop;
    const parts = [head("navigation", "you", "Você está aqui", me.lugar)];
    parts.push(el("p", { class: "me-status" }, icon(BALLOONS[me.balao] || FORM_ICON[me.forma] || "footprints"), el("span", { id: "me-status" }, selfStatus())));
    parts.push(el("div", { class: "travel", id: "travel-box" }, travelParts()));
    const live: any[] = [];
    for (const [viewId, indexes] of Object.entries<any>(me.agora)) {
      for (const index of Object.keys(indexes)) {
        const marker = data.views[viewId].markers[index];
        if (marker && !marker.gone && marker.info && marker.info.actions.length && indexes[index].some((caseIndex) => marker.info.cases[caseIndex].steps.some((step) => step.kind === "do"))) live.push([viewId, marker]);
      }
    }
    if (live.length) {
      // agrupado por lugar (o seu primeiro, aberto), e as pessoas iguais juntas: "Pescador ×3" vai de um em um
      const groups = new Map<any, any>();
      for (const [viewId, marker] of live) {
        const where = data.views[viewId];
        const area = viewId === data.region ? areaAt(marker.x + 1, marker.y + 1, where) : null;
        const label = area ? area.label : where.label;
        if (!groups.has(label)) groups.set(label, { here: label === me.lugar, total: 0, items: new Map<any, any>() });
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
    panel.scrollTop = open ? 0 : scroll;
  }

  function openMarker(viewId, marker) {
    if (view.id !== viewId) openView(viewId, { x: marker.x + 8, y: marker.y + 8 });
    else centerOn(marker.x + 8, marker.y + 8);
    selectMarker(marker);
  }

  function conds(when) {
    return el("div", { class: "conds" }, when.map((text) => el("span", { class: "when" }, text)));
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
    const parts: any[] = [];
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
      const summary = el("summary", {}, entry.when.length ? conds(entry.when) : el("span", { class: "when" }, "Sempre"), current ? el("span", { class: "now" }, icon("navigation"), "Agora") : null);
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
  function openView(id, focus?, how = "push") {
    const next = data.views[id];
    if (!next) return;
    if (how === "push" && view) {
      // guarda onde a câmera estava para o voltar trazer de volta igual
      history.replaceState({ ...(history.state || {}), view: view.id, cam: { tx, ty, zoom } }, "");
    }
    const changed = !view || view.id !== id;
    const from = view && view.id;
    if (changed && view && mobile.matches) setSheet("peek");
    view = next;
    mapx.classList.toggle("dentro", !next.tiles);
    selected = null;
    img.width = view.width;
    img.height = view.height;
    stage.style.width = view.width + "px";
    stage.style.height = view.height + "px";
    if (changed) {
      tileLayer.replaceChildren();
      tileNodes.clear();
      hideStatus();
      if (next.tiles) {
        loadingTiles = id;
        setLoading(true);
      }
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
      const target = focus || (indoor ? { x: view.width / 2, y: view.height / 2 } : centerOf(view.areas.find((area) => area.map === homeTown)));
      centerOn(target.x, target.y);
    }
    const middle = { x: (visibleWidth() / 2 - tx) / zoom, y: (visibleHeight() / 2 - ty) / zoom };
    const area = focus && (focus.area || focus.cam) ? areaAt(focus.cam ? middle.x : focus.x, focus.cam ? middle.y : focus.y) : indoor ? view.areas[0] : focus ? areaAt(focus.x, focus.y) : view.areas.find((entry) => entry.map === homeTown);
    if (focus && focus.flash) flashAt(focus.x, focus.y);
    if (area) showArea(area, true);
    const local = indoor ? id : area && area.map !== homeTown ? area.map : "";
    if (how === "push" && changed) history.pushState({ view: id, from, depth: ((history.state && history.state.depth) || 0) + 1 }, "", urlFor(local));
    else history.replaceState({ ...(history.state || {}), view: id }, "", urlFor(local));
    current = indoor ? id : area ? "a:" + area.map : "";
    jumpLabel.textContent = indoor ? view.label : area ? area.label : "Ir para…";
  }

  listen(window, "popstate", (event) => {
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
    const node = markerNodes.find((entry) => entry.node.dataset.index === String(index))?.node;
    if (node) {
      node.classList.remove("flash");
      void node.offsetWidth;
      node.classList.add("flash");
    }
  }

  function markSelected() {
    const index = selected ? String(view.markers.indexOf(selected)) : null;
    for (const { node } of markerNodes) node.classList.toggle("on", node.dataset.index === index);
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
      parts.push(<any>el("ul", { class: "say" + (marker.kind === "sign" ? " sign" : "") }, marker.lines.map((line) => el("li", {}, line))));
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

  function showArea(area, quiet?) {
    // sem abrir a aba: quem está vendo a lista de jogadores continua nela
    if (quiet) {
      if (!panel.hidden) showTab("lugar");
    } else {
      selected = null;
      markSelected();
      openSheet();
    }
    const parts = [head(area.indoor ? "house" : "map", "area", area.label, area.soon ? "Ainda não está no jogo" : area.indoor ? "Lugar fechado" : "Cidade ou rota")];
    if (area.soon) {
      parts.push(el("p", {}, "Este lugar ainda não abriu no SlideDex."));
      panel.replaceChildren(...parts);
      return;
    }
    for (const mark of allMarks())
      if (mark.mapa === area.map) parts.push(el("p", { class: "ev-note " + mark.tom }, mark.especie ? el("img", { src: "/img/pokemon/" + mark.especie + "/icon.png", alt: "", width: 32, height: 32 }) : null, el("span", {}, el("b", {}, ...emojiNodes(mark.emoji + " " + mark.nome + " agora")), mark.efeito)));
    const own = editionSeen ?? me?.edicao;
    const wilds = (own && area.versions?.[own]) ?? area.encounters;
    const scripted = (own && area.scriptedVersions?.[own]) ?? area.scripted;
    if (area.versions || area.scriptedVersions) {
      const base = data.region === "hoenn" ? "emerald" : "firered";
      const options: EditionId[] = editionsOf(data.region === "hoenn" ? "hoenn" : "kanto");
      parts.push(
        el(
          "div",
          { class: "ver-row", role: "group", "aria-label": "Versão do jogo" },
          options.map((id) => el("button", { type: "button", class: "ver-btn", "aria-pressed": String(id === (own ?? base)), onclick: () => ((editionSeen = id), showArea(area)) }, EDITIONS[id].label)),
        ),
      );
    }
    for (const table of wilds) {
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
    if (scripted?.length) {
      parts.push(el("h3", {}, icon("gift"), "Presentes, prêmios, trocas e encontros únicos"));
      parts.push(
        el(
          "table",
          {},
          el("thead", {}, el("tr", {}, el("th", {}, "Pokémon"), el("th", {}, "Como"))),
          el(
            "tbody",
            {},
            scripted.map((row) =>
              el("tr", {}, el("td", {}, el("a", { href: "/pokedex/" + row.name }, el("img", { src: "/img/pokemon/" + row.name + "/icon.png", alt: "", width: 32, height: 32 }), row.label)), el("td", {}, row.detail)),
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
    panel.replaceChildren(...parts);
    panel.scrollTop = 0;
  }

  // A viagem a pé pelo site: o bot é quem anda (ele busca o pedido a cada poucos segundos). Aqui fica a lista de lugares,
  // o caminho desenhado no mapa e o boneco andando por ele até a próxima parada.
  let travel: any = null;
  let route: any = null;
  /** As paradas que a prévia prevê (treinador que vê o caminho, cena da história), marcadas no mapa só com o trajeto dela. */
  let routeStops: { route: any; stops: { kind: "trainer" | "scene"; nome: string; ponto: any }[] } | null = null;
  let waiting: any = null;
  /** O último ponto clicado no mapa (a viagem vai até o bloco exato). */
  let clicked: any = null;
  /** Diferença entre o relógio do servidor e o daqui: o tempo da viagem vem do bot, não do relógio do computador. */
  let skew = 0;
  const clock = () => Date.now() + skew;
  /** Durante a viagem o mapa acompanha o boneco, como no GPS (até a pessoa arrastar o mapa). */
  let follow = false;
  /** O que mudou desde a última busca da viagem (para não redesenhar o painel à toa a cada poucos segundos). */
  let travelSig = "";
  let travelAsked: Promise<any> | null = null;
  function loadTravel(query = ""): Promise<any> {
    // o painel, o ir até você e a abertura do mapa pedem juntos: vai um pedido só
    if (query) return askTravel(query);
    return (travelAsked ??= askTravel("").finally(() => (travelAsked = null)));
  }
  function askTravel(query: string): Promise<any> {
    if (!own()) return Promise.resolve(null);
    const sent = Date.now();
    return fetch("/api/eu/viagem" + query, { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        if (!reply || !reply.jogo) return null;
        if (reply.agora) skew = reply.agora - Math.round((sent + Date.now()) / 2);
        // o convite para outro jogador responde no cartão dele, não no painel da viagem
        if (meetAnswer(reply.resultado)) reply.resultado = null;
        if (reply.pedido && (reply.pedido.acao === "batalhar" || reply.pedido.acao === "trocar")) reply.pedido = null;
        if (reply.viagem && reply.viagem.caminho) {
          stepCounts(reply.viagem.caminho);
          carryLag(travel && travel.viagem, reply.viagem, clock());
        }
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
        if (slot) slot.replaceChildren(...[areaTrip(slot.dataset.map ?? "")].filter((node): node is HTMLDivElement => Boolean(node)));
        return reply;
      })
      .catch(() => null);
  }
  /** O "Viajar até aqui" do painel de um lugar (some quando já há viagem ou pedido esperando o bot). */
  function areaTrip(map: string) {
    if (!personal() || !travel || travel.pedido || waiting) return null;
    // o ponto clicado tem o menu dele no mapa; aqui fica só a viagem até o lugar
    const point: any = null;
    const buttons: any[] = [];
    const trip = !travel.viagem && travel.lugares ? travel.lugares.filter((place) => place.mapa === map).sort((a, b) => a.chave.localeCompare(b.chave))[0] : null;
    if (trip) buttons.push(el("button", { type: "button", class: point ? "btn" : "btn primary", onclick: () => showPlan(trip.chave) }, icon("footprints"), el("span", {}, "Viajar até " + trip.nome + " (~" + duration(trip.ms) + ")")));
    return buttons.length ? el("div", { class: "travel-actions" }, buttons) : null;
  }
  function repelLine(info) {
    if (info.repelAtivo > 0) return "Repel ativo: mais " + info.repelAtivo + " passos" + (info.viagem && info.viagem.repel ? " (quando acabar, usa outro)" : "") + ".";
    return info.viagem && info.viagem.repel ? "Sem Repel agora; quando precisar, usa outro." : "Sem Repel: os Pokémon selvagens podem parar a viagem no mato.";
  }
  function repelPicker(label, extra, name?) {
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
    const parts: any[] = [];
    if (trip.cura) parts.push(el("p", { class: "travel-note" }, icon("heart-pulse"), el("span", {}, "Equipe fraca: antes, uma parada em " + trip.cura + " para curar todo mundo.")));
    const queue = trip.fila || [];
    if (queue.length) parts.push(el("p", { class: "muted small" }, "Depois: " + queue.join(" → ") + "."));
    const towns = trip.cidades || [];
    const controls: any[] = [];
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
    if (!travel) return [...parts, el("div", { class: "travel-wait", role: "status" }, el("span", { class: "sr-only" }, "Carregando a viagem"), el("span", { class: "skel" }), el("span", { class: "skel" }), el("span", { class: "skel" }))];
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
      parts.push(el("div", { class: "travel-actions" }, el("button", { type: "button", class: "btn", onclick: () => send("cancelar") }, icon("x"), el("span", {}, "Encerrar viagem")), repelPicker("Usar Repel…", { acao: "repel" })));
      parts.push(el("p", { class: "hint" }, icon("info"), el("span", {}, "Quando algo acontecer no caminho (Pokémon selvagem, treinador, cena), o aviso chega no seu tópico de jogo no Discord.")));
      setTimeout(() => alive() && updateTripTexts(tripNow()), 0);
      return parts;
    }
    if (trip) {
      parts.push(el("p", {}, "A viagem até ", el("strong", {}, trip.destino), " está parada. Se algo aconteceu no caminho, resolva no Discord e continue."));
      parts.push(el("p", { class: "muted small" }, repelLine(travel)));
      parts.push(...queueParts(trip));
      parts.push(el("div", { class: "travel-actions" }, el("button", { type: "button", class: "btn primary", onclick: () => send("continuar") }, icon("footprints"), el("span", {}, "Continuar viagem")), el("button", { type: "button", class: "btn", onclick: () => send("cancelar") }, icon("x"), el("span", {}, "Encerrar")), travel.repelAtivo > 0 ? null : repelPicker("Continuar com Repel…", { acao: "continuar" })));
      return parts;
    }
    if (!travel.canal) return [...parts, el("p", { class: "muted" }, "Primeiro, use .jogar no Discord. Depois é só escolher aonde ir.")];
    if (!travel.podeViajar) return [...parts, el("p", { class: "muted" }, "Daqui não dá para começar uma viagem. Saia para uma rua, rota ou caverna no jogo.")];
    if (!travel.lugares.length) return [...parts, el("p", { class: "hint" }, icon("map-pin"), el("span", {}, pointHint() + " e escolha Viajar até aqui."))];
    parts.push(el("p", { class: "muted" }, pointHint() + " ou escolha um lugar:"));
    parts.push(el("div", { class: "goto" }, travel.lugares.map((place) => el("button", { type: "button", onclick: () => showPlan(place.chave) }, icon("map-pin"), el("span", {}, place.nome), el("small", {}, duration(place.ms))))));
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
    const fit = Math.min(visibleWidth() / (x1 - x0 + 96), visibleHeight() / (y1 - y0 + 96));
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
    openSheet(true, "voce");
    // enquanto o bot calcula: o formato dos trajetos (esqueleto) e a Poké Ball girando
    const skeleton = el("div", { class: "routes", role: "status", "aria-busy": "true", "aria-live": "polite" }, el("span", { class: "sr-only" }, "Calculando os trajetos…"), [0, 1, 2].map(() => el("div", { class: "route-opt loading", "aria-hidden": "true" }, el("span", { class: "skel route-skel" }), el("span", { class: "spinner" }), el("span", { class: "skel route-skel short" }))));
    panel.replaceChildren(head("footprints", "you", "Viagem", "Calculando o caminho…"), skeleton);
    loadTravel(query).then(() => {
      const plan = travel && travel.plano;
      const back = el("button", { type: "button", class: "btn", onclick: () => { if (!(travel && travel.viagem)) route = null; altRoutes = []; closePointMenu(); drawTravel(); showMe(); } }, icon("arrow-left"), el("span", {}, "Voltar"));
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
        routeStops = chosen.previa ? { route, stops: [...chosen.previa.treinadores.map((trainer) => ({ kind: "trainer" as const, nome: trainer.nome, ponto: trainer.ponto })), ...chosen.previa.cenas.map((scene) => ({ kind: "scene" as const, nome: "Cena da história · " + scene.lugar, ponto: scene.ponto }))] } : null;
        altRoutes = rotas.filter((rota) => rota !== chosen).map((rota) => rota.caminho);
        drawTravel();
        const parts = [head("footprints", "you", "Viagem até " + plan.nome, chosen.nomes.join(" → "))];
        if (rotas.length > 1) parts.push(el("p", { class: "muted small" }, "Escolha o trajeto:"));
        parts.push(
          el(
            "div",
            { class: "routes", role: "radiogroup", "aria-label": "Trajetos" },
            rotas.map((rota) => {
              const fastest = rotas.find((other) => other.via === "");
              const extra = rota.via === "desafiar" && fastest && rota.passos > fastest.passos ? "+" + (rota.passos - fastest.passos).toLocaleString("pt-BR") + " que o mais rápido" : null;
              const trainers = rota.previa ? rota.previa.treinadores.length : 0;
              const fought = rota.via === "desafiar" ? "enfrenta " + trainers + (trainers === 1 ? " treinador" : " treinadores") : trainers ? trainers + (trainers === 1 ? " treinador" : " treinadores") : "sem treinadores";
              const facts = [rota.passos.toLocaleString("pt-BR") + " passos", extra, rota.previa ? (rota.previa.mato ? rota.previa.mato + " no mato" : "sem mato") : null, rota.previa ? fought : null].filter(Boolean);
              return el(
                "button",
                { type: "button", role: "radio", class: "route-opt" + (rota === chosen ? " on" : ""), "aria-checked": String(rota === chosen), onclick: () => { chosen = rota; render(); } },
                el("span", { class: "route-name" }, rota.rotulo || "Trajeto"),
                el("strong", { class: "route-time" }, "~" + duration(rota.ms)),
                el("span", { class: "route-facts" }, facts.join(" · ")),
              );
            }),
            // a alternativa que não serve para este caminho: desativada, com o motivo
            (plan.indisponiveis || []).map((off) => el("button", { type: "button", role: "radio", class: "route-opt off", disabled: true, "aria-checked": "false", "aria-disabled": "true" }, el("span", { class: "route-name" }, off.rotulo), el("span", { class: "route-facts" }, off.motivo))),
          ),
        );
        const error = travel && travel.resultado && travel.resultado.erro && clock() - travel.resultado.at < 60000 ? resultNode() : null;
        if (error) parts.push(error);
        parts.push(el("div", { class: "travel-actions" }, el("button", { type: "button", class: "btn primary", onclick: () => send("partir", { lugar: plan.chave, ...(chosen.via ? { via: chosen.via } : {}) }, plan.nome) }, icon("footprints"), el("span", {}, "Partir")), repelPicker("Partir com Repel…", { acao: "partir", lugar: plan.chave, ...(chosen.via ? { via: chosen.via } : {}) }, plan.nome), back));
        parts.push(el("p", { class: "muted small" }, repelLine(travel)));
        if (chosen.previa) parts.push(previewNode(chosen.previa, chosen.via));
        panel.replaceChildren(...parts);
      };
      render();
    });
  }
  /** O que tem no caminho, como as paradas de um trajeto: treinadores, cenas, mato, cavernas e Centros. */
  function previewNode(preview, via = "") {
    const goTo = (point) => {
      if (!point) return;
      if (point.v !== view.id) openView(point.v, { x: point.x, y: point.y, flash: true });
      else {
        centerOn(point.x, point.y);
        flashAt(point.x, point.y);
      }
    };
    const rows: any[] = [];
    const row = (iconName, title, detail, extra?) => rows.push(el("li", {}, el("span", { class: "act-ic" }, icon(iconName)), el("div", {}, el("strong", {}, title), detail ? el("p", { class: "muted small" }, detail) : null, extra || null)));
    if (preview.treinadores.length) {
      const chips = el("div", { class: "places" }, preview.treinadores.map((trainer) => el("button", { type: "button", onclick: () => goTo(trainer.ponto) }, icon("swords"), trainer.nome + " · " + trainer.lugar)));
      if (via === "desafiar") row("swords", preview.treinadores.length + (preview.treinadores.length === 1 ? " treinador para enfrentar" : " treinadores para enfrentar"), "O caminho passa na frente de cada treinador que você ainda não enfrentou nos mapas do trajeto. Depois de cada vitória, a viagem segue sozinha para o próximo e, no fim, para o destino.", chips);
      else row("swords", preview.treinadores.length + (preview.treinadores.length === 1 ? " treinador vê o caminho" : " treinadores veem o caminho"), "Cada um para a viagem para uma batalha. Em Opções, Evitar treinadores desvia quando dá.", chips);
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
    const viaPost = () => fetch("/api/eu/viagem", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((response) => response.json().catch(() => ({})));
    return live.isOpen() ? live.request("viagem", body).then((reply) => reply.body || {}, viaPost) : viaPost();
  }
  function send(acao, extra = {}, name = "") {
    const body: any = { ...extra };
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
        if (acao === "partir" && mobile.matches) setSheet("peek");
        renderTripCard();
        // a resposta do bot chega pelos eventos ao vivo (às vezes antes desta resposta); sem eles, pergunta a cada 1,5 s
        if (lastResult && lastResult.id === id) {
          finishWaiting();
          return;
        }
        const tick = () => {
          if (!alive() || !waiting || waiting.id !== id) return;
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
  /** Os pedaços do caminho que ficam nesta vista, com a linha já andada de cada um (atualizada enquanto ele anda). */
  let trailRuns: any[] = [];
  /** Os outros trajetos possíveis (antes de partir), em cinza por baixo do escolhido. */
  let altRoutes: any[] = [];
  function drawTravel() {
    if (!view) return;
    for (const node of stage.querySelectorAll<HTMLElement>(".trail, .trail-end, .trip-stop")) node.remove();
    trailRuns = [];
    if (!route || !route.length) {
      walker?.remove();
      return;
    }
    if (travel && travel.viagem) altRoutes = [];
    for (const alt of altRoutes) {
      const runs: any[] = [];
      let run: any = null;
      for (const point of alt) {
        if (point.v !== view.id || point.g) run = null;
        if (point.v !== view.id) continue;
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
    // parada (o treinador, o selvagem, a cena): o caminho fica marcado como andado até onde você parou
    const here = !moving && travel && travel.viagem && me && me.voce ? me.voce : null;
    const stopAt = here ? route.findIndex((point) => point.v === here.view && point.x === here.x + 8 && point.y === here.y + 8) : -1;
    let current: any = null;
    route.forEach((point, index) => {
      // fora desta vista ou depois de um trecho escondido (caverna escura): a linha quebra
      if (point.v !== view.id || point.g) current = null;
      if (point.v !== view.id) return;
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
        run.done = moving || stopAt >= 0 ? line("done", "") : null;
      }
      stage.append(svg);
    }
    const last = route[route.length - 1];
    if (last.v === view.id) stage.append(el("div", { class: "trail-end", style: "left:" + last.x + "px;top:" + last.y + "px", "data-tip": "Destino" }, icon("flag")));
    // antes de partir: onde a viagem deve parar (o treinador que vê o caminho, a cena), no ponto do mapa
    if (routeStops && routeStops.route === route && !(travel && travel.viagem))
      for (const stop of routeStops.stops)
        if (stop.ponto && stop.ponto.v === view.id) stage.append(el("div", { class: "trip-stop " + stop.kind, style: "left:" + stop.ponto.x + "px;top:" + stop.ponto.y + "px", "data-tip": stop.kind === "trainer" ? stop.nome + " vê o caminho: a viagem para numa batalha" : stop.nome }, icon(stop.kind === "trainer" ? "swords" : "clapperboard")));
    lastDone = "";
    const now = tripNow();
    placeWalker(now);
    updateTrail(now ?? (stopAt >= 0 ? { index: stopAt, spot: route[stopAt] } : null));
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
    if (!spot) return null;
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
  let walker: any = null;
  /** O boneco andando (e o alfinete "Você está aqui" junto com ele). */
  function placeWalker(now: any = tripNow()) {
    const spot = view && now ? now.spot : null;
    if (!spot || spot.v !== view.id) {
      if (walker) walker.remove();
      walker = null;
      walkerGuest = null;
      return;
    }
    const form = FORMS[spot.forma] || FORMS[""];
    const src = spriteUrl({ menina: own() && own().menina, visual: own() && own().visual }, spot.lado, spot.forma, true);
    if (!walker || !walker.isConnected) {
      if (walker) walker.remove();
      walker = el("div", { class: "walker", "data-tip": "Você, viajando", role: "img", "aria-label": "Você" }, el("span", { class: "walker-sprite" }));
      stage.append(walker);
      for (const person of people.values()) if (person.data.voce) hidePerson(person);
    } else if (rendering) stage.append(walker);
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
    const dark = unlit();
    walker.classList.toggle("drawn", !dark);
    if (!dark) {
      const self = [...people.values()].find((person) => person.data.voce)?.data;
      const next = guestOf({ ...self, menina: own()?.menina, visual: own()?.visual, online: true, voce: true } as Player, { v: spot.v, x: spot.x - 8, y: spot.y - 8, lado: spot.lado, forma: spot.forma, moving: Boolean(spot.passo) && !now.stopped, passo: spot.passo, alto: spot.alto, ...(spot.pes ? { pes: spot.pes } : {}) }, performance.now());
      if (guestChanged(walkerGuest ?? undefined, next)) scene.invalidatePeople();
      walkerGuest = next;
    } else coverPerson(walker, spot.v, spot.x - 8 + form.dx, spot.y - 8 + form.dy, form.w, form.h, [...people.values()].find((person) => person.data.voce)?.data.tetos, spot.alto);
    walker.style.transform = "translate(" + (spot.x - 8 + form.dx).toFixed(2) + "px," + (spot.y - 8 + form.dy).toFixed(2) + "px)";
    const you = stage.querySelector<HTMLElement>(".mk.you");
    if (you) {
      you.style.left = Math.round(spot.x - 8) + "px";
      you.style.top = Math.round(spot.y - 8) + "px";
    }
    updateDark();
  }
  /**
   * O cartão da viagem em cima do mapa, como o do GPS: para onde, quanto falta (contando), a barra do caminho, Seguir
   * e Encerrar. Aparece também logo depois do Partir, para desfazer se escolheu o lugar errado.
   */
  const tripCard = el("div", { class: "trip-card", role: "status", "aria-live": "polite" });
  tripCard.hidden = true;
  // no celular o cartão da viagem fica no topo da gaveta (como a chegada no GPS do Google Maps)
  const dockTripCard = () => (mobile.matches ? sheetTop.prepend(tripCard) : mapx.append(tripCard));
  dockTripCard();
  listen(mobile, "change", dockTripCard);
  function renderTripCard() {
    const trip = travel && travel.viagem;
    const leaving = Boolean(waiting && waiting.acao === "partir" && !trip);
    if (!personal() || (!trip && !leaving)) {
      tripCard.hidden = true;
      tripCard.replaceChildren();
      return;
    }
    const busy = Boolean(waiting && !leaving);
    const button = (label, iconName, action, primary?) => el("button", { type: "button", class: "btn" + (primary ? " primary" : ""), onclick: action, ...(busy ? { disabled: "" } : {}) }, icon(iconName), el("span", {}, label));
    const parts: any[] = [];
    if (leaving) {
      parts.push(el("p", { class: "trip-title" }, icon("footprints"), el("span", {}, "Saindo para " + (waiting.nome || "o destino") + "…")));
      parts.push(el("p", { class: "trip-sub" }, "O bot começa a viagem em alguns segundos. Escolheu errado? Encerre aqui."));
      parts.push(el("div", { class: "trip-actions" }, button("Encerrar", "x", () => send("cancelar"))));
    } else if (trip.andando) {
      parts.push(el("p", { class: "trip-title" }, icon("navigation"), el("span", {}, trip.destino)));
      parts.push(el("div", { class: "trip-row" }, el("p", { class: "trip-time" }, el("strong", { id: "trip-left" }, "…"), el("span", { id: "trip-at" }, "")), el("div", { class: "trip-actions" }, button("Seguir", "locate-fixed", () => { follow = true; goToMe(); if (mobile.matches) setSheet("peek"); }), button("Encerrar", "x", () => send("cancelar")))));
      if (trip.total) parts.push(el("div", { class: "travel-progress" }, el("span", { id: "trip-bar" })));
      parts.push(el("p", { class: "trip-sub", id: "trip-steps" }, ""));
    } else {
      parts.push(el("p", { class: "trip-title" }, icon("pause"), el("span", {}, "Viagem parada: " + trip.destino)));
      parts.push(el("p", { class: "trip-sub" }, "Algo apareceu no caminho. Resolva no Discord e continue daqui."));
      parts.push(el("div", { class: "trip-actions" }, button("Continuar", "footprints", () => send("continuar"), true), button("Encerrar", "x", () => send("cancelar"))));
    }
    if (busy) parts.push(el("p", { class: "trip-sub" }, icon("hourglass"), el("span", {}, waiting.acao === "cancelar" ? " Encerrando…" : " Esperando o bot…")));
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
    // em Kanto, o nome lá em cima acompanha a área por onde o boneco passa
    const area = view.id === data.region ? areaAt(spot.x, spot.y) : null;
    if (area && current !== "a:" + area.map) {
      current = "a:" + area.map;
      jumpLabel.textContent = area.label;
    }
  }
  let nextCheck = 0;
  let textsAt = 0;
  let pollAt = 0;
  function tripFrame(time) {
    if (!alive()) return;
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
  const HOENN_CITIES = ["LITTLEROOT_TOWN", "OLDALE_TOWN", "PETALBURG_CITY", "RUSTBORO_CITY", "DEWFORD_TOWN", "SLATEPORT_CITY", "MAUVILLE_CITY", "VERDANTURF_TOWN", "FALLARBOR_TOWN", "LAVARIDGE_TOWN", "FORTREE_CITY", "LILYCOVE_CITY", "MOSSDEEP_CITY", "PACIFIDLOG_TOWN", "EVER_GRANDE_CITY"];
  const cityOrder = data.region === "hoenn" ? HOENN_CITIES : CITY_ORDER;
  const ISLANDS: [string, RegExp][] =
    data.region === "hoenn"
      ? [
          ["Sootopolis City", /^MAP_(SOOTOPOLIS_CITY|CAVE_OF_ORIGIN)/],
          ["Fundo do mar", /^MAP_(UNDERWATER|SEAFLOOR_CAVERN|SEALED_CHAMBER|ABANDONED_SHIP|MARINE_CAVE)/],
          ["Safari Zone", /^MAP_SAFARI_ZONE/],
          ["Battle Frontier", /^MAP_BATTLE_FRONTIER/],
          ["Ilhas de evento", /^MAP_(SOUTHERN_ISLAND|BIRTH_ISLAND|FARAWAY_ISLAND|NAVEL_ROCK)/],
          ["Outros lugares", /^MAP_(TERRA_CAVE|MIRAGE_TOWER|ARTISAN_CAVE|SS_TIDAL|TRAINER_HILL|DESERT_UNDERPASS)/],
        ]
      : [
          ["One Island", /^MAP_(ONE_ISLAND|MT_EMBER)/],
          ["Two Island", /^MAP_TWO_ISLAND/],
          ["Three Island", /^MAP_THREE_ISLAND/],
          ["Four Island", /^MAP_FOUR_ISLAND/],
          ["Five Island", /^MAP_FIVE_ISLAND/],
          ["Six Island", /^MAP_SIX_ISLAND/],
          ["Seven Island", /^MAP_(SEVEN_ISLAND|TRAINER_TOWER)/],
        ];
  let current = "";
  let pickerGroups: any[] = [];
  let active = -1;

  function buildPicker() {
    const region = data.views[data.region];
    const children: any = {};
    for (const [child, parent] of Object.entries<any>(parents)) (children[parent.view] = children[parent.view] || []).push(child);
    const tree = (id, depth, into, seen) => {
      for (const child of children[id] || []) {
        if (seen.has(child)) continue;
        seen.add(child);
        into.push({ value: child, label: data.views[child].label, depth });
        tree(child, depth + 1, into, seen);
      }
    };
    // cada prédio de Kanto vai para a cidade ou rota onde fica a porta dele
    const byArea = new Map<any, any>();
    const placed = new Set<any>();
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
    const seenAreas = new Set<any>();
    const areas = region.areas.filter((area) => !area.soon && !seenAreas.has(area.label) && seenAreas.add(area.label));
    const route = (area) => Number((/ROUTE(\d+)/.exec(area.map) || [])[1]);
    const cityIndex = (area) => {
      const index = cityOrder.findIndex((key) => area.map.includes(key));
      return index < 0 ? cityOrder.length : index;
    };
    const entriesOf = (area) => [{ value: "a:" + area.map, label: area.label, depth: 0, area: true }, ...(byArea.get(area.label) || [])];
    const cities = areas.filter((area) => !route(area)).sort((a, b) => cityIndex(a) - cityIndex(b));
    const routes = areas.filter((area) => route(area)).sort((a, b) => route(a) - route(b));
    const groups: any[] = [
      { title: "Cidades", icon: "house", entries: cities.flatMap(entriesOf) },
      { title: "Rotas", icon: "footprints", entries: routes.flatMap(entriesOf) },
    ];
    // Sevii Islands: não estão no mapa de Kanto; cada ilha abre como um mapa próprio
    const rest = Object.keys(data.views).filter((id) => id !== data.region && !placed.has(id) && !parents[id] && !/PROTOTYPE/.test(id));
    for (const [title, pattern] of ISLANDS) {
      const ids = rest.filter((id) => pattern.test(id));
      if (!ids.length) continue;
      const list: any[] = [];
      const seen = new Set<any>();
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
      groups.push({ title, subtitle: data.region === "hoenn" ? "Hoenn" : "Sevii Islands", icon: "waves", entries: list });
    }
    pickerGroups = groups;
  }

  function renderPicker() {
    const query = jumpQuery.value.trim();
    const parts: any[] = [];
    for (const group of pickerGroups) {
      const whole = query && searchMatches(group.title + " " + (group.subtitle || ""), query);
      // buscando, uma cidade que bate traz junto os lugares de dentro dela
      let keepArea = false;
      let area = "";
      // achado sozinho (a cidade dele não bateu): mostra de onde ele é ("Pokémon Tower · Lavender Town")
      const within = new Map<any, string>();
      const entries = group.entries.filter((entry) => {
        if (entry.depth === 0) area = entry.label;
        if (!query || whole) return true;
        if (entry.depth === 0) keepArea = searchMatches(entry.label, query);
        if (keepArea) return true;
        const hit = searchMatches(entry.label, query);
        if (hit && entry.depth > 0 && area && area !== group.title && !entry.label.includes(area.split(" ")[0])) within.set(entry, area);
        return hit;
      });
      if (!entries.length) continue;
      parts.push(el("div", { class: "pick-head" }, icon(group.icon), el("span", {}, group.title), group.subtitle ? el("small", {}, group.subtitle) : null));
      for (const entry of entries) {
        parts.push(
          el(
            "button",
            { type: "button", role: "option", class: "pick-item" + (entry.area ? " area" : "") + (entry.value === current ? " here" : ""), style: "--depth:" + Math.min(entry.depth, 2), "data-value": entry.value, "aria-selected": entry.value === current ? "true" : "false", onclick: () => choose(entry.value) },
            icon(entry.area ? "map-pin" : entry.depth ? "door-open" : "map"),
            el("span", {}, entry.label),
            within.has(entry) ? el("small", { class: "pick-in" }, within.get(entry)) : null,
          ),
        );
      }
    }
    if (!parts.length) parts.push(el("p", { class: "pick-empty" }, "Nenhum lugar com esse nome."));
    jumpList.replaceChildren(...parts);
    active = -1;
  }

  function items() {
    return [...jumpList.querySelectorAll<HTMLElement>(".pick-item")];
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
    const here = jumpList.querySelector<HTMLElement>(".pick-item.here");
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
        centerOn(centerOf(area).x, centerOf(area).y);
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
      jumpList.scrollTop = 0;
      const query = jumpQuery.value.trim();
      if (!query) return;
      // o Enter vai no que mais bate ("viridian forest" é a floresta, não a portaria dela)
      const list = items();
      let best = 0;
      let bestScore = -1;
      list.forEach((node, index) => {
        const score = searchScore(node.querySelector("span")?.textContent || "", query);
        if (score > bestScore) {
          best = index;
          bestScore = score;
        }
      });
      highlight(best);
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
    listen(document, "pointerdown", (event) => {
      if (!jumpPop.hidden && !(event.target as Element).closest("#picker")) closePicker();
    });
  }

  // arrastar, pinça e roda do mouse
  const pointers = new Map<any, any>();
  let moved = false;
  let start: any = null;
  let pinch: any = null;
  const onControls = (event) => Boolean((event.target as Element).closest(".mtools, .map-status, .trip-card, .pop, .follow"));
  let lastPointer = "mouse";
  let lastTap: { x: number; y: number; at: number } | null = null;
  let tapZoomed = false;
  viewport.addEventListener("pointerdown", (event) => {
    lastPointer = event.pointerType || "mouse";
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
      pauseFollowing();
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
      pauseFollowing();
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
      // dois toques rápidos no mesmo lugar aproximam ali (como no Google Maps)
      if (event.type === "pointerup" && event.pointerType === "touch" && !moved) {
        const near = lastTap && event.timeStamp - lastTap.at < 320 && Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) < 32;
        lastTap = near ? null : { x: event.clientX, y: event.clientY, at: event.timeStamp };
        if (near) {
          const rect = viewport.getBoundingClientRect();
          tapZoomed = true;
          setTimeout(() => (tapZoomed = false), 400);
          // o primeiro toque abriu o menu do ponto: dois toques são zoom, não escolha
          closePointMenu();
          stepZoom(1, event.clientX - rect.left, event.clientY - rect.top);
        }
      }
      start = null;
      viewport.classList.remove("dragging");
      setTimeout(() => (moved = false), 0);
    }
  };
  viewport.addEventListener("pointerup", end);
  viewport.addEventListener("pointercancel", end);
  /** O menu do ponto clicado (estilo janela do jogo): viajar até ali, ver o lugar ou fechar. Fica preso ao mapa. */
  let pointMenu: any = null;
  function closePointMenu() {
    if (pointMenu) pointMenu.remove();
    pointMenu = null;
    for (const node of stage.querySelectorAll<HTMLElement>(".ctx-pin")) node.remove();
  }
  function openPointMenu(point, area) {
    closePointMenu();
    const px = area.x + Math.floor((point.x - area.x) / 16) * 16 + 8;
    const py = area.y + Math.floor((point.y - area.y) / 16) * 16 + 8;
    stage.append(el("div", { class: "ctx-pin", style: "left:" + px + "px;top:" + py + "px" }));
    const options: any[] = [];
    const option = (label, action, primary?) => options.push(el("button", { type: "button", class: "ctx-opt" + (primary ? " primary" : ""), onclick: (event) => { event.stopPropagation(); closePointMenu(); action(); } }, label));
    let note: any = null;
    if (!travel) note = "Carregando a viagem…";
    else if (travel.pedido || waiting) note = "Esperando o bot responder o último pedido.";
    else if (travel.viagem) {
      option("Depois, ir até aqui", () => showPoint(point), true);
      option("Encerrar a viagem", () => send("cancelar"));
    }
    else if (!travel.canal) note = "Primeiro, use .jogar no Discord.";
    else if (!travel.podeViajar) note = "Daqui não dá para começar uma viagem. Saia para uma rua, rota ou caverna no jogo.";
    else option("Viajar até aqui", () => showPoint(point), true);
    if (mobile.matches || panelWrap.classList.contains("closed")) option("Ver " + area.label, () => showArea(area));
    option("Fechar", () => {});
    pointMenu = el("div", { class: "ctx", role: "menu", style: "left:" + px + "px;top:" + py + "px" }, el("p", { class: "ctx-title" }, area.label), note ? el("p", { class: "ctx-note" }, note) : null, options);
    pointMenu.addEventListener("click", (event) => event.stopPropagation());
    pointMenu.addEventListener("pointerdown", (event) => event.stopPropagation());
    stage.append(pointMenu);
    fitPointMenu(px, py);
    const first = pointMenu.querySelector(".ctx-opt");
    if (first) first.focus({ preventScroll: true });
  }
  /**
   * O menu sempre inteiro na tela e sem nada por cima: tenta os quatro lados do ponto e fica no primeiro que não passa da
   * borda nem fica embaixo do painel, dos botões, da faixa de cima ou do cartão da viagem (o que menos cobrir, se nenhum).
   */
  function fitPointMenu(px, py) {
    if (!pointMenu) return;
    const box = viewport.getBoundingClientRect();
    const limit = { left: box.left + 8, top: box.top + 8, right: box.right - 8, bottom: box.top + visibleHeight() - 8 };
    const blockers = [...document.querySelectorAll<HTMLElement>("#mapx .panel, #mapx .mtop, #mapx .mtools, #mapx .mtool:not([hidden]), #mapx .cond, .map-now, #mapx .trip-card, #mapx .map-status, #mapx .follow-slot > *")]
      .filter((node) => !node.hidden && getComputedStyle(node).opacity !== "0")
      .map((node) => node.getBoundingClientRect())
      .filter((rect) => rect.width > 0 && rect.height > 0);
    pointMenu.style.left = px + "px";
    pointMenu.style.top = py + "px";
    const base = pointMenu.getBoundingClientRect();
    const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    const cost = (dx, dy) => {
      const rect = { left: base.left + dx, top: base.top + dy, right: base.right + dx, bottom: base.bottom + dy };
      const area = (rect.right - rect.left) * (rect.bottom - rect.top);
      const inside = overlap(rect, limit);
      return area - inside + blockers.reduce((sum, other) => sum + overlap(rect, other), 0);
    };
    const sides = [
      [0, 0],
      [0, -base.height],
      [-(base.width + 24), 0],
      [-(base.width + 24), -base.height],
      // centrado em cima ou embaixo do ponto: cabe entre o cartão do canto e o painel quando os lados não cabem
      [-(base.width / 2 + 12), -(base.height + 24)],
      [-(base.width / 2 + 12), 24],
    ];
    let best = sides[0];
    let bestCost = Infinity;
    for (const side of sides) {
      const value = cost(side[0], side[1]);
      if (value < bestCost - 0.5) {
        best = side;
        bestCost = value;
      }
      if (value <= 0.5) break;
    }
    const left = px + best[0] / zoom;
    const top = py + best[1] / zoom;
    pointMenu.style.left = left + "px";
    pointMenu.style.top = top + "px";
    const rect = pointMenu.getBoundingClientRect();
    // ainda sobrando (tela pequena): encosta na borda
    if (rect.bottom > limit.bottom) pointMenu.style.top = top - (rect.bottom - limit.bottom) / zoom + "px";
    if (rect.right > limit.right) pointMenu.style.left = left - (rect.right - limit.right) / zoom + "px";
    const fixed = pointMenu.getBoundingClientRect();
    if (fixed.top < limit.top) pointMenu.style.top = parseFloat(pointMenu.style.top) + (limit.top - fixed.top) / zoom + "px";
    if (fixed.left < limit.left) pointMenu.style.left = parseFloat(pointMenu.style.left) + (limit.left - fixed.left) / zoom + "px";
  }
  /** A dica de quem abre o mapa pela primeira vez: some no primeiro clique no mapa (ou no x) e não volta. */
  const TIP_KEY = "sd-mapa-dica";
  const tip = byId("map-tip");
  function dismissTip() {
    if (tip.hidden) return;
    tip.hidden = true;
    try {
      localStorage.setItem(TIP_KEY, "1");
    } catch {}
  }
  function offerTip() {
    try {
      if (localStorage.getItem(TIP_KEY)) return;
    } catch {}
    byId("map-tip-text").textContent = pointHint() + " para viajar até lá";
    tip.hidden = false;
  }
  byId("map-tip-x").addEventListener("click", dismissTip);
  function pointHint() {
    return !touch ? "Clique em qualquer ponto do mapa" : "Toque em qualquer ponto do mapa";
  }
  /** No toque, o que estiver aberto por cima do mapa (o menu do ponto, o cartão do jogador, o Agora no mapa, a gaveta) fecha primeiro. */
  function closeDialogs(): boolean {
    let closed = false;
    if (pointMenu) {
      closePointMenu();
      closed = true;
    }
    if (playerCard) {
      closePlayerCard();
      closed = true;
    }
    if (document.querySelector(".map-now.open")) {
      window.dispatchEvent(new CustomEvent(CARD_OPENED));
      closed = true;
    }
    if (mobile.matches && sheet !== "peek") {
      setSheet("peek");
      closed = true;
    }
    return closed;
  }
  function clickMap(event, menu?) {
    if (moved || tapZoomed || (event.target as Element).closest(".mk, .ctx") || onControls(event)) return;
    // o que estiver aberto por cima do mapa fecha primeiro; no mouse, o painel do lado fica
    const touch = (event.pointerType || lastPointer) !== "mouse";
    if (menu !== "only") {
      if (touch && closeDialogs()) return;
      if (!touch && pointMenu) {
        closePointMenu();
        return;
      }
    }
    dismissTip();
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
    if (!personal() || !travel || (event.target as Element).closest(".ctx")) return;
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
  byId("zoom-in").addEventListener("click", () => stepZoom(1, visibleWidth() / 2, visibleHeight() / 2));
  byId("zoom-out").addEventListener("click", () => stepZoom(-1, visibleWidth() / 2, visibleHeight() / 2));
  listen(document, "keydown", (event) => {
    if (event.key === "Escape" && pointMenu) {
      closePointMenu();
      return;
    }
    if (event.key === "Escape" && selected) {
      const area = areaAt(selected.x + 1, selected.y + 1);
      if (area) showArea(area);
    }
  });
  for (const box of document.querySelectorAll<HTMLInputElement>("#layers input[data-kind]")) {
    box.checked = !hidden.has(box.dataset.kind);
    box.addEventListener("change", () => {
      if (box.checked) hidden.delete(box.dataset.kind);
      else hidden.add(box.dataset.kind);
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify([...hidden]));
      } catch {
        // sem armazenamento (aba anônima): vale só até sair do mapa
      }
      for (const node of stage.querySelectorAll<HTMLElement>("[data-layer]")) node.hidden = hidden.has(node.dataset.layer);
      for (const { node } of markerNodes) node.hidden = hidden.has(node.dataset.layer);
      tagZoom = 0;
      scheduleTags();
    });
  }

  /**
   * Como está a equipe (o mesmo do .estado no Discord): Repel, veneno, HP, ovos, Safari Zone e Day-Care. Fica recolhido
   * no botão do coração; aberto, continua aberto (até depois de recarregar) e se atualiza sozinho a cada passo.
   */
  const COND_KEY = "slidedex.estado";
  const condToggle = byId("cond-toggle");
  const condBox = byId("cond");
  let condition: any = null;
  const STATUS_NAMES = { sleep: ["DOR", "dormindo"], freeze: ["CON", "congelado"], paralysis: ["PAR", "paralisado"], poison: ["ENV", "envenenado"], toxic: ["ENV", "muito envenenado"], burn: ["QUE", "queimado"] };
  const EGG_TEXT = ["Vai demorar muito para chocar", "Ainda vai demorar para chocar", "Deve chocar em breve", "Já está quase chocando!"];
  function setCondition(open: boolean, remember = true) {
    condBox.hidden = !open;
    condToggle.setAttribute("aria-expanded", String(open));
    condToggle.classList.toggle("on", open);
    try {
      if (remember && open) localStorage.setItem(COND_KEY, "1");
      else if (remember) localStorage.removeItem(COND_KEY);
    } catch {}
    // no celular os efeitos abrem embaixo, no mesmo lugar do cartão do jogador: um de cada vez
    if (open && mobile.matches) closePlayerCard();
    if (open) {
      layersBox.hidden = true;
      layersToggle.setAttribute("aria-expanded", "false");
      renderCondition();
    }
  }
  function renderCondition() {
    if (condBox.hidden) return;
    const c = condition;
    const head = el("div", { class: "cond-h" }, el("b", null, "Efeitos agora"), el("button", { type: "button", class: "cond-x", "aria-label": "Fechar", onclick: () => setCondition(false) }, icon("x")));
    if (!c) {
      condBox.replaceChildren(head, el("p", { class: "cond-note" }, "Ainda sem notícia do bot: aparece no próximo passo que você der no Discord."));
      return;
    }
    const steps = (n: number) => n + (n === 1 ? " passo" : " passos");
    const rows: any[] = [];
    if (c.repel.steps > 0) rows.push(el("div", { class: "cond-row" }, el("img", { src: "/img/item/repel.png", alt: "", width: 24, height: 24 }), el("span", null, "Repel: faltam " + steps(c.repel.steps), c.repel.againLabel ? el("small", null, "Quando acabar, usa outro " + c.repel.againLabel) : null)));
    for (const mon of c.party) {
      if (mon.egg !== undefined || (mon.hp > 0 && !mon.status)) continue;
      const fainted = mon.hp <= 0;
      const status = fainted ? ["DES", "desmaiado"] : STATUS_NAMES[mon.status];
      const poisoned = !fainted && (mon.status === "poison" || mon.status === "toxic");
      rows.push(
        el(
          "div",
          { class: "cond-mon" + (fainted ? " fnt" : "") },
          mon.slug ? el("img", { class: "cond-icon", src: "/img/pokemon/" + mon.slug + "/icon.png", alt: "", width: "32", height: "32", draggable: "false" }) : null,
          el("span", { class: "cond-txt" }, el("b", null, mon.name), el("small", null, fainted ? "Desmaiado" : status[1].charAt(0).toUpperCase() + status[1].slice(1) + " · " + mon.hp + "/" + mon.maxHp + " HP"), poisoned ? el("small", { class: "cond-warn" }, "Perde 1 HP a cada 5 passos (o próximo em " + steps(c.poisonNext) + ")") : null),
          el("span", { class: "cond-st " + (fainted ? "fnt" : mon.status) }, status[0]),
        ),
      );
    }
    if (c.surf) rows.push(el("div", { class: "cond-row" }, icon("waves"), el("span", null, "Surfando com " + c.surf)));
    if (c.safari) rows.push(el("div", { class: "cond-row" }, el("img", { src: "/img/item/safari-ball.png", alt: "", width: 24, height: 24 }), el("span", null, "Safari Zone: " + c.safari.balls + " Safari Balls", el("small", null, "Faltam " + steps(c.safari.left ?? Math.max(0, 600 - c.safari.steps))))));
    for (const mon of c.party) if (mon.egg !== undefined) rows.push(el("div", { class: "cond-row" }, icon("egg"), el("span", null, "Ovo", el("small", null, EGG_TEXT[mon.egg] || ""))));
    if (c.eggWaiting) rows.push(el("div", { class: "cond-row" }, icon("egg"), el("span", null, "O velhinho da Day-Care de Four Island tem um Ovo para você")));
    condBox.replaceChildren(head, ...(rows.length ? rows : [el("p", { class: "cond-note" }, "Nada valendo agora: sem Repel e ninguém envenenado, paralisado, dormindo, queimado, congelado ou desmaiado.")]));
  }
  function updateCondition(next: any) {
    if (JSON.stringify(next ?? null) === JSON.stringify(condition)) return;
    condition = next ?? null;
    renderCondition();
  }

  /** Quem entrou e joga: o botão de ir até você (o mapa já é sempre o do seu jogo). */
  function setupMine() {
    condToggle.hidden = false;
    let open = false;
    try {
      open = localStorage.getItem(COND_KEY) === "1";
    } catch {}
    // no celular ele abre só quando a pessoa toca (aberto, cobre a gaveta)
    if (open && !mobile.matches) setCondition(true);
    findMeButton.hidden = false;
    offerTip();
    findMeButton.dataset.tip = "Ir até você (" + me.lugar + ")";
    findMeButton.onclick = () => {
      stopFollowing();
      goToMe();
    };
  }

  /** O seu jogo chegou: o mapa passa a ser o do ponto da história em que você está. */
  function takeMine(jogo: any) {
    me = jogo;
    syncMarkers();
    updateCondition(me.condicao);
    setupMine();
  }
  /** Abrindo o mapa sem um lugar nem um jogador na URL (e sem seguir ninguém), ele vai até você. */
  const opensOnMe = () => Boolean(me && me.voce && data.views[me.voce.view]) && (wantsMe || (!opened.get("local") && !opened.get("jogador") && !(following && people.has(following))));
  function openOnMe(opening = false) {
    // o "Ver todos no mapa" do início: vai até você, mas a aba que fica aberta é a lista de jogadores
    if (opened.get("aba") === "jogadores") {
      goToMe(false, opening);
      showMe(false);
      showPlayersTab();
    } else goToMe(true, opening);
  }
  // a resposta não veio a tempo de abrir o mapa: tenta outra vez, com ele já na tela
  if (!jogo)
    account().then((reply) => {
      if (!reply?.jogo) return;
      fetch("/api/eu/mapa", { credentials: "same-origin", cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((reply) => {
          if (!alive() || !reply || !reply.jogo) return;
          takeMine(reply.jogo);
          loadTravel();
          reloadImage();
          renderStage();
          if (opensOnMe()) openOnMe();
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
  // chegou outra mudança no meio (subiu a escada e já desceu outra): atualiza de novo assim que terminar
  let refreshAgain = false;
  function refresh(retry = false) {
    if (refreshing) {
      refreshAgain = true;
      return;
    }
    refreshing = true;
    // depois de um erro, pede as imagens de novo de verdade (sem o cache do navegador)
    if (retry || tileErrors) bust = Date.now() % 1e6;
    tileErrors = 0;
    hideStatus();
    const done = () => {
      refreshing = false;
      if (refreshAgain) {
        refreshAgain = false;
        refresh();
      }
    };
    loadPlayers();
    if (own()) loadTravel();
    const asked = lens;
    const mineReady = me
      ? fetch("/api/eu/mapa" + lensQuery(true), { credentials: "same-origin", cache: "no-store" })
          .then((response) => (response.ok ? response.json() : null))
          .then((reply) => {
            if (!reply || !reply.jogo || asked !== lens) return;
            me = reply.jogo;
            if (!lens) updateCondition(me.condicao);
            syncMarkers();
            if (!lens) findMeButton.dataset.tip = "Ir até você (" + me.lugar + ")";
          })
          .catch(() => {})
      : Promise.resolve();
    mineReady.then(() => {
      const keep = { tx, ty, zoom };
      // outra mudança chegou no meio desta: quem decide ir junto (ou avisar) é a próxima, já com o mapa de agora
      const going = chase && !refreshAgain;
      if (going) chase = false;
      // você mudou de mapa enquanto olhava o seu boneco: o mapa vai junto (com a Poké Ball enquanto o novo carrega)
      if (going && me && me.voce) goToMe(false);
      else {
        reloadImage(true);
        renderStage();
        ({ tx, ty, zoom } = keep);
        apply();
      }
      if (selected) selectMarker(selected);
      // o painel "Você está aqui" aberto acompanha o lugar e a história de agora
      else if (me && me.voce && !lens && panel.querySelector(".p-head .p-ic.you")) showMe(false, false);
      if (!refreshAgain) {
        if (wentTo && !going) movedNotice(wentTo);
        wentTo = "";
      }
      setTimeout(() => alive() && done(), 600);
    });
  }

  /**
   * Trocar de mapa (escada, porta, buraco, Fly, Dig, fim da viagem): se você estava olhando o seu boneco (ele estava
   * na tela) ou seguindo ele, o mapa vai junto para o mapa novo, centrado em você. Se estava olhando outro lugar de
   * propósito (arrastou para longe ou abriu outro lugar), o mapa fica onde está e um aviso leva até você.
   */
  let chase = false;
  let wentTo = "";
  function onScreen(point: { view: string; x: number; y: number }) {
    if (!view || point.view !== view.id) return false;
    const sx = (point.x + 8) * zoom + tx;
    const sy = (point.y + 8) * zoom + ty;
    return sx >= 0 && sx <= viewport.clientWidth && sy >= 0 && sy <= visibleHeight();
  }
  function watching(before: { view: string; x: number; y: number } | null) {
    const own = [...people.values()].find((person) => person.data.voce);
    return { seguir: Boolean(follow), seguindoVoce: Boolean(own && following === own.data.id), naTela: Boolean(before && onScreen(before)) };
  }
  function movedNotice(place: string) {
    clearTimeout(statusTimer);
    status.replaceChildren(el("span", {}, "Você foi para " + place + "."), el("button", { type: "button", class: "btn", onclick: () => { hideStatus(); stopFollowing(); goToMe(false); } }, icon("navigation"), el("span", {}, "Ir até você")));
    status.hidden = false;
    statusTimer = window.setTimeout(hideStatus, 12000);
  }

  // o painel: as abas Jogadores e Lugar; no computador dá para esconder, no celular é uma gaveta (puxa pela alça)
  const tabs = [...panelWrap.querySelectorAll<HTMLElement>("[data-ptab]")];
  function showTab(name: string) {
    for (const tab of tabs) tab.setAttribute("aria-selected", String(tab.dataset.ptab === name));
    playersPanel.hidden = name !== "jogadores";
    panel.hidden = name === "jogadores";
    if (!playersPanel.hidden) renderPlayersPanel();
  }
  /** O lugar da aba Lugar quando ninguém escolheu um: o do meio da tela (dentro de um prédio, o próprio prédio). */
  function areaInSight() {
    return areaAt((visibleWidth() / 2 - tx) / zoom, (visibleHeight() / 2 - ty) / zoom) ?? view.areas[0];
  }
  for (const tab of tabs)
    tab.addEventListener("click", () => {
      const name = tab.dataset.ptab ?? "jogadores";
      if (name === "voce") showMe(false);
      else if (name === "lugar") {
        const area = areaInSight();
        if (area) showArea(area);
      }
      showTab(name);
      // na gaveta baixa, tocar numa aba abre a gaveta até a metade (o conteúdo da aba aparece)
      if (mobile.matches && sheet === "peek") setSheet("half");
    });
  function showPlayersTab() {
    showTab("jogadores");
    setPanel(true);
    if (mobile.matches && sheet === "peek") setSheet("half");
  }
  function openSheet(expand = true, tab = "lugar") {
    showTab(tab);
    setPanel(true);
    if (mobile.matches && expand && sheet === "peek") setSheet("half");
  }
  const panelOpen = byId("panel-open");
  const panelHide = byId("panel-x");
  function setPanel(open: boolean, focus = false) {
    if (mobile.matches) return;
    panelWrap.classList.toggle("closed", !open);
    mapx.classList.toggle("nopanel", !open);
    panelOpen.hidden = open;
    panelHide.setAttribute("aria-expanded", String(open));
    panelOpen.setAttribute("aria-expanded", String(open));
    if (focus) (open ? panelHide : panelOpen).focus({ preventScroll: true });
  }
  panelHide.addEventListener("click", () => setPanel(false, true));
  panelOpen.addEventListener("click", () => setPanel(true, true));
  sheetHandle.addEventListener("click", () => setSheet(sheet === "peek" ? "half" : "peek"));
  // a gaveta pelo dedo: segue o dedo e, ao soltar, vai para a altura mais perto (ou a próxima, se jogou com força)
  let sheetDrag: { id: number; y: number; from: number; moved: boolean; lastY: number; lastAt: number; speed: number } | null = null;
  let sheetDragged = false;
  listen(panelWrap, "pointerdown", (event) => {
    const target = event.target as Element;
    if (!mobile.matches || !target.closest(".sheet-handle, .panel-h, .sheet-top") || target.closest("input, select, textarea, .now-list")) return;
    sheetDrag = { id: event.pointerId, y: event.clientY, from: sheetHeights()[sheet], moved: false, lastY: event.clientY, lastAt: event.timeStamp, speed: 0 };
  });
  listen(panelWrap, "pointermove", (event) => {
    const drag = sheetDrag;
    if (!drag || event.pointerId !== drag.id) return;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 8) return;
    if (!drag.moved) {
      drag.moved = true;
      panelWrap.setPointerCapture(event.pointerId);
      panelWrap.classList.add("dragging");
    }
    const dt = Math.max(1, event.timeStamp - drag.lastAt);
    drag.speed = (event.clientY - drag.lastY) / dt;
    drag.lastY = event.clientY;
    drag.lastAt = event.timeStamp;
    const heights = sheetHeights();
    placeSheet(Math.max(heights.peek, Math.min(heights.full, drag.from - dy)));
  });
  const dropSheet = (event: PointerEvent) => {
    const drag = sheetDrag;
    if (!drag || event.pointerId !== drag.id) return;
    sheetDrag = null;
    if (!drag.moved) return;
    panelWrap.classList.remove("dragging");
    sheetDragged = true;
    setTimeout(() => (sheetDragged = false), 0);
    const heights = sheetHeights();
    const shown = Math.max(heights.peek, Math.min(heights.full, drag.from - (event.clientY - drag.y)));
    const order: SheetState[] = ["peek", "half", "full"];
    let next = order.reduce((best, state) => (Math.abs(heights[state] - shown) < Math.abs(heights[best] - shown) ? state : best), sheet);
    // jogou para cima ou para baixo: vai para a próxima altura nessa direção
    if (Math.abs(drag.speed) > 0.5) {
      const up = drag.speed < 0;
      const candidates = order.filter((state) => (up ? heights[state] > shown + 1 : heights[state] < shown - 1));
      if (candidates.length) next = up ? candidates[0]! : candidates[candidates.length - 1]!;
    }
    setSheet(next);
  };
  listen(panelWrap, "pointerup", dropSheet);
  listen(panelWrap, "pointercancel", dropSheet);
  // depois de puxar, o toque não vale como clique (na aba, na alça ou no resumo)
  listen(panelWrap, "click", (event) => {
    if (!sheetDragged) return;
    event.stopPropagation();
    event.preventDefault();
  }, { capture: true });
  // a gaveta acompanha o que tem no topo dela (o cartão da viagem, o resumo do Agora no mapa) e o tamanho da tela
  if (typeof ResizeObserver !== "undefined") {
    const resized = new ResizeObserver(() => placeSheet());
    resized.observe(sheetTop);
    resized.observe(mapx);
    offs.push(() => resized.disconnect());
  }
  listen(mobile, "change", () => placeSheet());
  listen(window, NOW_OPENED, () => mobile.matches && sheet === "peek" && setSheet("half"));
  placeSheet();
  const layersToggle = byId("layers-toggle");
  const layersBox = byId("layers");
  layersToggle.addEventListener("click", (event) => {
    event.stopPropagation();
    layersBox.hidden = !layersBox.hidden;
    layersToggle.setAttribute("aria-expanded", String(!layersBox.hidden));
    if (!layersBox.hidden) setCondition(false);
  });
  condToggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setCondition(condBox.hidden !== false);
  });
  listen(document, "click", (event) => {
    if (layersBox.hidden || (event.target as Element).closest("#layers")) return;
    layersBox.hidden = true;
    layersToggle.setAttribute("aria-expanded", "false");
  });
  listen(window, "resize", () => {
    clampPan();
    apply();
  });

  loadPlayers();
  // de reserva (os eventos ao vivo caíram): os outros jogadores e, para quem entrou, o próprio progresso a cada 5 s;
  // com os eventos funcionando, só uma conferida por minuto. Com a aba escondida, para.
  let liveAt = 0;
  let liveBusy = false;
  function poll() {
    if (document.hidden || liveBusy) return;
    loadPlayers();
    if (!own()) return;
    liveBusy = true;
    fetch("/api/eu", { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply) => {
        const at = reply && reply.jogo && reply.jogo.atualizado;
        if (!at) return;
        if (!liveAt) liveAt = own().atualizado || at;
        if (at > liveAt) {
          liveAt = at;
          // o bot salvou: posição, mapa e viagem novos (sem mexer no que a pessoa está fazendo no painel)
          if (!waiting && !refreshing && !lens) refresh();
        }
      })
      .catch(() => {})
      .finally(() => (liveBusy = false));
  }
  // ao vivo: o site empurra cada mudança na hora (WebSocket): quem andou, mudou de mapa, subiu na Bicycle,
  // começou a surfar, saiu ou parou na viagem, e a resposta do bot aos pedidos feitos aqui
  let streamOpen = false;
  let lastResult: any = null;
  let backupTimer = 0;
  let tripSig;
  function backup(often) {
    clearInterval(backupTimer);
    backupTimer = setInterval(poll, often ? 5000 : 60000);
  }
  function onSelf(update) {
    if ("condicao" in update) updateCondition(update.condicao);
    if (lens) {
      // vendo pelo jogo de outro: o seu fica guardado (volta atualizado ao sair) e a sua viagem segue no painel
      liveAt = Math.max(liveAt, update.atualizado);
      if (mine) Object.assign(mine, { lugar: update.lugar, atualizado: update.atualizado, voce: update.voce, estado: update.estado, forma: update.forma, balao: update.balao, stale: true });
      if (update.viagem !== tripSig) {
        tripSig = update.viagem;
        if (!waiting) loadTravel(update.viagem ? "?leve=1" : "");
      }
      return;
    }
    if (!me) return;
    liveAt = Math.max(liveAt, update.atualizado);
    const before = me.voce;
    const change = mapChange(before, update.voce, watching(before));
    if (change === "acompanhar") chase = true;
    else if (change === "avisar") wentTo = update.lugar;
    // a história mudou (o que a imagem do mapa mostra) ou você andou na caverna escura (o que dá para ver muda): tudo de novo
    if (update.versao !== me.versao || (me.escuro && JSON.stringify(update.voce) !== JSON.stringify(before))) {
      tripSig = update.viagem;
      refresh();
      return;
    }
    const moved = JSON.stringify(update.voce) !== JSON.stringify(me.voce);
    const darkChanged = JSON.stringify(update.escuro || null) !== JSON.stringify(me.escuro || null);
    const tripChanged = (update.viagem || null) !== (me.viagem || null);
    const closedChanged = "fechados" in update && JSON.stringify(update.fechados || []) !== JSON.stringify(me.fechados || []);
    if ("fechados" in update) me.fechados = update.fechados || [];
    if (closedChanged && view) renderStage();
    Object.assign(me, { lugar: update.lugar, atualizado: update.atualizado, voce: update.voce, estado: update.estado, forma: update.forma, balao: update.balao, escuro: update.escuro || undefined, viagem: update.viagem });
    if (tripChanged) scene.loadActors(actorsVersion());
    const you = stage.querySelector<HTMLElement>(".mk.you");
    if (darkChanged && view) renderStage();
    else if (moved && you && update.voce && update.voce.view === view.id && !walker) {
      you.style.left = update.voce.x + "px";
      you.style.top = update.voce.y + "px";
      updateDark();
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
    if (meetAnswer(result)) return;
    if (travel) travel.resultado = result;
    if (waiting && waiting.id === result.id) finishWaiting();
  }
  // a rede fica no ao vivo (client/live.ts, WebSocket com reconexão); aqui o mapa só assina
  backup(true);
  {
    liveOn("status", ({ open }) => {
      if (!open && streamOpen) poll();
      streamOpen = open;
      backup(!open);
    });
    liveOn("players", ({ all, list }) => {
      if (!travel) skew = live.clock() - Date.now();
      setPlayers(list, all);
    });
    liveOn("self", onSelf);
    liveOn("result", onResult);
    if (live.isOpen()) {
      streamOpen = true;
      backup(false);
      skew = live.clock() - Date.now();
    }
    // os jogadores que a página já tem (do ao vivo ou da casca): o mapa nasce com eles no lugar
    if (live.players.size) setPlayers([...live.players.values()], true);
  }
  listen(document, "visibilitychange", () => {
    if (!document.hidden) poll();
  });
  listen(document, "visibilitychange", loadPlayers);
  fillJump();
  // tudo de volta ao começo do jogo antes (o mapa guardado pode vir de uma visita anterior a esta tela)
  syncMarkers();
  if (jogo) {
    takeMine(jogo);
    tripSig = me.viagem;
  }
  const local = new URLSearchParams(location.search).get("local");
  // vindo da página NPCs: abre o lugar com a pessoa no meio e o painel dela aberto
  const npc = new URLSearchParams(location.search).get("npc");
  const npcView = npc && local ? (data.views[local] && local !== data.region ? local : data.region) : "";
  const npcMarker = npcView ? data.views[npcView].markers.find((marker) => marker.oid === npc) : undefined;
  if (npcMarker) {
    openView(npcView, { x: npcMarker.x + 8, y: npcMarker.y + 8, flash: true, area: npcView === data.region }, "replace");
    selectMarker(npcMarker);
  } else if (tile) {
    openView(tile.view, { x: tile.x + 8, y: tile.y + 8, area: tile.view === data.region }, "replace");
    zoom = Math.max(zoom, snap(Math.min(viewport.clientWidth, viewport.clientHeight) / (16 * 13)));
    centerOn(tile.x + 8, tile.y + 8);
  } else if (opensOnMe()) openOnMe(true);
  else if (local && data.views[local] && local !== data.region) openView(local, undefined, "replace");
  else if (wantsPlayer && people.has(wantsPlayer)) openOnPlayer(wantsPlayer);
  else if (!local && following && people.has(following) && !followPaused) {
    openOnPlayer(following);
    renderFollow();
  } else {
    const area = local && data.views[data.region].areas.find((entry) => entry.map === local);
    openView(data.region, area ? { ...centerOf(area), area: true } : undefined, "replace");
  }
  showWanted();
  return () => {
    stop.abort();
    for (const off of offs) off();
    clearInterval(backupTimer);
    clearTimeout(panelTimer);
  };
}
