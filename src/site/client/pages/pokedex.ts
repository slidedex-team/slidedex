import { $$, byId, el, fold, getJson, icon } from "../dom.js";
import { fmt } from "../format.js";

interface Summary {
  nome: string;
  slug: string;
  numero: number;
  especie: string;
  tipos: { nome: string; cor: string }[];
  texto: string;
  atributos: { nome: string; valor: number }[];
  onde: { lugar: string; mapa: string; como: string }[];
}

/** Pokédex: a busca, os filtros (tipo, o que o servidor já tem, o que dá para pegar) e a gaveta de cada Pokémon. */
export function startPokedex(): void {
  const tiles = $$<HTMLAnchorElement>(".dex-t");
  const query = byId<HTMLInputElement>("dex-q");
  const own = byId<HTMLInputElement>("dex-own");
  const game = byId<HTMLInputElement>("dex-game");
  const chips = $$<HTMLButtonElement>(".type-chips .chip");
  let type = "";
  let owners: Record<number, number> = {};

  function apply(): void {
    const needle = fold(query.value).replace(/^#0*/, "");
    let shown = 0;
    for (const tile of tiles) {
      const ok =
        (!needle || fold(tile.dataset.q ?? "").includes(needle)) &&
        (!type || (tile.dataset.tipo ?? "").split(" ").includes(type)) &&
        (!own.checked || Boolean(owners[Number(tile.dataset.n)])) &&
        (!game.checked || tile.dataset.jogo === "1");
      tile.hidden = !ok;
      if (ok) shown++;
    }
    byId("dex-count").textContent = shown === 1 ? "1 Pokémon" : fmt(shown) + " Pokémon";
    byId("dex-empty").hidden = shown > 0;
  }
  query.addEventListener("input", apply);
  own.addEventListener("change", apply);
  game.addEventListener("change", apply);
  for (const chip of chips) {
    chip.addEventListener("click", () => {
      type = type === chip.dataset.type ? "" : (chip.dataset.type ?? "");
      for (const other of chips) other.setAttribute("aria-pressed", String(other.dataset.type === type));
      apply();
    });
  }
  byId("dex-clear").addEventListener("click", () => {
    query.value = "";
    own.checked = false;
    game.checked = false;
    type = "";
    for (const chip of chips) chip.setAttribute("aria-pressed", "false");
    apply();
  });

  // quantos do servidor já pegaram cada um (só o número)
  getJson<{ porEspecie: Record<number, number>; total: number }>("/api/pokedex").then((reply) => {
    if (!reply) return;
    owners = reply.porEspecie;
    own.disabled = reply.total === 0;
    for (const tile of tiles) {
      const count = owners[Number(tile.dataset.n)];
      if (count) tile.append(el("span", { class: "own", title: count === 1 ? "1 treinador do servidor tem" : count + " treinadores do servidor têm" }, el("i"), String(count)));
    }
    if (reply.total) byId("dex-sub").textContent = tiles.length + " Pokémon da Gen 3. O servidor já capturou " + reply.total + ".";
  });

  // a gaveta: abre sem sair da lista, com as setas para o vizinho (entre os que estão aparecendo) e Esc para fechar
  let open: string | null = null;
  let scrim: HTMLElement | null = null;
  let drawer: HTMLElement | null = null;
  let last: HTMLElement | null = null;
  const visible = () => tiles.filter((tile) => !tile.hidden);
  const neighbor = (step: number) => {
    const list = visible();
    const index = list.findIndex((tile) => tile.dataset.dex === open);
    return index < 0 ? undefined : list[index + step];
  };

  function close(): void {
    scrim?.remove();
    drawer?.remove();
    scrim = drawer = null;
    open = null;
    document.body.style.overflow = "";
    history.replaceState(null, "", location.pathname);
    last?.focus({ preventScroll: true });
  }

  async function show(slug: string): Promise<void> {
    const summary = await getJson<Summary>("/api/pokedex/" + encodeURIComponent(slug));
    if (!summary) {
      location.href = "/pokedex/" + slug;
      return;
    }
    open = slug;
    history.replaceState(null, "", "?ver=" + encodeURIComponent(slug));
    if (!scrim) {
      scrim = el("div", { class: "scrim", onclick: close });
      document.body.append(scrim);
      document.body.style.overflow = "hidden";
    }
    const count = owners[summary.numero] ?? 0;
    const prev = neighbor(-1);
    const next = neighbor(1);
    const max = Math.max(...summary.atributos.map((stat) => stat.valor));
    const body = el(
      "div",
      { class: "drawer-b" },
      el(
        "div",
        { class: "dd-art" },
        el("img", { class: "px", src: "/img/pokemon/" + summary.slug + "/animated.png", alt: summary.nome, width: 192, height: 192 }),
        el(
          "div",
          { class: "nav2" },
          el("button", { type: "button", "aria-label": "Anterior", disabled: !prev, onclick: () => prev && show(prev.dataset.dex ?? "") }, icon("chevron-left")),
          el("button", { type: "button", "aria-label": "Próximo", disabled: !next, onclick: () => next && show(next.dataset.dex ?? "") }, icon("chevron-right")),
        ),
      ),
      el(
        "div",
        { class: "dd-h" },
        el("p", { class: "no" }, "#" + String(summary.numero).padStart(3, "0")),
        el("h2", { id: "dd-title" }, summary.nome),
        el("p", { class: "genus" }, summary.especie),
        el("div", { class: "types" }, summary.tipos.map((tipo) => el("span", { class: "type", style: "--c:" + tipo.cor }, tipo.nome))),
      ),
      summary.texto ? el("p", { class: "dd-text" }, summary.texto) : null,
      count ? el("p", { class: "owners dd-sec" }, icon("users"), el("span", null, count === 1 ? "1 treinador do servidor já pegou." : count + " treinadores do servidor já pegaram.")) : null,
      el(
        "section",
        { class: "dd-sec" },
        el("h3", null, "Atributos base"),
        el("div", { class: "stats" }, summary.atributos.map((stat) => [el("span", null, stat.nome), el("b", null, String(stat.valor)), el("div", { class: "sb" }, el("i", { class: stat.valor === max ? "hi" : null, style: "width:" + Math.min(100, (stat.valor / 180) * 100).toFixed(1) + "%" }))])),
      ),
      el(
        "section",
        { class: "dd-sec" },
        el("h3", null, "Onde encontrar"),
        summary.onde.length
          ? el("ul", { class: "srcs" }, summary.onde.map((place) => el("li", null, el("span", { class: "pin" }, icon("map-pin")), el("div", { class: "mid" }, el("p", null, place.lugar), el("span", null, place.como)), el("a", { class: "link", href: "/mapa?local=" + encodeURIComponent(place.mapa) }, "Ver no mapa"))))
          : el("p", { class: "muted" }, "Não aparece em nenhum lugar do mapa do jogo."),
      ),
      el("p", { class: "dd-sec" }, el("a", { class: "btn btn-ghost", href: "/pokedex/" + summary.slug }, "Ver a página completa", icon("arrow-right"))),
    );
    const fresh = el("aside", { class: "drawer", role: "dialog", "aria-modal": "true", "aria-labelledby": "dd-title" }, el("button", { type: "button", class: "icon-btn x", "aria-label": "Fechar", onclick: close }, icon("x")), body);
    if (drawer) {
      fresh.style.animation = "none";
      drawer.replaceWith(fresh);
    } else document.body.append(fresh);
    drawer = fresh;
    (drawer.querySelector(".x") as HTMLElement).focus({ preventScroll: true });
  }

  for (const tile of tiles) {
    tile.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      last = tile;
      show(tile.dataset.dex ?? "");
    });
  }
  document.addEventListener("keydown", (event) => {
    if (!open) return;
    if (event.key === "Escape") close();
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      const target = neighbor(event.key === "ArrowLeft" ? -1 : 1);
      if (target) show(target.dataset.dex ?? "");
    }
  });
  apply();
  const wanted = new URLSearchParams(location.search).get("ver");
  if (wanted) show(wanted);
}
