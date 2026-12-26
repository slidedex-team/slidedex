import { el, icon } from "../dom.js";
import type { Player, Roof } from "../types.js";
import { freeNames } from "./names.js";
import { BALLOONS, FIGHTS, floats, FORM_ICON, FORMS, nameOf, spriteUrl, type Shown, type Walk } from "./people.js";
import type { Guest } from "./scene.js";

/** O boneco de cada jogador no mapa (o grande e os pequenos do início, do perfil e da tela de entrar). */
export interface Person {
  data: Player;
  node: HTMLElement | null;
  anim: Walk | null;
  key?: string;
  /** Onde o boneco está agora (null: fora da tela ou desta vista) e o desenho dele na camada das pessoas. */
  spot?: Shown | null;
  guest?: Guest;
  /** O que já está posto no nó, para não mexer na página à toa. */
  put?: string;
  /** O tamanho do nome na tela (o mesmo em qualquer zoom) e se ele está à vista. */
  label?: { w: number; h: number };
  named?: boolean;
}

/** O boneco com o nome (pílula escura; você em vermelho) e o balão branco do que está fazendo. */
export function personNode(data: Player, options: { names?: boolean } = {}): HTMLElement {
  const name = data.voce || data.nome ? nameOf(data) : "";
  const status = data.online ? (data.estado ?? "") : "fora do jogo";
  const formIcon = FORM_ICON[data.forma ?? ""];
  const label = name && options.names !== false ? el("span", { class: "pl-name" }, formIcon ? icon(formIcon) : null, el("span", null, name)) : null;
  const balloonIcon = data.online ? BALLOONS[data.balao ?? ""] : undefined;
  const balloon = balloonIcon ? el("span", { class: "pl-balloon " + (data.balao ?? "") + (FIGHTS.has(data.balao ?? "") ? " fight" : ""), "data-tip": status || null }, icon(balloonIcon)) : null;
  const top = label || balloon ? el("span", { class: "pl-top" }, balloon, label) : null;
  const node = el(
    "div",
    { class: "pl" + (data.voce ? " me" : "") + (data.online ? "" : " off"), "data-layer": "players", "data-id": data.id, "data-tip": [name || nameOf(data), status].filter(Boolean).join(" · "), role: "img", "aria-label": [name || nameOf(data), status].filter(Boolean).join(", ") },
    top,
    el("span", { class: "pl-sprite" }),
  );
  return node;
}

/** O que o boneco mostra além do lugar (o nome, o estado, o balão, a forma e o visual): mudou, monta de novo (montar de novo à toa pisca). */
export function personLooks(player: Player): string {
  return JSON.stringify([player.nome, player.estado, player.balao, player.online, player.voce, player.forma, player.visual, player.menina, player.foto, player.cartao ? 1 : 0]);
}

/**
 * Quem passa atrás de um telhado, de uma copa ou embaixo de uma ponte fica coberto por eles, como na tela do jogo: o
 * pedaço de cima do mapa desenhado por cima do boneco, no lugar certo dele (left e top são o canto do boneco na vista).
 */
export function coverPerson(node: HTMLElement, view: string, left: number, top: number, w: number, h: number, roofs: Roof[] | undefined, raised = false): void {
  const over = raised || !roofs ? [] : roofs.filter((roof) => roof.v === view && left + w > roof.x && left < roof.x + roof.w && top + h > roof.y && top < roof.y + roof.h);
  let cover = node.querySelector<HTMLElement>(":scope > .pl-cover");
  if (!cover) {
    if (!over.length) return;
    cover = el("span", { class: "pl-cover" });
    node.append(cover);
  }
  const image = over.map((roof) => 'url("' + roof.src + '")').join(",");
  if (cover.dataset.src !== image) {
    cover.dataset.src = image;
    cover.style.backgroundImage = image || "none";
  }
  if (over.length) cover.style.backgroundPosition = over.map((roof) => (roof.x - left).toFixed(2) + "px " + (roof.y - top).toFixed(2) + "px").join(",");
}

const cycleOf = (spot: Shown) => (floats(spot.forma) ? 1600 : Math.round(Math.min(1600, Math.max(240, (spot.passo || 267) * 2))));

/** O boneco como a camada das pessoas desenha: a tira andando quando ele anda (desde since), parada quando não. */
export function guestOf(data: Player, spot: Shown, now: number, since = 0): Guest {
  const form = FORMS[spot.forma] ?? FORMS[""]!;
  const animated = spot.moving || floats(spot.forma);
  const x = spot.x + form.dx;
  const y = spot.y + form.dy;
  return {
    x,
    y,
    w: form.w,
    h: form.h,
    foot: spot.y,
    src: spriteUrl(data, spot.lado, spot.forma, spot.moving),
    still: spriteUrl(data, spot.lado, floats(spot.forma) ? "" : spot.forma, false),
    frame: animated ? Math.floor((((now - since) % cycleOf(spot)) / cycleOf(spot)) * form.n) : 0,
    off: !data.online,
    me: Boolean(data.voce),
    raised: Boolean(spot.alto),
    feet: spot.pes ?? [],
    roofs: (data.tetos ?? []).filter((roof) => roof.v === spot.v && x + form.w > roof.x && x < roof.x + roof.w && y + form.h > roof.y && y < roof.y + roof.h),
  };
}

