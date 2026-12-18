import { el, fromHtml, icon } from "./dom.js";
import { short } from "./format.js";
import type { FeedEntry } from "./types.js";

/** Uma linha do "Acontecendo": a hora, a imagem (o Pokémon, a insígnia ou um ícone) e o texto que o servidor montou. */
export function feedItem(entry: FeedEntry, fresh = false): HTMLLIElement {
  const image = entry.imagem;
  let art: HTMLElement;
  if ("pokemon" in image) art = el("span", { class: "ic" }, el("img", { class: "px", src: "/img/pokemon/" + image.pokemon + "/icon.png", alt: "", width: 48, height: 48, loading: "lazy" }));
  else if ("insignia" in image) art = el("span", { class: "ic amber" }, badgeIcon(image.insignia, 26));
  else art = el("span", { class: "ic" + (entry.grupo === "batalha" ? " red" : entry.grupo === "insignia" ? " amber" : "") }, icon(image.icone));
  const time = el("time", { datetime: new Date(entry.at).toISOString() }, short(entry.at));
  const text = el("p");
  text.append(fromHtml(entry.texto));
  return el("li", { class: fresh ? "new" : null, "data-id": entry.id, "data-grupo": entry.grupo, "data-at": entry.at }, time, art, el("div", { class: "txt" }, text, el("small", null, el("span", { class: "tm" }, short(entry.at) + " · "), entry.detalhe)));
}

/** A insígnia de Kanto (1 a 8) do sprite do cartão de treinador. */
export function badgeIcon(index: number, size = 26, owned = true): HTMLElement {
  const node = el("span", { class: "bdg" + (owned ? "" : " no"), role: "img", "aria-label": "Insígnia " + index });
  node.style.setProperty("--n", String(index - 1));
  node.style.setProperty("--s", size + "px");
  return node;
}

/** Atualiza as horas ("5 min", "2 h") de uma lista já montada. */
export function refreshTimes(list: HTMLElement): void {
  for (const item of list.querySelectorAll<HTMLElement>("li[data-at]")) {
    const text = short(Number(item.dataset.at));
    const time = item.querySelector("time");
    if (time && time.textContent !== text) time.textContent = text;
    const tm = item.querySelector(".tm");
    if (tm) tm.textContent = text + " · ";
  }
}
