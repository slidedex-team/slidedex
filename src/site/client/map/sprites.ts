import { el, icon } from "../dom.js";
import type { Player } from "../types.js";
import { BALLOONS, FIGHTS, FORM_ICON, FORMS, nameOf, spriteUrl, type Shown, type Walk } from "./people.js";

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

/** Põe o boneco no ponto (a tira andando quando ele anda, parada quando não). */
export function placePerson(person: Person, spot: Shown): void {
  const node = person.node!;
  const data = person.data;
  const form = FORMS[spot.forma] ?? FORMS[""]!;
  const sprite = node.lastElementChild as HTMLElement;
  const key = spriteUrl(data, spot.lado, spot.forma, spot.moving);
  if (person.key !== key) {
    person.key = key;
    sprite.style.cssText = "width:" + form.w + "px;height:" + form.h + "px;--w:" + form.w + "px;--n:" + form.n + ';background-image:url("' + key + '")';
    node.style.width = form.w + "px";
    node.style.height = form.h + "px";
  }
  const animated = spot.moving || spot.forma === "surf";
  node.classList.toggle("moving", animated);
  node.classList.toggle("bike", spot.forma === "bike");
  node.classList.toggle("surf", spot.forma === "surf");
  if (animated) {
    const cycle = spot.forma === "surf" ? 1600 : Math.round(Math.min(1600, Math.max(240, (spot.passo || 267) * 2)));
    if (sprite.style.animationDuration !== cycle + "ms") sprite.style.animationDuration = cycle + "ms";
  }
  node.style.display = "";
  node.style.transform = "translate(" + (spot.x + form.dx).toFixed(2) + "px," + (spot.y + form.dy).toFixed(2) + "px)";
}
