import { byId, el, getJson, icon, pageData } from "../dom.js";
import { feedItem, refreshTimes } from "../feed.js";
import { capital } from "../format.js";
import * as live from "../live.js";
import { createMini } from "../map/mini.js";
import { nameOf, statusIcon, statusLine } from "../map/people.js";
import { account, avatar, onlineCount, photoUrl } from "../shell.js";
import type { FeedEntry, MapMeta, Me, Player } from "../types.js";

/** Início: a saudação, o mapa ao vivo com o seu jogo do lado, o "Acontecendo" e quem está online. */
export function startHome(): void {
  const data = pageData<{ mapa: MapMeta }>();
  if (!data) return;
  const mini = createMini(byId("hero-mini"), data.mapa, { zoom: 2 });
  mini.focus(data.mapa.region, data.mapa.inicio.x, data.mapa.inicio.y);
  let me: Me | null = null;
  let shown: string | null = null;

  /** O mapa do topo acompanha você (se está jogando) ou quem jogou por último. */
  function pickHero(): void {
    const list = [...live.players.values()];
    const mine = list.find((player) => player.voce);
    const target = mine ?? list.filter((player) => player.online).sort((a, b) => b.atualizado - a.atualizado)[0];
    if (!target) return;
    if (shown !== target.id) {
      shown = target.id;
      mini.focus(target.view, target.x + 8, target.y + 8);
      mini.follow(target.id);
    }
    byId("hero-where").textContent = (target.voce ? "Você · " : "Ao vivo · ") + target.lugar;
  }

  function greet(): void {
    const name = me?.logado ? (me.perfil ?? me.nome) : null;
    byId("hi").textContent = name ? "Olá, " + name + "." : "Olá.";
    const count = onlineCount();
    const mine = [...live.players.values()].find((player) => player.voce);
    byId("hi-sub").replaceChildren(el("b", null, count === 1 ? "1 pessoa jogando agora" : count + " pessoas jogando agora"), mine ? ". Você está em " + mine.lugar + "." : ".");
  }

  function onlineList(): void {
    const list = [...live.players.values()].filter((player) => player.online).sort((a, b) => Number(Boolean(b.voce)) - Number(Boolean(a.voce)) || b.atualizado - a.atualizado);
    byId("online-count").textContent = list.length ? String(list.length) : "";
    const box = byId("online-list");
    if (!list.length) {
      box.replaceChildren(el("li", { class: "none" }, el("span", { class: "muted" }, "Ninguém jogando agora.")));
      return;
    }
    box.replaceChildren(
      ...list.slice(0, 7).map((player: Player) =>
        el(
          "li",
          { onclick: () => (location.href = "/mapa?jogador=" + encodeURIComponent(player.id)) },
          avatar(player, 40),
          el("div", { class: "mid" }, el("div", { class: "nm" }, nameOf(player)), el("div", { class: "st" }, icon(statusIcon(player)), el("span", null, statusLine(player)))),
        ),
      ),
    );
  }

  const photo = (player: { menina: boolean; foto?: string }) => el("span", { class: "art" }, el("img", { class: "px", src: photoUrl(player), alt: "", width: 96, height: 96 }));

  /** Do lado do mapa: o seu jogo (entrou e joga), o convite para começar, ou o convite para entrar. */
  async function heroPanel(): Promise<void> {
    const box = byId("hero-ev");
    const kicker = (text: string) => el("p", { class: "ev-kicker" }, el("span", { class: "dotr" }), text);
    if (me?.logado && me.perfil) {
      const profile = await getJson<any>("/api/perfil/" + encodeURIComponent(me.perfil));
      const trainer = profile?.treinador;
      const badges = (profile?.insignias ?? []).filter(Boolean).length;
      const doing = profile?.online && profile?.estado ? capital(profile.estado) : profile?.online ? "Em " + profile.lugar : "Fora do jogo";
      box.replaceChildren(
        kicker("Seu jogo agora"),
        el("div", { class: "ev-mon" }, photo({ menina: Boolean(profile?.menina), foto: profile?.foto }), el("div", null, el("h2", null, me.perfil), el("p", null, doing + (profile?.estado || !profile?.online ? " · " + (profile?.lugar ?? "") : "")))),
        el(
          "div",
          { class: "ev-meta" },
          el("div", null, el("b", null, badges + "/8"), el("span", null, "Insígnias")),
          el("div", null, el("b", null, String(trainer?.pokedex ?? 0)), el("span", null, "Pokédex")),
          el("div", null, el("b", null, trainer?.tempo ?? "0h"), el("span", null, "Jogado")),
        ),
        el("div", { class: "ev-go" }, el("a", { class: "btn btn-red", href: "/mapa?eu=1" }, icon("locate-fixed"), "Ver no mapa"), el("a", { class: "btn btn-ghost", href: "/perfil/" + encodeURIComponent(me.perfil) }, "Meu perfil")),
        el("p", { class: "ev-hint" }, "No mapa dá para viajar a pé até qualquer lugar já aberto no seu jogo."),
      );
      return;
    }
    if (me?.logado) {
      box.replaceChildren(
        kicker("Ao vivo"),
        el("div", { class: "ev-mon" }, photo({ menina: false }), el("div", null, el("h2", null, "Comece o seu jogo"), el("p", null, "Mande .cadastro num canal com o SlideDex e escolha o seu personagem."))),
        el("div", { class: "ev-go" }, el("a", { class: "btn btn-red", href: "/comandos" }, "Como jogar"), el("a", { class: "btn btn-ghost", href: "/mapa" }, "Ver o mapa")),
      );
      return;
    }
    box.replaceChildren(
      kicker("Ao vivo"),
      el("div", { class: "ev-mon" }, photo({ menina: false }), el("div", null, el("h2", null, "Kanto está rolando"), el("p", null, "Entre com o Discord para ver quem é quem, o seu jogo e o ranking do servidor."))),
      el("div", { class: "ev-go" }, me?.configurado === false ? null : el("a", { class: "btn btn-ink", href: "/entrar" }, icon("log-in"), "Entrar"), el("a", { class: "btn btn-ghost", href: "/pokedex" }, "Ver a Pokédex")),
    );
  }

  // o "Acontecendo": os últimos 40 e, ao vivo, o que for chegando (com o filtro escolhido)
  const feed = byId("feed");
  let filter = "tudo";
  const applyFilter = () => {
    let count = 0;
    for (const item of feed.querySelectorAll<HTMLElement>("li[data-grupo]")) {
      item.hidden = filter !== "tudo" && item.dataset.grupo !== filter;
      if (!item.hidden) count++;
    }
    const empty = feed.querySelector<HTMLElement>(".feed-empty");
    if (empty) empty.hidden = count > 0;
  };
  const emptyRow = () => el("li", { class: "feed-empty", hidden: true }, el("p", { class: "muted" }, "Nada por aqui ainda. Capturas, insígnias e batalhas do servidor aparecem nesta lista na hora."));
  for (const chip of document.querySelectorAll<HTMLElement>("[data-feed]")) {
    chip.addEventListener("click", () => {
      filter = chip.dataset.feed ?? "tudo";
      for (const other of document.querySelectorAll<HTMLElement>("[data-feed]")) other.setAttribute("aria-pressed", String(other === chip));
      applyFilter();
    });
  }
  getJson<{ eventos: FeedEntry[] }>("/api/acontecendo").then((reply) => {
    feed.replaceChildren(...(reply?.eventos ?? []).map((entry) => feedItem(entry)), emptyRow());
    applyFilter();
  });
  live.on("feed", (entry) => {
    if (feed.querySelector('[data-id="' + CSS.escape(entry.id) + '"]')) return;
    feed.prepend(feedItem(entry, true));
    const items = feed.querySelectorAll("li[data-grupo]");
    if (items.length > 40) items[items.length - 1]!.remove();
    applyFilter();
  });
  window.setInterval(() => refreshTimes(feed), 30000);

  const weekmon = document.querySelector<HTMLElement>(".weekmon");
  weekmon?.addEventListener("click", () => (location.href = "/pokedex?ver=" + encodeURIComponent(weekmon.dataset.dex ?? "")));

  const update = () => {
    pickHero();
    greet();
    onlineList();
  };
  live.on("players", update);
  update();
  account().then((reply) => {
    me = reply;
    greet();
    heroPanel();
  });
}
