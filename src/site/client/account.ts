import { boot } from "./boot.js";
import { el, getJson } from "./dom.js";
import type { Me } from "./types.js";

/** Quem entrou e as imagens de cada jogador (o React e o mapa imperativo usam as mesmas). */

let mePromise: Promise<Me | null> | null = null;

/** Quem entrou (GET /api/eu, uma vez; a casca já traz quando a página é de quem entrou). */
export const account = () => (mePromise ??= Promise.resolve((boot.dados?.["/api/eu"]?.body as Me | undefined) ?? null).then((known) => known ?? getJson<Me>("/api/eu")));

const lookVersion = () => (boot.config.look ? "?v=" + boot.config.look : "");

/** O personagem de cada um: a cabeça do boneco do mapa (com o visual escolhido no site: a Leaf vestida, o Red com as cores). */
export const spriteOf = (menina: boolean, lado = "down", visual?: string, regiao?: string) => "/img/personagem/" + (regiao ? (menina ? "may" : "brendan") : menina ? (visual ? "leaf-" + visual : "green") : visual ? "red-" + visual : "red") + "-" + lado + ".png" + lookVersion();

/** A foto de frente de cada um (a do cartão de treinador): vem com o visual escolhido no site (a Leaf vestida, o Red com as cores). */
export const photoUrl = (player: { menina: boolean; foto?: string }) => (player.foto ?? "/img/foto/" + (player.menina ? "leaf" : "red") + "-frente.png") + lookVersion();

/** A cabeça do boneco num círculo (o mapa imperativo; no React é o componente Avatar). */
export function avatar(player: { menina: boolean; visual?: string; regiao?: string; online?: boolean }, size?: number, extra = ""): HTMLElement {
  const node = el("span", { class: "av" + (player.online ? " on" : "") + (extra ? " " + extra : ""), "aria-hidden": "true" });
  node.style.backgroundImage = "url(" + spriteOf(player.menina, "down", player.visual, player.regiao) + ")";
  if (size) node.style.setProperty("--s", size + "px");
  return node;
}
