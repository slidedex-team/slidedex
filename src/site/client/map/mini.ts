import { el } from "../dom.js";
import * as live from "../live.js";
import type { MapMeta, Player } from "../types.js";
import { carryLag, currentSpot, walkAhead, walkPath } from "./people.js";
import { guestChanged, guestOf, hidePerson, personLooks, personNode, placeLabel, placePerson, sortNames, type Person } from "./sprites.js";
import { updateTiles, type TileView } from "./tiles.js";
import { createScene, type Guest } from "./scene.js";
import { inBox, screenBox } from "./cull.js";

export interface MiniMap {
  /** Centraliza num ponto de uma vista (a região ou um prédio). */
  focus(view: string, x: number, y: number): void;
  /** Acompanha um jogador (o mapa anda junto com ele). */
  follow(id: string | null): void;
  readonly view: string;
  /** Para tudo (o React desmontou o mapa). */
  destroy(): void;
}

/**
 * O mapa pequeno (início, perfil e tela de entrar): os mesmos blocos e bonecos do mapa grande, sem arrastar nem zoom.
 * Quem está jogando aparece e anda ao vivo; quem viaja anda pelo caminho no relógio do servidor.
 */
export function createMini(root: HTMLElement, meta: MapMeta, options: { zoom?: number; names?: boolean; version?: string; story?: string } = {}): MiniMap {
  // o mapa é sempre o do jogo de quem está vendo (a versão dele no endereço; sem jogo, o começo do jogo). A versão
  // acompanha o jogo ao vivo: a história andou, as pessoas vêm de novo; as imagens, só se o desenho mudou (ground)
  let version = live.selfNow()?.versao || options.story || "";
  let ground = options.version || meta.versao || "";
  let trip: string = live.selfNow()?.viagem || "";
  const dpr = window.devicePixelRatio || 1;
  const zoom = Math.max(1, Math.round((options.zoom ?? 2) * dpr)) / dpr;
  const tiles = el("div", { class: "map-tiles" });
  const room = el("img", { class: "room", alt: "", draggable: "false", hidden: true });
  const stage = el("div", { class: "stage" }, tiles, room);
  stage.style.setProperty("--inv", String(1 / zoom));
  root.replaceChildren(stage);
  root.classList.add("mini-map");
  // os blocos animados e as pessoas do jogo, como no mapa grande
  const scene = createScene(() => {
    const { tx, ty } = camera();
    return { tx: Math.round(tx * dpr) / dpr, ty: Math.round(ty * dpr) / dpr, zoom, vw, vh };
  }, meta.animacao, () => live.clock());
  stage.append(...scene.layers);
  const nodes = new Map<string, HTMLImageElement>();
  const people = new Map<string, Person>();
  let view: TileView | null = null;
  let center = { x: 0, y: 0 };
  let followId: string | null = null;
  // começou a seguir (ou a pessoa foi para longe, como no Fly): vai direto até ela; só a caminhada desliza
  let arrived = false;
  let vw = root.clientWidth;
  let vh = root.clientHeight;
  let stopped = false;

  const viewOf = (id: string): TileView | null => {
    const entry = meta.views[id];
    return entry ? { id, width: entry.w, height: entry.h, v: entry.v, ...(entry.tiles ? { tiles: entry.tiles } : {}) } : null;
  };

  function camera() {
    if (!view) return { tx: 0, ty: 0 };
    const w = view.width * zoom;
    const h = view.height * zoom;
    const tx = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, vw / 2 - center.x * zoom));
    const ty = h <= vh ? (vh - h) / 2 : Math.min(0, Math.max(vh - h, vh / 2 - center.y * zoom));
    return { tx, ty };
  }

  function paint(): void {
    if (!view) return;
    const { tx, ty } = camera();
    stage.style.transform = "translate(" + Math.round(tx * dpr) / dpr + "px," + Math.round(ty * dpr) / dpr + "px) scale(" + zoom + ")";
    const current = view;
    updateTiles(tiles, nodes, current, { tx, ty, zoom, vw, vh }, (level, x, y) => "/img/mapa/" + current.id + "/t/" + level + "/" + x + "_" + y + ".png?v=" + ground + "-" + (current.v ?? ""));
  }

  function setView(id: string): void {
    if (view?.id === id) return;
    const next = viewOf(id);
    if (!next) return;
    view = next;
    stage.style.width = next.width + "px";
    stage.style.height = next.height + "px";
    tiles.replaceChildren();
    nodes.clear();
    room.hidden = Boolean(next.tiles);
    // dentro de um prédio, em volta do cômodo é preto, como no jogo
    root.style.background = next.tiles ? "" : "#000";
    if (!next.tiles) room.src = "/img/mapa/" + id + ".png?v=" + ground + "-" + (next.v ?? "");
    for (const person of people.values()) person.node?.remove(), (person.node = null);
    placeLights();
    scene.setView(id, meta.views[id]?.anim ?? 0, next.v ?? "");
    scene.loadActors(version + "/" + trip);
  }

  /**
   * Caverna escura (vem preta do servidor): cada jogador lá dentro aparece só com o círculo aceso em volta dele. Se
   * você está nela sem Flash, como no jogo, só o seu círculo, e os outros só quando estão dentro dele.
   */
  const lights: HTMLImageElement[] = [];
  const ownDark = () => {
    const self = [...people.values()].find((person) => person.data.voce)?.data;
    return view && meta.views[view.id]?.escura && self?.luz && self.view === view.id ? self : undefined;
  };
  const seenByMe = (player: Player) => {
    const self = ownDark();
    if (!self || player.voce) return true;
    return Math.hypot(player.x - self.x, player.y - self.y) <= self.luz!.raio;
  };
  function placeLights(): void {
    for (const node of lights.splice(0)) node.remove();
    if (!view || !meta.views[view.id]?.escura) return;
    const self = ownDark();
    for (const person of people.values()) {
      const luz = person.data.luz;
      if (!luz || person.data.view !== view.id || (self && person.data !== self)) continue;
      const node = el("img", { class: "luz", src: luz.src, alt: "", draggable: "false", style: "left:" + luz.x + "px;top:" + luz.y + "px;width:" + (2 * luz.raio + 1) + "px;height:" + (2 * luz.raio + 1) + "px" });
      stage.append(node);
      lights.push(node);
    }
  }

  function setPlayers(list: Player[], all: boolean): void {
    const now = performance.now();
    if (all) for (const [id, person] of people) if (!list.some((entry) => entry.id === id)) person.node?.remove(), people.delete(id);
    for (const entry of list) {
      const known = people.get(entry.id);
      if (!known) {
        people.set(entry.id, { data: entry, node: null, anim: null });
        continue;
      }
      // como no mapa grande: a caminhada que ainda vai até lá emenda no caminho novo, e o boneco só é montado de novo quando muda
      const ahead = known.data.view === entry.view ? walkAhead(known.anim, now) : [];
      const shown = currentSpot(known, now, live.clock());
      const sameSpot = known.anim && known.data.view === entry.view && known.data.x === entry.x && known.data.y === entry.y && !entry.viagem;
      if (!sameSpot) known.anim = !entry.viagem && shown.v === entry.view ? walkPath(shown, entry, now, ahead) : null;
      if (entry.viagem) carryLag(known.data.viagem, entry.viagem, live.clock());
      const before = personLooks(known.data);
      known.data = entry;
      if (before !== personLooks(entry)) {
        known.node?.remove();
        known.node = null;
        known.label = undefined;
      }
    }
    placeLights();
  }

  let namedAt = 0;
  function frame(time: number): void {
    if (stopped || !view || !root.isConnected) return;
    const serverNow = live.clock();
    const guests: Guest[] = [];
    let changed = false;
    for (const person of people.values()) {
      const since = person.anim?.start;
      const spot = currentSpot(person, time, serverNow);
      if (person.data.id === followId) {
        if (spot.v !== view.id && meta.views[spot.v]) setView(spot.v);
        const target = { x: spot.x + 8, y: spot.y + 8 };
        const far = Math.hypot(target.x - center.x, target.y - center.y);
        if (far > 1) {
          center = !arrived || far > 240 ? target : { x: center.x + (target.x - center.x) * 0.08, y: center.y + (target.y - center.y) * 0.08 };
          paint();
        }
        arrived = true;
      }
      if (spot.v !== view.id || !seenByMe(person.data) || !inBox({ x: spot.x - 8, y: spot.y - 24, w: 32, h: 40 }, screenBox({ ...camera(), zoom, vw, vh }, 96))) {
        if (person.spot) changed = true;
        hidePerson(person);
        continue;
      }
      if (!person.spot) changed = true;
      person.spot = spot;
      if (!person.node?.isConnected) {
        person.node = personNode(person.data, { names: options.names ?? true });
        person.key = "";
        person.put = undefined;
        person.named = undefined;
        stage.append(person.node);
        namedAt = 0;
      }
      // na caverna escura cada um fica no próprio nó, em cima do círculo aceso dele
      if (meta.views[view.id]?.escura) {
        placePerson(person, spot);
        continue;
      }
      placeLabel(person, spot);
      const guest = guestOf(person.data, spot, time, since);
      if (guestChanged(person.guest, guest)) changed = true;
      person.guest = guest;
      guests.push(guest);
    }
    scene.setGuests(guests, changed);
    if (time - namedAt > 250) {
      namedAt = time;
      sortNames(people.values(), zoom, (id) => id === followId);
    }
  }

  const resize = new ResizeObserver(() => {
    vw = root.clientWidth;
    vh = root.clientHeight;
    paint();
  });
  resize.observe(root);
  const off = live.on("players", ({ list, all }) => setPlayers(list, all));
  const offSelf = live.on("self", (eu) => {
    if (eu.versao === version && (eu.viagem || "") !== trip) {
      trip = eu.viagem || "";
      scene.loadActors(version + "/" + trip);
    }
    if (!eu.versao || eu.versao === version) return;
    version = eu.versao;
    trip = eu.viagem || "";
    scene.loadActors(version + "/" + trip);
  });
  scene.onGround((next) => {
    if (next === ground) return;
    ground = next;
    if (view && !view.tiles) room.src = "/img/mapa/" + view.id + ".png?v=" + ground + "-" + (view.v ?? "");
    paint();
  });
  setPlayers([...live.players.values()], true);
  scene.onFrame(frame);

  return {
    focus(id, x, y) {
      setView(id);
      center = { x, y };
      paint();
    },
    follow(id) {
      if (id !== followId) arrived = false;
      followId = id;
    },
    get view() {
      return view?.id ?? "";
    },
    destroy() {
      stopped = true;
      scene.destroy();
      off();
      offSelf();
      resize.disconnect();
      root.replaceChildren();
    },
  };
}
