import { el, icon } from "../dom.js";
import type { Player, Roof } from "../types.js";
import { BALLOONS, FIGHTS, floats, FORM_ICON, FORMS, nameOf, spriteUrl, type Shown, type Walk } from "./people.js";

/** O boneco de cada jogador no mapa (o grande e os pequenos do início, do perfil e da tela de entrar). */
export interface Person {
  data: Player;
  node: HTMLElement | null;
  anim: Walk | null;
  key?: string;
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

/** Põe o boneco no ponto (a tira andando quando ele anda, parada quando não). */
export function placePerson(person: Person, spot: Shown): void {
  const node = person.node!;
  const data = person.data;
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
    const cycle = floats(spot.forma) ? 1600 : Math.round(Math.min(1600, Math.max(240, (spot.passo || 267) * 2)));
    if (sprite.style.animationDuration !== cycle + "ms") sprite.style.animationDuration = cycle + "ms";
  }
  node.style.display = "";
  coverPerson(node, spot.v, spot.x + form.dx, spot.y + form.dy, form.w, form.h, data.tetos, spot.alto);
  node.style.transform = "translate(" + (spot.x + form.dx).toFixed(2) + "px," + (spot.y + form.dy).toFixed(2) + "px)";
}
