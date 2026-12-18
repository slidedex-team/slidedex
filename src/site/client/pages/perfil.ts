import { byId, el, icon, pageData } from "../dom.js";
import { badgeIcon } from "../feed.js";
import { ago, capital, dateOf, fmt } from "../format.js";
import * as live from "../live.js";
import { createMini } from "../map/mini.js";
import { photoUrl } from "../shell.js";
import type { MapMeta, Player } from "../types.js";

interface Mon {
  ovo?: boolean;
  especie?: string;
  nome: string;
  especieNome?: string;
  forma?: string;
  nivel: number;
  hp: number;
  max: number;
  shiny?: boolean;
}

interface Profile {
  nome: string;
  voce: boolean;
  menina: boolean;
  foto?: string;
  visual?: string;
  online: boolean;
  atualizado: number;
  lugar: string;
  estado?: string;
  jogador: Player | null;
  insignias: boolean[];
  treinador?: { id: string; titulo: string | null; campeao: boolean; dinheiro: number; pokedex: number; tempo: string; comecou: number };
  equipe?: Mon[];
  placar?: { passos: number; capturados: number; vitorias: number; derrotas: number; semana: number; sequencia: number; posicoes: { passos: number | null; pokedex: number | null; semana: number | null } };
  conquistas?: { id: string; nome: string; descricao: string; icone: string; tem: boolean; valor: number; meta: number; titulo: boolean }[];
}

const BADGE_NAMES = ["Boulder", "Cascade", "Thunder", "Rainbow", "Soul", "Marsh", "Volcano", "Earth"];