export const guestChanged = (a: Guest | undefined, b: Guest) => !a || a.x !== b.x || a.y !== b.y || a.frame !== b.frame || a.src !== b.src || a.off !== b.off || a.raised !== b.raised || a.roofs.length !== b.roofs.length;

/** O lugar do nome e do clique de quem a camada das pessoas desenha. */
export function placeLabel(person: Person, spot: Shown): void {
  const node = person.node!;
  const put = spot.forma + "|" + spot.moving + "|" + spot.x.toFixed(2) + "|" + spot.y.toFixed(2);
  if (person.put === put) return;
  person.put = put;
  const form = FORMS[spot.forma] ?? FORMS[""]!;
  const key = "camada " + spot.forma;
  if (person.key !== key) {
    person.key = key;
    node.classList.add("drawn");
    node.classList.toggle("bike", spot.forma === "bike");
    node.classList.toggle("surf", floats(spot.forma));
    node.style.width = form.w + "px";
    node.style.height = form.h + "px";
  }
  node.classList.toggle("moving", spot.moving);
  node.style.display = "";
  node.style.transform = "translate(" + (spot.x + form.dx).toFixed(2) + "px," + (spot.y + form.dy).toFixed(2) + "px)";
}

export function hidePerson(person: Person): void {
  person.spot = null;
  if (!person.node || person.put === "") return;
  person.put = "";
  person.node.style.display = "none";
}

/** Num lugar cheio, só os nomes que cabem sem um cobrir o outro (o seu primeiro, depois o de quem você escolheu). */
export function sortNames(people: Iterable<Person>, zoom: number, chosen: (id: string) => boolean = () => false): void {
  const tops = [...people].flatMap((person) => {
    const top = person.spot && person.node?.querySelector<HTMLElement>(":scope > .pl-top");
    return top && !person.node!.hidden ? [{ person, top }] : [];
  });
  // o tamanho não muda com o zoom: mede uma vez, todos juntos
  for (const { person, top } of tops) {
    if (person.label) continue;
    const box = top.getBoundingClientRect();
    if (box.width) person.label = { w: box.width, h: box.height };
  }
  const tags = tops.flatMap(({ person, top }) => {
    if (!person.label) return [];
    const { x, y, forma } = person.spot!;
    const form = FORMS[forma] ?? FORMS[""]!;
    const lift = floats(forma) ? 18 : forma === "bike" ? 14 : 9;
    return [{ person, top, x: (x + 8) * zoom, bottom: (y + form.dy + lift) * zoom - 2, ...person.label, rank: person.data.voce ? 3 : chosen(person.data.id) ? 2 : person.named ? 1 : 0 }];
  });
  const free = freeNames(tags);
  for (const tag of tags) {
    const named = free.has(tag);
    if (tag.person.named === named) continue;
    tag.person.named = named;
    tag.person.node!.classList.toggle("quiet", !named);
  }
}

/** Põe o boneco no ponto (a tira andando quando ele anda, parada quando não), desenhado no próprio nó: a caverna escura. */
export function placePerson(person: Person, spot: Shown): void {
  const node = person.node!;
  const data = person.data;
  person.put = undefined;
  node.classList.remove("drawn");
  const form = FORMS[spot.forma] ?? FORMS[""]!;
  const sprite = node.querySelector<HTMLElement>(":scope > .pl-sprite")!;
  const key = spriteUrl(data, spot.lado, spot.forma, spot.moving);
  if (person.key !== key) {
    person.key = key;
    sprite.style.cssText = "width:" + form.w + "px;height:" + form.h + "px;--w:" + form.w + "px;--n:" + form.n + ';background-image:url("' + key + '")';
    node.style.width = form.w + "px";
    node.style.height = form.h + "px";
  }
  const animated = spot.moving || floats(spot.forma);
  node.classList.toggle("moving", animated);
  node.classList.toggle("bike", spot.forma === "bike");
  node.classList.toggle("surf", floats(spot.forma));
  if (animated) {
    const cycle = cycleOf(spot);
    if (sprite.style.animationDuration !== cycle + "ms") sprite.style.animationDuration = cycle + "ms";
  }
  node.style.display = "";
  coverPerson(node, spot.v, spot.x + form.dx, spot.y + form.dy, form.w, form.h, data.tetos, spot.alto);
  node.style.transform = "translate(" + (spot.x + form.dx).toFixed(2) + "px," + (spot.y + form.dy).toFixed(2) + "px)";
}
