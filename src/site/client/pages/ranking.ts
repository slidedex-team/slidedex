import { byId, el, getJson, icon, pageData } from "../dom.js";
import { avatar } from "../shell.js";

interface Row {
  posicao: number;
  nome: string;
  menina: boolean;
  online: boolean;
  voce: boolean;
  valor: string;
  curto: string;
  numero: number;
  detalhe: string;
  equipe?: string[];
}

interface Ranking {
  abas: { id: string; label: string }[];
  semanaFecha: number;
  aba: string | null;
  lista: Row[];
  voce: { posicao: number; valor: string } | null;
}

const SUBTITLES: Record<string, string> = {
  "chat-week": "Pontos da conversa nesta semana. Mensagem conta 1, responder ou mencionar alguém conta 2.",
  pokedex: "Quem já capturou mais espécies diferentes.",
  badges: "As insígnias dos ginásios de Kanto.",
  steps: "Passos andados no jogo, a pé, de Bicycle ou viajando pelo site.",
  "hall-of-fame": "Quem venceu a Liga Pokémon, na ordem em que entrou no Hall of Fame.",
};

/** Ranking: as abas com dado de verdade, o pódio dos três primeiros e a lista, com a sua linha destacada. */
export function startRanking(): void {
  const data = pageData<{ ranking?: Ranking; erro?: string }>();
  const tabs = byId("rank-tabs");
  const body = byId("rank-body");
  if (!data?.ranking) {
    tabs.hidden = true;
    body.replaceChildren(el("div", { class: "empty" }, el("b", null, "Ranking do servidor"), el("span", null, data?.erro ?? "Entre com o Discord para ver."), el("br"), el("a", { class: "btn btn-ink", href: "/entrar" }, icon("log-in"), "Entrar")));
    return;
  }
  let ranking = data.ranking;
  const profile = (row: Row) => () => (location.href = "/perfil/" + encodeURIComponent(row.nome));

  function podium(rows: Row[]): HTMLElement {
    const order = [rows[1], rows[0], rows[2]];
    return el(
      "div",
      { class: "podium" },
      order.map((row, index) =>
        row
          ? el(
              "div",
              { class: "pod p" + row.posicao + (row.voce ? " you" : ""), role: "link", tabindex: 0, onclick: profile(row), onkeydown: (event: KeyboardEvent) => event.key === "Enter" && profile(row)() },
              el("div", { class: "ph" }, el("img", { class: "px", src: "/img/foto/" + (row.menina ? "leaf" : "red") + "-frente.png", alt: "", width: 128, height: 128 })),
              el("div", { class: "blk" }, el("span", { class: "pos" }, String(row.posicao)), el("span", { class: "nm" }, row.voce ? row.nome + " (você)" : row.nome), el("span", { class: "val" }, row.valor)),
            )
          : el("div", { class: "pod empty-pod", "aria-hidden": "true", "data-i": index }),
      ),
    );
  }

  function list(rows: Row[], max: number): HTMLElement {
    return el(
      "ol",
      { class: "rlist" },
      rows.map((row) =>
        el(
          "li",
          { class: "rrow" + (row.voce ? " you" : ""), role: "link", tabindex: 0, onclick: profile(row), onkeydown: (event: KeyboardEvent) => event.key === "Enter" && profile(row)() },
          el("span", { class: "p" }, String(row.posicao)),
          avatar(row, 40),
          el("span", { class: "nm" }, row.voce ? row.nome + " (você)" : row.nome, row.detalhe ? el("small", null, row.detalhe) : null),
          el("span", { class: "meter", "aria-hidden": "true" }, el("i", { style: "width:" + (max ? Math.max(3, (row.numero / max) * 100) : 0).toFixed(1) + "%" })),
          el("span", { class: "v", title: row.valor }, row.curto),
        ),
      ),
    );
  }

  function hallOfFame(rows: Row[]): HTMLElement {
    return el(
      "div",
      { class: "hof" },
      rows.map((row) =>
        el(
          "div",
          { class: "hof-e" + (row.voce ? " you" : ""), role: "link", tabindex: 0, onclick: profile(row) },
          el("div", { class: "h" }, avatar(row, 44), el("div", null, el("p", null, row.nome), el("span", null, row.detalhe || row.valor)), el("span", { class: "tag" + (row.posicao === 1 ? " red" : "") }, row.posicao + "º")),
          el("div", { class: "t" }, (row.equipe ?? []).map((slug) => el("img", { class: "px", src: "/img/pokemon/" + slug + "/front.png", alt: "", width: 64, height: 64, loading: "lazy" }))),
        ),
      ),
    );
  }

  function render(): void {
    tabs.replaceChildren(...ranking.abas.map((tab) => el("button", { type: "button", role: "tab", "aria-selected": String(tab.id === ranking.aba), onclick: () => choose(tab.id) }, tab.label)));
    tabs.hidden = ranking.abas.length < 2;
    if (!ranking.aba || !ranking.lista.length) {
      byId("rank-sub").textContent = "O placar de quem está no servidor.";
      body.replaceChildren(el("div", { class: "empty" }, el("b", null, "Ainda sem placar"), el("span", null, "Quando o pessoal do servidor jogar, o ranking aparece aqui.")));
      return;
    }
    byId("rank-sub").textContent = SUBTITLES[ranking.aba] ?? "O placar de quem está no servidor.";
    const rows = ranking.lista;
    const max = Math.max(1, ...rows.map((row) => row.numero));
    const parts: HTMLElement[] = [];
    if (ranking.aba === "hall-of-fame") parts.push(hallOfFame(rows));
    else if (rows.length >= 3) parts.push(podium(rows), list(rows.slice(3), max));
    else parts.push(list(rows, max));
    const note: (Node | string)[] = [];
    if (ranking.voce) note.push("Você está em ", el("b", null, ranking.voce.posicao + "º lugar"), " (" + ranking.voce.valor + "). ");
    else note.push("Você ainda não aparece nesta lista. ");
    if (ranking.aba === "chat-week") note.push("A semana fecha " + new Date(ranking.semanaFecha - 60000).toLocaleString("pt-BR", { weekday: "long", hour: "2-digit", minute: "2-digit" }) + " e o pódio ganha prêmio no jogo.");
    parts.push(el("p", { class: "rank-note" }, icon(ranking.aba === "chat-week" ? "calendar" : "trophy"), el("span", null, ...note)));
    body.replaceChildren(...parts);
  }

  async function choose(id: string): Promise<void> {
    if (id === ranking.aba) return;
    const reply = await getJson<Ranking>("/api/ranking?aba=" + encodeURIComponent(id));
    if (!reply) return;
    ranking = reply;
    history.replaceState(null, "", "?aba=" + encodeURIComponent(id));
    render();
  }

  render();
}