/** O perfil: o cartão de treinador, onde ele está agora, a equipe, o placar e as conquistas. */
export function startProfile(): void {
  const data = pageData<{ perfil?: Profile; erro?: string; mapa: MapMeta }>();
  const root = byId("perfil");
  const back = el("a", { class: "back", href: "/" }, icon("arrow-left"), el("span", null, "Início"));
  if (!data?.perfil) {
    root.replaceChildren(back, el("div", { class: "empty" }, el("b", null, "Perfil"), el("span", null, data?.erro ?? "Não deu para abrir este perfil."), el("br"), /Entre/.test(data?.erro ?? "") ? el("a", { class: "btn btn-ink", href: "/entrar" }, icon("log-in"), "Entrar") : el("a", { class: "btn btn-ghost", href: "/ranking" }, "Ver o ranking")));
    return;
  }
  const p = data.perfil;
  const trainer = p.treinador;
  const tags: HTMLElement[] = [];
  if (trainer?.titulo) tags.push(el("span", { class: "tag red" }, icon("star"), trainer.titulo));
  if (trainer?.campeao) tags.push(el("span", { class: "tag amber" }, icon("crown"), "Hall of Fame"));
  tags.push(p.online ? el("span", { class: "tag green" }, el("span", { class: "pulse" }), "Jogando agora") : el("span", { class: "tag" }, icon("clock"), "Visto " + ago(p.atualizado)));
  if (p.voce) tags.push(el("a", { class: "btn btn-xs btn-ghost", href: "/personagem" }, icon("shirt"), "Mudar visual"));
  const card = el(
    "section",
    { class: "tcard", "aria-label": "Cartão de treinador" },
    el("div", { class: "lab" }, el("span", { class: "redbar" }), el("span", null, "Cartão de treinador"), trainer ? el("span", null, "ID " + trainer.id) : null),
    el("h1", null, p.nome),
    el("div", { class: "title" }, tags),
    el("div", { class: "photo" }, el("img", { class: "px", src: photoUrl(p), alt: "", width: 160, height: 160 })),
    trainer
      ? el(
          "div",
          { class: "tstats" },
          el("div", null, el("span", null, "Dinheiro"), el("b", null, "₽" + fmt(trainer.dinheiro))),
          el("div", null, el("span", null, "Pokédex"), el("b", null, fmt(trainer.pokedex))),
          el("div", null, el("span", null, "Tempo de jogo"), el("b", null, trainer.tempo)),
          el("div", null, el("span", null, "Começou em"), el("b", null, dateOf(trainer.comecou))),
        )
      : null,
    el(
      "div",
      { class: "badges" },
      el("span", { class: "lbl2" }, "Insígnias de Kanto: " + p.insignias.filter(Boolean).length + " de 8"),
      p.insignias.map((owned, index) => el("span", { class: "badge-slot" + (owned ? "" : " no"), title: BADGE_NAMES[index] + (owned ? "" : " (ainda não)") }, badgeIcon(index + 1, 26, owned))),
    ),
  );
  const now = el(
    "section",
    { class: "now", "aria-label": "Onde está agora" },
    el("div", { class: "mini-wrap" }, el("div", { class: "mini", id: "prof-mini" })),
    el(
      "div",
      { class: "info" },
      el("div", null, el("p", null, p.lugar), el("span", null, icon(p.online ? "navigation" : "clock"), p.online ? capital(p.estado ?? "jogando agora") : "Visto " + ago(p.atualizado))),
      p.jogador ? el("a", { class: "btn btn-s btn-ghost", href: "/mapa?jogador=" + encodeURIComponent(p.jogador.id) }, "Ver no mapa") : null,
    ),
  );
  const sections: HTMLElement[] = [];
  if (p.equipe) {
    const slots = p.equipe.map((mon) => {
      const share = mon.max ? mon.hp / mon.max : 0;
      if (mon.ovo) return el("div", { class: "mon-slot egg" }, el("span", { class: "egg-ic" }, icon("egg")), el("b", null, "Ovo"), el("span", { class: "lv" }, "Ainda vai chocar"));
      return el(
        "a",
        { class: "mon-slot", href: "/pokedex/" + mon.especie },
        el("img", { class: "px", src: "/img/pokemon/" + mon.especie + "/" + (mon.shiny ? "front-shiny" : "front") + ".png" + (mon.forma ? "?forma=" + mon.forma : ""), alt: "", width: 96, height: 96, loading: "lazy" }),
        el("b", null, mon.nome),
        el("span", { class: "lv" }, "Nv. " + mon.nivel + (mon.especieNome && mon.especieNome !== mon.nome ? " · " + mon.especieNome : "")),
        el("div", { class: "hp", title: mon.hp + " de " + mon.max + " PS" }, el("i", { class: share <= 0.2 ? "low" : share <= 0.5 ? "mid" : null, style: "width:" + Math.round(share * 100) + "%" })),
      );
    });
    while (slots.length < 6) slots.push(el("div", { class: "mon-slot empty" }, "Vaga livre"));
    sections.push(el("section", { class: "prof-sec" }, el("div", { class: "sec-h" }, el("h2", null, "Equipe")), el("div", { class: "team" }, slots)));
  }
  if (p.placar) {
    const s = p.placar;
    const rank = (position: number | null) => (position ? el("small", null, icon("trophy"), position + "º no servidor") : null);
    sections.push(
      el(
        "section",
        { class: "prof-sec" },
        el("div", { class: "sec-h" }, el("h2", null, "Placar"), el("a", { class: "link", href: "/ranking" }, "Ver o ranking", icon("arrow-right"))),
        el(
          "div",
          { class: "score" },
          el("div", null, el("b", null, fmt(s.passos)), el("span", null, "passos andados"), rank(s.posicoes.passos)),
          el("div", null, el("b", null, fmt(s.capturados)), el("span", null, "Pokémon capturados"), rank(s.posicoes.pokedex)),
          el("div", null, el("b", null, fmt(s.semana)), el("span", null, "pontos no chat nesta semana"), rank(s.posicoes.semana)),
          el("div", null, el("b", null, fmt(s.sequencia)), el("span", null, s.sequencia === 1 ? "dia seguido no chat" : "dias seguidos no chat"), s.vitorias || s.derrotas ? el("small", null, icon("swords"), s.vitorias + " × " + s.derrotas + " contra jogadores") : null),
        ),
      ),
    );
  }
  if (p.conquistas) {
    const got = p.conquistas.filter((entry) => entry.tem).length;
    sections.push(
      el(
        "section",
        { class: "prof-sec" },
        el("div", { class: "sec-h" }, el("h2", null, "Conquistas"), el("span", { class: "faint" }, got + " de " + p.conquistas.length)),
        el(
          "div",
          { class: "ach" },
          p.conquistas.map((entry) =>
            el(
              "div",
              { class: "ach-row" + (entry.tem ? " got" : "") + (entry.titulo ? " title" : "") },
              el("span", { class: "ach-ic" }, icon(entry.tem ? entry.icone : "lock")),
              el("div", { class: "mid" }, el("p", null, entry.nome, entry.titulo ? el("span", { class: "tag red" }, "Título") : null), el("span", null, entry.descricao), entry.tem ? null : el("div", { class: "bar" }, el("i", { style: "width:" + Math.round((entry.valor / entry.meta) * 100) + "%" }))),
              entry.tem ? el("span", { class: "pct" }, icon("check")) : el("span", { class: "pct" }, fmt(entry.valor) + "/" + fmt(entry.meta)),
            ),
          ),
        ),
      ),
    );
  }
  root.replaceChildren(back, el("div", { class: "prof-top" }, card, now), ...sections);
  const mini = createMini(byId("prof-mini"), data.mapa, { zoom: 2 });
  if (p.jogador) {
    mini.focus(p.jogador.view, p.jogador.x + 8, p.jogador.y + 8);
    mini.follow(p.jogador.id);
  } else mini.focus(data.mapa.region, data.mapa.inicio.x, data.mapa.inicio.y);
  live.start();
}
