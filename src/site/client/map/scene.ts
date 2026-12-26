import { animPositions, CUT_BLINK, CUT_FRAME, CUT_FRAMES, CUT_TOTAL, isCut, newState, pose, tick, variantFrame, type Actor, type ActorState, type AnimMeta } from "./actors.js";
import { screenBox } from "./cull.js";
import type { Roof } from "../types.js";
import { EMOTE_COLORS, EMOTE_FRAMES, EMOTE_POP, emoteAt, emoteTop } from "./emote.js";

/** A câmera como o mapa desenha (tx e ty já arredondados para o pixel da tela). */
export interface SceneCam {
  tx: number;
  ty: number;
  zoom: number;
  vw: number;
  vh: number;
}

interface ActorsReply {
  vista: string;
  versao: string;
  /** A versão das imagens do mapa nesse momento da história. */
  chao?: string;
  atores: Actor[];
  mapas: Record<string, { x: number; y: number; acima: string }>;
}

/** Um jogador na camada das pessoas: o canto do desenho na vista, a tira (com o quadro parado para enquanto ela não chega) e o que cobre ele. */
export interface Guest {
  x: number;
  y: number;
  w: number;
  h: number;
  /** O bloco em que ele pisa: quem está mais embaixo no mapa fica na frente. */
  foot: number;
  src: string;
  still: string;
  frame: number;
  off: boolean;
  me: boolean;
  /** No alto (uma ponte, o platô da Safari Zone): o pedaço de cima do mapa não cobre. */
  raised: boolean;
  /** O que cobre os pés em cada bloco em que ele pisa (o mato): o canto do bloco e a imagem (/img/mapa/pes/<m>.png). */
  feet: { x: number; y: number; m: string }[];
  roofs: Roof[];
}

const FADE_MS = 450;
const CHUNK = 256;
/** Até onde (pixels do mapa) fora da tela o desenho das pessoas e o pedaço de cima dos mapas já vêm. */
const NEAR = 320;
/** Quem muda de lugar sem andar some e aparece neste tempo (cada metade). */
const JUMP_MS = 220;

/** Os quadros do balão "!!" em canvas (16x16 cada, lado a lado). */
let emote: HTMLCanvasElement | null = null;
function rematchEmote(): HTMLCanvasElement {
  if (emote) return emote;
  emote = document.createElement("canvas");
  emote.width = 16 * EMOTE_FRAMES.length;
  emote.height = 16;
  const c = emote.getContext("2d")!;
  EMOTE_FRAMES.forEach((rows, n) =>
    rows.forEach((row, y) =>
      [...row].forEach((cell, x) => {
        const color = EMOTE_COLORS[cell];
        if (!color) return;
        c.fillStyle = color;
        c.fillRect(n * 16 + x, y, 1, 1);
      }),
    ),
  );
  return emote;
}

/**
 * O que se mexe no mapa, em duas camadas (canvas): no chão, os blocos animados do jogo (água, flores, areia na beira,
 * fontes); por cima do caminho da viagem, as pessoas (paradas, olhando em volta, andando na área delas) e os jogadores,
 * na ordem do jogo (quem está mais embaixo fica na frente), com o pedaço de cima do mapa (telhados, copas) por cima
 * delas. Desenha só o que aparece na tela e só quando algo muda.
 */
