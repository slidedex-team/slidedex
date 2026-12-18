import { $$, byId, el, esc, getJson, icon, iconHtml, store } from "./dom.js";
import * as live from "./live.js";
import type { Me, Player } from "./types.js";

/** O cabeçalho, o tema, quem está online, o menu da conta e os avisos (toasts): o que toda página tem. */

let mePromise: Promise<Me | null> | null = null;
/** Quem entrou (GET /api/eu, uma vez por página). */
export const account = () => (mePromise ??= getJson<Me>("/api/eu"));

/** O personagem de cada um: a cabeça do boneco do mapa (o da Leaf com o visual escolhido no site). */
export const spriteOf = (menina: boolean, lado = "down", visual?: string) => "/img/personagem/" + (menina ? (visual ? "leaf-" + visual : "green") : "red") + "-" + lado + ".png" + (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");

/** A foto de frente de cada um (a do cartão de treinador): a da Leaf vem com o visual escolhido no site. */
export const photoUrl = (player: { menina: boolean; foto?: string }) => (player.foto ?? "/img/foto/" + (player.menina ? "leaf" : "red") + "-frente.png") + (document.body.dataset.look ? "?v=" + document.body.dataset.look : "");

export function avatarHtml(player: { menina: boolean; visual?: string; online?: boolean }, size?: number, extra = ""): string {
  return '<span class="av' + (player.online ? " on" : "") + (extra ? " " + extra : "") + '" style="background-image:url(' + spriteOf(player.menina, "down", player.visual) + ")" + (size ? ";--s:" + size + "px" : "") + '" aria-hidden="true"></span>';
}

export function avatar(player: { menina: boolean; visual?: string; online?: boolean }, size?: number, extra = ""): HTMLElement {
  const node = el("span", { class: "av" + (player.online ? " on" : "") + (extra ? " " + extra : ""), "aria-hidden": "true" });
  node.style.backgroundImage = "url(" + spriteOf(player.menina, "down", player.visual) + ")";
  if (size) node.style.setProperty("--s", size + "px");
  return node;
}

/** Um aviso rápido embaixo da tela. */
export function toast(text: string, options: { icon?: string; img?: string; ms?: number } = {}): void {
  const box = document.getElementById("toasts");
  if (!box) return;
  const node = el("div", { class: "toast" });
  node.innerHTML = (options.img ? '<img class="px" src="' + esc(options.img) + '" alt="">' : options.icon ? '<span class="ti">' + iconHtml(options.icon) + "</span>" : "") + "<span>" + esc(text) + "</span>";
  box.append(node);
  while (box.children.length > 3) box.firstElementChild?.remove();
  window.setTimeout(() => {
    node.classList.add("out");
    window.setTimeout(() => node.remove(), 320);
  }, options.ms ?? 3400);
}

function theme(): void {
  const button = document.getElementById("theme");
  const root = document.documentElement;
  const set = (value: string) => {
    root.dataset.theme = value;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", value === "dark" ? "#0e0e0f" : "#ffffff");
  };
  set(root.dataset.theme === "dark" ? "dark" : "light");
  button?.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    set(next);
    store.set("tema", next);
    button.setAttribute("aria-pressed", String(next === "dark"));
  });
  // sem escolha guardada, segue o sistema
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (event) => {
    if (!store.get("tema")) set(event.matches ? "dark" : "light");
  });
}

function scrolled(): void {
  const top = document.getElementById("top");
  if (!top) return;
  const update = () => top.classList.toggle("scrolled", window.scrollY > 4);
  update();
  window.addEventListener("scroll", update, { passive: true });
}

/** Quantos estão jogando agora (no cabeçalho e em cada [data-online] da página). */
export const onlineCount = () => [...live.players.values()].filter((player) => player.online).length;

function online(): void {
  const update = () => {
    const count = onlineCount();
    const chip = document.getElementById("online");
    if (chip) {
      chip.hidden = !live.isOpen() && !count;
      byId("online-n").textContent = String(count);
      chip.title = count === 1 ? "1 pessoa jogando agora" : count + " pessoas jogando agora";
    }
    for (const node of $$("[data-online]")) node.textContent = String(count);
  };
  live.on("players", update);
  live.on("status", update);
}

function menu(me: Me): void {
  const slot = document.getElementById("me");
  if (!slot || !me.logado) return;
  const face = me.avatar ? el("img", { class: "av-img", src: me.avatar, alt: "", width: 32, height: 32 }) : el("span", { class: "av" });
  const button = el("button", { type: "button", class: "me-btn", "aria-haspopup": "menu", "aria-expanded": "false" }, face, el("span", { class: "nm" }, me.nome ?? "Você"), icon("chevron-down", "chev"));
  const items: HTMLElement[] = [];
  if (me.perfil) items.push(el("a", { href: "/perfil/" + encodeURIComponent(me.perfil), role: "menuitem" }, icon("user-round"), "Meu perfil"));
  if (me.jogo) items.push(el("a", { href: "/mapa?eu=1", role: "menuitem" }, icon("locate-fixed"), el("span", null, "Ir até mim", el("small", null, me.jogo.lugar))));
  if (me.jogo) items.push(el("a", { href: "/personagem", role: "menuitem" }, icon("shirt"), el("span", null, "Personagem", el("small", null, me.jogo.menina ? "Mudar o visual da Leaf" : "O do Red chega depois"))));
  else items.push(el("a", { href: "/comandos", role: "menuitem" }, icon("sparkles"), el("span", null, "Começar a jogar", el("small", null, "Mande .cadastro no Discord"))));
  items.push(el("a", { href: "/sair", role: "menuitem" }, icon("log-out"), "Sair"));
  const pop = el("div", { class: "me-pop", role: "menu", hidden: true }, el("p", { class: "me-h" }, el("b", null, me.nome ?? ""), el("span", null, "Entrou com o Discord")), items);
  const close = () => {
    pop.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    pop.hidden = !pop.hidden;
    button.setAttribute("aria-expanded", String(!pop.hidden));
  });
  document.addEventListener("click", (event) => {
    if (!pop.hidden && !(event.target as Element).closest("#me")) close();
  });
  document.addEventListener("keydown", (event) => event.key === "Escape" && close());
  slot.replaceChildren(button, pop);
}

/** O cabeçalho e o ao vivo de toda página. */
export function startShell(): void {
  theme();
  scrolled();
  online();
  if (!document.body.classList.contains("is-bare")) account().then((me) => me && menu(me));
  live.start();
}

export type { Player };