export function createScene(getCam: () => SceneCam, meta: AnimMeta | null | undefined, serverClock: () => number = Date.now) {
  const layer = (className: string) => {
    const canvas = document.createElement("canvas");
    canvas.className = className;
    canvas.setAttribute("aria-hidden", "true");
    return { canvas, ctx: canvas.getContext("2d") };
  };
  const ground = layer("map-scene");
  const front = layer("map-scene people");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let dirty = true;
  const atlas = meta ? new Image() : null;
  if (atlas && meta) {
    atlas.onload = () => (dirty = true);
    atlas.src = meta.atlas;
  }
  let viewId = "";
  let cells: Int32Array | null = null;
  let buckets = new Map<number, number[]>();
  const actors = new Map<string, ActorState>();
  const sheets = new Map<string, HTMLImageElement>();
  let guests: Guest[] = [];
  let guestsMoved = false;
  const pictures = new Map<string, HTMLImageElement>();
  const faded = new Map<string, HTMLCanvasElement>();
  const aboves = new Map<string, { x: number; y: number; src: string; img: HTMLImageElement | null }>();
  /** O pedaço de cima dos mapas com blocos trocados no jogo de quem vê (as portas do Silph Co), pelo endereço sem a versão. */
  const swapped = new Map<string, string>();
  const pathOf = (src: string) => src.slice(0, src.indexOf("?"));
  const grounds: ((ground: string) => void)[] = [];
  /** quando o balão "!!" de cada um apareceu (performance.now); -Infinity: já estava lá quando o mapa abriu */
  const pops = new Map<string, number>();
  let actorsKey = "";
  let actorsAsked = "";
  /** de quem é o jogo (o id público de outro jogador, vendo pelo jogo dele); vazio: o seu */
  let subject = "";
  /** a última cena já mostrada (as de antes de abrir o mapa não andam de novo); -1: ainda nenhuma resposta */
  let scenesSeen = -1;
  let lastCam = "";
  let lastAnim = "";
  /** Há blocos animados por cima das pessoas na tela: a camada delas acompanha a animação. */
  let topsShown = false;
  let stopped = false;
  let raf = 0;
  const listeners: ((now: number) => void)[] = [];

  const image = (src: string) => {
    const img = new Image();
    img.onload = () => (dirty = true);
    img.src = src;
    return img;
  };
  /** Quantos pixels de cada boneco passam do bloco em que ele pisa (adulto, criança, Snorlax…): o alfinete fica em cima da cabeça. */
  const heads = new Map<string, number>();
  function headOf(id: string): number {
    const actor = actors.get(id)?.a;
    if (!actor) return 0;
    const known = heads.get(actor.g);
    if (known !== undefined) return known;
    const sheet = sheetOf(actor.g);
    if (!sheet.complete || !sheet.naturalWidth) return 0;
    const probe = document.createElement("canvas");
    probe.width = actor.w;
    probe.height = actor.h;
    const c = probe.getContext("2d", { willReadFrequently: true })!;
    c.drawImage(sheet, 0, 0, actor.w, actor.h, 0, 0, actor.w, actor.h);
    const pixels = c.getImageData(0, 0, actor.w, actor.h).data;
    let first = 3;
    while (first < pixels.length && !pixels[first]) first += 4;
    const head = Math.max(0, actor.h - 16 - Math.floor((first - 3) / 4 / actor.w));
    heads.set(actor.g, head);
    return head;
  }
  const sheetOf = (g: string) => {
    let img = sheets.get(g);
    if (!img) sheets.set(g, (img = image("/img/folha/" + g + ".png")));
    return img;
  };

  /** Troca de vista: os blocos animados dela (anim.bin) e ninguém até chegarem as pessoas. */
  function setView(id: string, animCount: number, version: string) {
    if (id === viewId) return;
    viewId = id;
    cells = null;
    buckets = new Map();
    actors.clear();
    aboves.clear();
    pops.clear();
    actorsKey = "";
    actorsAsked = "";
    scenesSeen = -1;
    dirty = true;
    if (!meta || !animCount) return;
    fetch("/img/mapa/" + id + "/anim.bin?v=" + meta.versao + "-" + version, { credentials: "same-origin" })
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .then((body) => {
        if (!body || viewId !== id) return;
        cells = new Int32Array(body);
        const next = new Map<number, number[]>();
        for (let i = 0; i < cells.length; i += 3) {
          const key = Math.floor(cells[i + 1]! / CHUNK) * 4096 + Math.floor(cells[i]! / CHUNK);
          let list = next.get(key);
          if (!list) next.set(key, (list = []));
          list.push(i);
        }
        buckets = next;
        dirty = true;
      })
      .catch(() => {});
  }

  /**
   * As pessoas da vista no jogo de quem vê (version: a versão do jogo). Quando o jogo muda com o mapa aberto, quem
   * mudou de lugar anda até o lugar novo, quem sumiu some devagar e quem apareceu aparece devagar.
   */
  function loadActors(version: string) {
    const id = viewId;
    const who = subject;
    const key = id + "/" + version + "/" + who;
    if (!id || key === actorsAsked) return;
    actorsAsked = key;
    fetch("/api/eu/atores?vista=" + encodeURIComponent(id) + (who ? "&de=" + encodeURIComponent(who) : ""), { credentials: "same-origin", cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((reply: ActorsReply | null) => {
        if (!reply || reply.vista !== viewId || stopped || who !== subject) return;
        setActors(reply, actorsKey !== "");
        actorsKey = key;
      })
      .catch(() => {
        if (actorsAsked === key) actorsAsked = "";
      });
  }

  function setActors(reply: ActorsReply, animate: boolean) {
    const now = performance.now();
    const seen = new Set<string>();
    const newest = reply.atores.reduce((top, actor) => Math.max(top, actor.cena?.n ?? 0), 0);
    if (!animate || scenesSeen < 0) scenesSeen = Math.max(scenesSeen, newest);
    for (const actor of reply.atores) {
      const scene = animate && actor.cena && actor.cena.n > scenesSeen ? actor.cena.p.map(([x, y]) => ({ x, y })) : null;
      // quem sumiu no fim de uma cena já mostrada não volta
      if (actor.sai && !scene) continue;
      seen.add(actor.id);
      const known = actors.get(actor.id);
      if (scene?.length) {
        // a cena: aparece (se não estava) no começo do caminho, anda por ele e, se sumiu no fim, some
        const state = known ?? newState(actor, now, 0);
        const [start] = scene;
        if (!known || Math.abs(state.x - start!.x) + Math.abs(state.y - start!.y) > 0) Object.assign(state, { x: start!.x, y: start!.y, step: null });
        if (!known || known.leaving) state.fade = { from: state.alpha, to: 1, start: now, dur: FADE_MS };
        Object.assign(state, { a: actor, path: scene.slice(1), ox: actor.x, oy: actor.y, seq: 0, leaving: false, exit: Boolean(actor.sai) });
        actors.set(actor.id, state);
        continue;
      }
      if (!known) {
        const state = newState(actor, now, animate ? 0 : 1);
        if (animate) state.fade = { from: 0, to: 1, start: now, dur: FADE_MS };
        actors.set(actor.id, state);
        continue;
      }
      const moved = known.a.x !== actor.x || known.a.y !== actor.y;
      if (known.leaving) {
        known.leaving = false;
        known.fade = { from: known.alpha, to: 1, start: now, dur: FADE_MS };
      }
      // mudou de lugar fora de uma cena (setobjectxy, a história): no jogo ela não anda até lá, aparece no lugar novo;
      // aqui some devagar e aparece lá (andar em linha reta atravessaria paredes)
      if (moved && animate) {
        known.jump = { x: actor.x, y: actor.y };
        known.fade = { from: known.alpha, to: 0, start: now, dur: JUMP_MS };
        known.path = [];
      } else if (moved) Object.assign(known, { x: actor.x, y: actor.y, step: null, path: [] });
      if (moved || known.a.l !== actor.l || known.a.m !== actor.m) Object.assign(known, { ox: actor.x, oy: actor.y, seq: 0 });
      // o lado novo do jogo (virou para alguém, o treinador que fica te encarando) vale na hora, se não está andando
      if (!known.path.length && !known.step && (moved || known.a.l !== actor.l || known.a.m !== actor.m)) known.facing = actor.l;
      known.a = actor;
    }
    for (const [id, state] of actors) {
      if (seen.has(id)) continue;
      if (!animate) {
        actors.delete(id);
        continue;
      }
      if (!state.leaving) {
        state.leaving = true;
        state.fade = { from: state.alpha, to: 0, start: now, dur: FADE_MS };
      }
    }
    scenesSeen = Math.max(scenesSeen, newest);
    // o VS Seeker achou revanche com o mapa aberto: o balão abre e pula como no jogo
    for (const actor of reply.atores)
      if (!actor.revanche) pops.delete(actor.id);
      else if (!pops.has(actor.id)) pops.set(actor.id, animate && !reduce.matches ? now : -Infinity);
    for (const id of pops.keys()) if (!seen.has(id)) pops.delete(id);
    swapped.clear();
    for (const [mapId, place] of Object.entries(reply.mapas)) {
      if (place.acima.includes("&jogo=1")) {
        if (subject) place.acima += "&de=" + encodeURIComponent(subject);
        swapped.set(pathOf(place.acima), place.acima);
      }
      const known = aboves.get(mapId);
      if (known?.src !== place.acima) aboves.set(mapId, { x: place.x, y: place.y, src: place.acima, img: null });
    }
    if (reply.chao) for (const listener of grounds) listener(reply.chao);
    dirty = true;
  }

  /** Onde a pessoa do marcador (o "MAPA:objeto") aparece agora (andando na área dela, indo para outro lugar). */
  function spotOf(id: string, now = performance.now()): { x: number; y: number } | null {
    const state = actors.get(id);
    return state && !state.leaving ? pose(state, now) : null;
  }

  /** A pessoa (ou árvore) do marcador sumiu agora: cortada pela viagem ou saindo no fim da cena. */
  function gone(id: string): boolean {
    const state = actors.get(id);
    return Boolean(state && (state.leaving || (state.cutAt !== undefined && state.alpha < 0.5)));
  }

  const aboveOf = (id: string) => {
    const place = aboves.get(id.slice(0, id.indexOf(":")));
    if (place && !place.img) place.img = image(place.src);
    return place;
  };
  /** Baixa só o desenho de quem está perto da tela (Kanto tem mais de 100 desenhos; a tela mostra uns poucos). */
  function preload(area: ReturnType<typeof screenBox>) {
    for (const [id, state] of actors) {
      if (state.x < area.x0 - NEAR || state.x > area.x1 + NEAR || state.y < area.y0 - NEAR || state.y > area.y1 + NEAR) continue;
      sheetOf(state.a.g);
      aboveOf(id);
    }
  }

  function busyFor(self: ActorState) {
    return (x: number, y: number) => {
      for (const other of actors.values()) if (other !== self && !other.leaving && other.x === x && other.y === y) return true;
      return false;
    };
  }

  function frame() {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || !ground.ctx || !front.ctx) return;
    const now = performance.now();
    const cam = getCam();
    const dpr = window.devicePixelRatio || 1;
    const area = screenBox(cam, 64);
    const still = reduce.matches;
    // só quem está perto da tela se mexe (no jogo, quem sai da tela nem existe)
    let active = false;
    const serverNow = serverClock();
    for (const [id, state] of actors) {
      const near = state.x > area.x0 - 64 && state.x < area.x1 + 64 && state.y > area.y0 - 64 && state.y < area.y1 + 64;
      if (near || state.path.length || state.step) tick(state, now, busyFor(state), Math.random, !still && near);
      if (state.exit && !state.path.length && !state.step && !state.leaving) {
        state.leaving = true;
        state.fade = { from: state.alpha, to: 0, start: now, dur: FADE_MS };
      }
      if (state.a.corte) {
        const cut = isCut(state.a.corte, serverNow);
        if (cut && state.cutAt === undefined) {
          // o boneco da viagem chegou nela agora: a árvore parte (ou a pedra quebra) e some; se já tinha passado, ela já não está lá
          const late = serverNow - (state.a.corte[0] - CUT_TOTAL) > 1500 || still;
          state.cutAt = late ? -1 : now;
          state.fade = late ? null : { from: 1, to: 0, start: now + CUT_FRAME * CUT_FRAMES, dur: CUT_BLINK };
          if (late) state.alpha = 0;
        } else if (!cut && state.cutAt !== undefined) {
          // saiu do mapa: no jogo ela volta (FLAG_TEMP)
          state.cutAt = undefined;
          state.fade = { from: state.alpha, to: 1, start: now, dur: FADE_MS };
        }
        if (state.cutAt !== undefined && state.cutAt >= 0 && now < state.cutAt + CUT_FRAME * CUT_FRAMES + CUT_BLINK) active = true;
      }
      if (state.fade) {
        const k = Math.max(0, Math.min(1, (now - state.fade.start) / state.fade.dur));
        state.alpha = state.fade.from + (state.fade.to - state.fade.from) * k;
        if (k >= 1) {
          state.fade = null;
          if (state.leaving) actors.delete(id);
          else if (state.jump) {
            Object.assign(state, { x: state.jump.x, y: state.jump.y, ox: state.jump.x, oy: state.jump.y, step: null, path: [], jump: undefined, facing: state.a.l });
            state.fade = { from: 0, to: 1, start: now, dur: JUMP_MS };
          }
        }
        active = true;
      }
      if (state.step || state.path.length) active = true;
    }
    for (const start of pops.values()) if (now - start < EMOTE_POP) active = true;
    const camKey = cam.tx + "," + cam.ty + "," + cam.zoom + "," + cam.vw + "," + cam.vh + "," + dpr;
    const showAnim = Boolean(meta && cells && atlas?.complete && atlas.naturalWidth && !still && cam.zoom * dpr * 16 >= 4);
    const animKey = showAnim ? animPositions(meta!.anims, Date.now()).join(",") : "";
    for (const listener of listeners) listener(now);
    if (dirty || camKey !== lastCam) preload(area);
    const all = dirty || camKey !== lastCam;
    const tiles = all || animKey !== lastAnim;
    const people = all || active || guestsMoved || (tiles && topsShown);
    dirty = guestsMoved = false;
    lastCam = camKey;
    lastAnim = animKey;
    if (tiles) drawGround(cam, dpr, area, showAnim);
    if (people) drawPeople(cam, dpr, area, now, showAnim, still);
  }

  /** Limpa a camada e a põe em cima da tela; devolve quem desenha nela em pixels do mapa. */
  function prepare({ canvas, ctx }: typeof ground, cam: SceneCam, dpr: number) {
    const w = Math.max(1, Math.round(cam.vw * dpr));
    const h = Math.max(1, Math.round(cam.vh * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    // mover com transform não refaz o layout da página (só o tamanho muda com o zoom)
    const width = cam.vw / cam.zoom + "px";
    const height = cam.vh / cam.zoom + "px";
    if (canvas.style.width !== width) canvas.style.width = width;
    if (canvas.style.height !== height) canvas.style.height = height;
    canvas.style.transform = "translate(" + -cam.tx / cam.zoom + "px," + -cam.ty / cam.zoom + "px)";
    const c = ctx!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.imageSmoothingEnabled = cam.zoom * dpr < 1;
    // cada pixel do mapa cai num pixel inteiro da tela, igual aos blocos (sem emenda entre um bloco e outro)
    const px = (x: number) => Math.round((x * cam.zoom + cam.tx) * dpr);
    const py = (y: number) => Math.round((y * cam.zoom + cam.ty) * dpr);
    const blit = (img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, x: number, y: number) => {
      const x0 = px(x);
      const y0 = py(y);
      const x1 = px(x + sw);
      const y1 = py(y + sh);
      if (x1 > x0 && y1 > y0) c.drawImage(img, sx, sy, sw, sh, x0, y0, x1 - x0, y1 - y0);
    };
    return { c, px, py, blit };
  }

  /** Os blocos animados que aparecem: os do chão ou os de cima das pessoas. */
  function animated(area: ReturnType<typeof screenBox>, top: boolean, blit: ReturnType<typeof prepare>["blit"]) {
    let count = 0;
    if (cells) {
      const positions = animPositions(meta!.anims, Date.now());
      const columns = meta!.columns;
      for (let cy = Math.floor(area.y0 / CHUNK); cy <= Math.floor(area.y1 / CHUNK); cy++) {
        for (let cx = Math.floor(area.x0 / CHUNK); cx <= Math.floor(area.x1 / CHUNK); cx++) {
          for (const i of buckets.get(cy * 4096 + cx) ?? []) {
            const x = cells[i]!;
            const y = cells[i + 1]!;
            if (x + 16 < area.x0 || x > area.x1 || y + 16 < area.y0 || y > area.y1) continue;
            const packed = cells[i + 2]!;
            if (Boolean(packed & 1) !== top) continue;
            count++;
            const index = variantFrame(meta!.variants[packed >> 1]!, meta!.anims, positions);
            blit(atlas!, (index % columns) * 16, Math.floor(index / columns) * 16, 16, 16, x, y);
          }
        }
      }
    }
    return count;
  }

  function drawGround(cam: SceneCam, dpr: number, area: ReturnType<typeof screenBox>, showAnim: boolean) {
    const { blit } = prepare(ground, cam, dpr);
    if (showAnim) animated(area, false, blit);
  }

  const picture = (src: string) => {
    let img = pictures.get(src);
    if (!img) pictures.set(src, (img = image(src)));
    return img;
  };
  /** Quem está fora do jogo aparece quase sem cor (o mesmo desenho, acinzentado uma vez só). */
  function fade(src: string, img: HTMLImageElement): HTMLCanvasElement {
    let copy = faded.get(src);
    if (copy) return copy;
    copy = document.createElement("canvas");
    copy.width = img.naturalWidth;
    copy.height = img.naturalHeight;
    const c = copy.getContext("2d", { willReadFrequently: true })!;
    c.drawImage(img, 0, 0);
    const pixels = c.getImageData(0, 0, copy.width, copy.height);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const gray = 0.2126 * pixels.data[i]! + 0.7152 * pixels.data[i + 1]! + 0.0722 * pixels.data[i + 2]!;
      for (let k = 0; k < 3; k++) pixels.data[i + k] = pixels.data[i + k]! * 0.4 + gray * 0.6;
    }
    c.putImageData(pixels, 0, 0);
    faded.set(src, copy);
    return copy;
  }

  function drawPeople(cam: SceneCam, dpr: number, area: ReturnType<typeof screenBox>, now: number, showAnim: boolean, still: boolean) {
    const { c, px, py, blit } = prepare(front, cam, dpr);
    const shown: { state: ActorState; spot: ReturnType<typeof pose> }[] = [];
    for (const state of actors.values()) {
      const spot = pose(state, now);
      const a = state.a;
      if (spot.x + a.w < area.x0 || spot.x - a.w > area.x1 || spot.y + 16 < area.y0 || spot.y - a.h > area.y1) continue;
      shown.push({ state, spot });
    }
    const drawGuest = (guest: Guest) => {
      const strip = picture(guest.src);
      const ready = strip.complete && strip.naturalWidth > 0;
      const img = ready ? strip : picture(guest.still);
      if (!img.complete || !img.naturalWidth) return;
      const last = Math.round(img.naturalWidth / guest.w) - 1;
      const frame = !ready ? 0 : still ? Math.min(1, last) : Math.min(guest.frame, last);
      c.globalAlpha = guest.off && !guest.me ? 0.55 : 1;
      blit(guest.off && !guest.me ? fade(ready ? guest.src : guest.still, img) : img, frame * guest.w, 0, guest.w, guest.h, guest.x, guest.y);
      c.globalAlpha = 1;
      for (const { x, y, m } of guest.feet) drawFeet(x, y, m);
    };
    const drawFeet = (x: number, y: number, m: string) => {
      const img = picture("/img/mapa/pes/" + m + ".png");
      if (img.complete && img.naturalWidth) blit(img, 0, 0, 16, 16, x, y);
    };
    const drawActor = ({ state, spot }: (typeof shown)[number]) => {
      const a = state.a;
      const sheet = sheetOf(a.g);
      if (!sheet.complete || !sheet.naturalWidth || state.alpha <= 0) return;
      const x = spot.x + 8 - a.w / 2;
      const y = spot.y + 16 - a.h;
      c.globalAlpha = state.alpha;
      if (spot.flip) {
        const x0 = px(x);
        const x1 = px(x + a.w);
        const y0 = py(y);
        const y1 = py(y + a.h);
        c.save();
        c.translate(x1, 0);
        c.scale(-1, 1);
        c.drawImage(sheet, spot.frame * a.w, 0, a.w, a.h, 0, y0, x1 - x0, y1 - y0);
        c.restore();
      } else blit(sheet, spot.frame * a.w, 0, a.w, a.h, x, y);
      if (a.mato && Math.abs(spot.x - a.x) < 16 && Math.abs(spot.y - a.y) < 16) drawFeet(a.x, a.y, a.mato);
      c.globalAlpha = 1;
    };
    const order = [
      ...shown.map((actor) => ({ y: actor.spot.y, x: actor.spot.x, rank: 0, raised: Boolean(actor.state.a.alto), draw: () => drawActor(actor) })),
      ...guests.map((guest) => ({ y: guest.foot, x: guest.x, rank: guest.me ? 2 : 1, raised: guest.raised, draw: () => drawGuest(guest) })),
    ].sort((p, q) => p.y - q.y || p.rank - q.rank || p.x - q.x);
    for (const person of order) if (!person.raised) person.draw();
    // o pedaço de cima do mapa (telhado, copa, ponte) por cima de quem passa embaixo
    for (const { state, spot } of shown) {
      const a = state.a;
      if (a.alto) continue;
      const place = aboveOf(a.id);
      if (!place?.img?.complete || !place.img.naturalWidth) continue;
      const left = Math.max(Math.floor(spot.x + 8 - a.w / 2), place.x);
      const top = Math.max(Math.floor(spot.y + 16 - a.h), place.y);
      const right = Math.min(Math.ceil(spot.x + 8 + a.w / 2), place.x + place.img.naturalWidth);
      const bottom = Math.min(Math.ceil(spot.y + 16), place.y + place.img.naturalHeight);
      if (right > left && bottom > top) blit(place.img, left - place.x, top - place.y, right - left, bottom - top, left, top);
    }
    for (const guest of guests) {
      if (guest.raised) continue;
      for (const roof of guest.roofs) {
        const img = picture(swapped.get(pathOf(roof.src)) ?? roof.src);
        if (!img.complete || !img.naturalWidth) continue;
        const left = Math.max(Math.floor(guest.x), roof.x);
        const top = Math.max(Math.floor(guest.y), roof.y);
        const right = Math.min(Math.ceil(guest.x + guest.w), roof.x + roof.w);
        const bottom = Math.min(Math.ceil(guest.y + guest.h), roof.y + roof.h);
        if (right > left && bottom > top) blit(img, left - roof.x, top - roof.y, right - left, bottom - top, left, top);
      }
    }
    topsShown = showAnim && animated(area, true, blit) > 0;
    for (const person of order) if (person.raised) person.draw();
    // o balão "!!" de quem quer revanche (VS Seeker): no OAM com prioridade 1, por cima até do pedaço de cima do mapa
    for (const { state, spot } of shown) {
      const a = state.a;
      if (!a.revanche || state.alpha <= 0) continue;
      const { frame, lift } = emoteAt(now - (pops.get(a.id) ?? -Infinity));
      c.globalAlpha = state.alpha;
      blit(rematchEmote(), frame * 16, 0, 16, 16, spot.x, emoteTop(spot.y, a.h) + lift);
      c.globalAlpha = 1;
    }
  }

  raf = requestAnimationFrame(frame);
  return {
    layers: [ground.canvas, front.canvas],
    /** Os jogadores que aparecem na tela agora; moved: alguém mudou de lugar, de lado ou de quadro. */
    setGuests(list: Guest[], moved: boolean) {
      if (moved || list.length !== guests.length) guestsMoved = true;
      guests = list;
    },
    setView,
    loadActors,
    /** Ver pelo jogo de outro jogador (o id público dele) ou voltar para o seu (vazio): as pessoas vêm de novo. */
    setSubject(id: string) {
      if (id === subject) return;
      subject = id;
      actors.clear();
      pops.clear();
      actorsKey = "";
      actorsAsked = "";
      scenesSeen = -1;
      dirty = true;
    },
    spotOf,
    headOf,
    gone,
    /** O VS Seeker achou revanche com ele: o balão "!!" está em cima da cabeça. */
    rematch: (id: string) => Boolean(actors.get(id)?.a.revanche),
    /** Algo fora da câmera mudou (a camada voltou para a página): desenha de novo. */
    invalidate: () => (dirty = true),
    invalidatePeople: () => (guestsMoved = true),
    /** Chamado a cada quadro (o mapa move os marcadores de quem anda). */
    onFrame: (listener: (now: number) => void) => listeners.push(listener),
    /** As pessoas chegaram com a versão das imagens do mapa daquele momento (o mapa pequeno troca as imagens se mudou). */
    onGround: (listener: (ground: string) => void) => grounds.push(listener),
    has: (id: string) => actors.has(id),
    destroy() {
      stopped = true;
      cancelAnimationFrame(raf);
      ground.canvas.remove();
      front.canvas.remove();
    },
  };
}

export type Scene = ReturnType<typeof createScene>;
