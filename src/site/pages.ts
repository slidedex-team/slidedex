import { createHash } from "node:crypto";
import type { EvolutionData, ItemData, MoveData, SpeciesData } from "../domain/gamedata.js";
import { STAT_KEYS } from "../domain/stats.js";
import { POKEMON_TYPES, type PokemonType } from "../domain/types.js";
import { CATEGORY_LABELS, EGG_GROUP_LABELS, genderLabel, GROWTH_LABELS, POCKET_LABELS, STAT_LABELS, TYPE_COLORS, TYPE_LABELS } from "../modules/presentation/labels.js";
import type { Catalog, Source } from "./catalog.js";
import { dexNo, heading, html, icon, none, number, page, raw, typeBadge, type Html } from "./html.js";
import type { IconName } from "./icons.js";
import { REGION, type MapView } from "./map.js";

/** As páginas de detalhe (Pokémon, golpes, itens) dentro da coluna do site. */
const detail = (strings: TemplateStringsArray, ...values: Parameters<typeof html>[1][]) => html`<div class="screen"><div class="wrap detail">${html(strings, ...values)}</div></div>`;

const TYPES = POKEMON_TYPES.filter((type) => type !== "mystery");

const TARGET_LABELS: Record<string, string> = {
  SELECTED: "Um alvo",
  BOTH: "Os dois adversários",
  USER: "Quem usa o golpe",
  RANDOM: "Um adversário aleatório",
  DEPENDS: "Depende do golpe",
  FOES_AND_ALLY: "Todos em volta",
  OPPONENTS_FIELD: "O lado adversário",
};

const POCKET_ORDER = ["items", "poke-balls", "tm-hm", "berries", "key-items"];

const POCKET_ICONS: Record<string, IconName> = {
  items: "package",
  "poke-balls": "circle-dot",
  "tm-hm": "disc-3",
  berries: "cherry",
  "key-items": "key-round",
};

const ITEM_CATEGORY_LABELS: Record<string, string> = {
  "standard-balls": "Poké Ball comum",
  "special-balls": "Poké Ball especial",
  healing: "Cura de PS",
  "status-cures": "Cura de status",
  revival: "Reanimar",
  "pp-recovery": "Recupera PP",
  flutes: "Flauta",
  spelunking: "Exploração",
  collectibles: "Colecionável",
  vitamins: "Vitamina",
  "stat-boosts": "Reforço em batalha",
  evolution: "Evolução",
  loot: "Para vender",
  "all-mail": "Carta",
  medicine: "Remédio",
  "picky-healing": "Cura com sabor",
  "baking-only": "Para Pokéblocks",
  "effort-drop": "Reduz EVs",
  "in-a-pinch": "Para emergências",
  other: "Outros",
  "held-items": "Para segurar",
  "effort-training": "Treino de EVs",
  training: "Treino",
  choice: "Escolha",
  "type-enhancement": "Reforço de tipo",
  "species-specific": "Específico de espécie",
  scarves: "Lenço de concurso",
  gameplay: "Uso no jogo",
  "plot-advancement": "História",
  "event-items": "Evento",
  "dex-completion": "Pokédex",
  "all-machines": "Máquina de golpe",
};

/**
 * Muda quando uma imagem que já deu 404 passa a existir: o Cloudflare da Square guarda até o 404 por 31 dias, então a
 * correção só chega com outro endereço.
 */
const IMAGE_VERSION = "2";
export const pokemonImg = (species: SpeciesData, kind = "front") => "/img/pokemon/" + species.name + "/" + kind + ".png?v=" + IMAGE_VERSION;
export const itemImg = (item: ItemData) => "/img/item/" + item.name + ".png?v=" + IMAGE_VERSION;

function sourceIcon(source: Source): IconName {
  if (source.detail.startsWith("À venda")) return "store";
  if (source.detail.startsWith("Ganho")) return "gift";
  if (source.detail.startsWith("No mato")) return "sprout";
  if (source.detail.startsWith("Na caverna")) return "footprints";
  if (source.detail.startsWith("Na água")) return "waves";
  if (source.detail.startsWith("Pokémon inicial")) return "circle-dot";
  return "map-pin";
}

function sourceList(sources: Source[] | undefined): Html {
  if (!sources?.length) return html`<p class="muted">Não aparece em nenhum lugar do mapa do jogo.</p>`;
  return html`<ul class="sources">${sources.map(
    (source) => html`<li><span class="src-ic">${icon(sourceIcon(source))}</span><div><a href="/mapa?local=${source.map}">${source.label}</a><span>${source.detail}</span></div></li>`,
  )}</ul>`;
}

const powerOf = (move: MoveData) => (move.power > 1 ? String(move.power) : none());
const accuracyOf = (move: MoveData) => (move.accuracy ? move.accuracy + "%" : none());

function moveRow(catalog: Catalog, name: string, first: Html | string): Html {
  const move = catalog.moveByName.get(name);
  if (!move) return html`<tr><td>${first}</td><td colspan="6">${name}</td></tr>`;
  return html`<tr><td class="num">${first}</td><td><a href="/golpes/${move.name}">${move.displayName}</a></td><td>${typeBadge(move.type, true)}</td><td>${CATEGORY_LABELS[move.category]}</td><td class="num">${powerOf(move)}</td><td class="num">${accuracyOf(move)}</td><td class="num">${move.pp}</td></tr>`;
}

const moveHead = (first: string) => html`<thead><tr><th>${first}</th><th>Golpe</th><th>Tipo</th><th>Categoria</th><th>Poder</th><th>Precisão</th><th>PP</th></tr></thead>`;

function searchBox(placeholder: string): Html {
  return html`<label class="search">${icon("search")}<input type="search" name="q" placeholder="${placeholder}" aria-label="${placeholder}"></label>`;
}
function evolutionLabel(catalog: Catalog, evolution: EvolutionData): string {
  const item = evolution.item ? (catalog.itemByName.get(evolution.item)?.displayName ?? evolution.item) : "";
  const level = "Nível " + (evolution.level ?? evolution.param);
  switch (evolution.method) {
    case "level":
    case "level-ninjask":
      return level;
    case "item":
      return "Usando " + item;
    case "friendship":
      return "Amizade alta";
    case "friendship-day":
      return "Amizade alta, de dia";
    case "friendship-night":
      return "Amizade alta, de noite";
    case "trade":
      return "Troca";
    case "trade-item":
      return "Troca segurando " + item;
    case "level-atk-gt-def":
      return level + ", Ataque maior que Defesa";
    case "level-atk-lt-def":
      return level + ", Ataque menor que Defesa";
    case "level-atk-eq-def":
      return level + ", Ataque igual à Defesa";
    case "level-silcoon":
    case "level-cascoon":
      return level + ", depende da personalidade";
    case "level-shedinja":
      return level + ", com vaga na equipe e uma Poké Ball";
    case "beauty":
      return "Beleza alta";
    default:
      return evolution.method;
  }
}

function evolutionTree(catalog: Catalog, species: SpeciesData): Html {
  let root = species.dex;
  for (let guard = 0; guard < 5; guard++) {
    const from = catalog.data.evolutionsTo(root)[0];
    if (!from) break;
    root = from.from;
  }
  const node = (dex: number): Html => {
    const entry = catalog.data.species(dex);
    if (!entry) return html``;
    const next = catalog.data.evolutionsFrom(dex);
    return html`<div class="evo-node"><a class="evo-mon${dex === species.dex ? " current" : ""}" href="/pokedex/${entry.name}"><img src="${pokemonImg(entry)}" alt="" width="64" height="64" loading="lazy"><span>${entry.displayName}</span></a>${
      next.length ? html`<div class="evo-next">${next.map((evolution) => html`<div class="evo-branch"><span class="evo-how"><span>${evolutionLabel(catalog, evolution)}</span>${icon("arrow-right")}</span>${node(evolution.to)}</div>`)}</div>` : ""
    }</div>`;
  };
  if (!catalog.data.evolutionsFrom(root).length) return html`<p class="muted">Este Pokémon não evolui.</p>`;
  return html`<div class="evo">${node(root)}</div>`;
}

function weaknesses(catalog: Catalog, types: PokemonType[]): Html {
  const groups: [number, string][] = [[4, "4×"], [2, "2×"], [0.5, "½×"], [0.25, "¼×"], [0, "0×"]];
  const rows = groups
    .map(([value, label]) => ({ label, types: TYPES.filter((type) => catalog.data.effectiveness(type, types) === value) }))
    .filter((row) => row.types.length);
  return html`<dl class="eff">${rows.map((row) => html`<dt>${row.label}</dt><dd>${row.types.map((type) => typeBadge(type, true))}</dd>`)}</dl>`;
}

/** O tamanho e a versão de cada vista do mapa: o bastante para os mapas pequenos (início, perfil, entrar) desenharem os blocos. */
export function mapMeta(views: MapView[]) {
  const pallet = views.find((view) => view.id === REGION)?.areas.find((area) => area.map === "MAP_PALLET_TOWN");
  return {
    region: REGION,
    inicio: pallet ? { x: pallet.x + pallet.w / 2, y: pallet.y + pallet.h / 2 } : { x: 0, y: 0 },
    views: Object.fromEntries(views.map((view) => [view.id, { w: view.width, h: view.height, v: viewVersion(view), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}) }])),
  };
}

const viewVersion = (view: MapView) => view.version ?? createHash("sha1").update(view.png ?? view.id).digest("hex").slice(0, 10);

const FEED_FILTERS: [string, string][] = [
  ["tudo", "Tudo"],
  ["captura", "Capturas"],
  ["insignia", "Insígnias"],
  ["batalha", "Batalhas"],
];

/** Início: a saudação, o mapa ao vivo com o seu jogo do lado, o "Acontecendo" e quem está online. */
export function homePage(catalog: Catalog, views: MapView[], featured: SpeciesData | undefined): string {
  return page({
    title: "SlideDex",
    active: "inicio",
    page: "inicio",
    data: { mapa: mapMeta(views) },
    body: html`<div class="screen"><div class="wrap">
<div class="home-head"><div><h1 id="hi">Olá.</h1><p id="hi-sub"><b><span data-online>0</span> jogando agora</b></p></div></div>
<section class="hero" aria-label="Ao vivo">
  <div class="hero-map"><div class="mini" id="hero-mini"></div><div class="where"><span class="glass-tag"><span class="pulse"></span><span id="hero-where">Ao vivo</span></span></div><a class="btn btn-s btn-float open" href="/mapa">${icon("map")}<span>Abrir o mapa</span></a></div>
  <div class="hero-ev" id="hero-ev"><p class="muted">Carregando…</p></div>
</section>
<div class="home-grid">
  <section aria-labelledby="feed-h">
    <div class="feed-tools"><h2 id="feed-h">Acontecendo</h2><div class="chips" role="group" aria-label="Filtrar">${FEED_FILTERS.map(([key, label], index) => html`<button type="button" class="chip" data-feed="${key}" aria-pressed="${index === 0 ? "true" : "false"}">${label}</button>`)}</div></div>
    <ul class="feed" id="feed"></ul>
  </section>
  <aside class="side">
    <section><h3>Online agora <span class="faint" id="online-count"></span></h3><ul class="online" id="online-list"></ul><a class="link" href="/mapa">Ver todos no mapa ${icon("arrow-right")}</a></section>
    ${featured ? html`<section><h3>Pokémon da semana</h3><button type="button" class="weekmon" data-dex="${featured.name}"><img class="px" src="${pokemonImg(featured)}" alt="" width="64" height="64"><span><b>${featured.displayName}</b><span>Aparece mais nos selvagens do chat até domingo.</span></span></button></section>` : ""}
  </aside>
</div>
</div></div>`,
  });
}

/** As abas do catálogo (Pokémon, Golpes, Itens, NPCs) no topo das quatro listas: a central de consulta. */
export const catalogTabs = (active: "pokedex" | "golpes" | "itens" | "npcs") =>
  html`<nav class="seg cat-tabs" aria-label="Catálogo">${([["pokedex", "Pokémon"], ["golpes", "Golpes"], ["itens", "Itens"], ["npcs", "NPCs"]] as const).map(([slug, label]) => html`<a href="/${slug}" aria-selected="${slug === active ? "true" : "false"}"${slug === active ? raw(' aria-current="page"') : ""}>${label}</a>`)}</nav>`;

const TYPE_CHIPS = TYPES;
export const typeColor = (type: PokemonType) => "#" + TYPE_COLORS[type].toString(16).padStart(6, "0");

/** Pokédex: busca, filtro por tipo e pelo que o servidor já pegou, e a gaveta de cada Pokémon. */
export function pokedexPage(catalog: Catalog): string {
  return page({
    title: "Pokédex",
    active: "pokedex",
    page: "pokedex",
    description: "Os 386 Pokémon da Gen 3 com atributos, evoluções, golpes e onde encontrar no SlideDex.",
    body: html`<div class="screen"><div class="wrap">
<div class="page-h"><div><h1>Pokédex</h1><p id="dex-sub">${catalog.species.length} Pokémon da Gen 3, do Bulbasaur ao Deoxys.</p></div>${catalogTabs("pokedex")}</div>
<div class="dex-tools"><label class="input">${icon("search")}<input id="dex-q" type="search" placeholder="Buscar por nome ou número" aria-label="Buscar Pokémon" autocomplete="off"></label><label class="toggle"><input type="checkbox" id="dex-own" disabled>Só os que o servidor já tem</label><label class="toggle"><input type="checkbox" id="dex-game">Só os que dá para pegar no jogo</label></div>
<div class="type-chips" role="group" aria-label="Tipo">${TYPE_CHIPS.map((type) => html`<button type="button" class="chip" style="--c:${typeColor(type)}" data-type="${type}" aria-pressed="false"><i></i>${TYPE_LABELS[type]}</button>`)}</div>
<div class="dex-count"><span id="dex-count">${catalog.species.length} Pokémon</span></div>
<div class="dex-grid" id="dex">${catalog.species.map((entry) => html`<a class="dex-t" href="/pokedex/${entry.name}" data-dex="${entry.name}" data-n="${entry.dex}" data-q="${entry.displayName.toLowerCase()} ${entry.dex}" data-tipo="${entry.types.join(" ")}" data-jogo="${catalog.speciesSources.has(entry.dex) ? "1" : ""}"><span class="art"><img class="px" src="${pokemonImg(entry)}" alt="" width="64" height="64" loading="lazy"></span><span class="no">${dexNo(entry.dex)}</span><b>${entry.displayName}</b></a>`)}</div>
<div class="empty" id="dex-empty" hidden><b>Nenhum Pokémon assim</b><span>Tente outro nome ou tire os filtros.</span><br><button type="button" class="btn btn-ghost" id="dex-clear">Limpar filtros</button></div>
</div></div>`,
  });
}

/** Os dados da gaveta de um Pokémon (a Pokédex abre sem sair da lista). */
export function pokemonSummary(catalog: Catalog, species: SpeciesData) {
  const { t } = catalog;
  return {
    nome: species.displayName,
    slug: species.name,
    numero: species.dex,
    especie: t.genus(species),
    tipos: species.types.map((type) => ({ nome: TYPE_LABELS[type], cor: typeColor(type) })),
    texto: t.speciesFlavor(species, "kanto") ?? t.speciesFlavor(species, "hoenn") ?? "",
    atributos: STAT_KEYS.map((key) => ({ nome: STAT_LABELS[key], valor: species.baseStats[key] })),
    onde: (catalog.speciesSources.get(species.dex) ?? []).slice(0, 8).map((source) => ({ lugar: source.label, mapa: source.map, como: source.detail })),
  };
}

export function pokemonPage(catalog: Catalog, species: SpeciesData): string {
  const { t } = catalog;
  const prev = catalog.data.species(species.dex - 1);
  const next = catalog.data.species(species.dex + 1);
  const total = STAT_KEYS.reduce((sum, key) => sum + species.baseStats[key], 0);
  const learnset = catalog.learnset(species);
  const machineOf = new Map([...catalog.machineMove].map(([item, move]) => [move, item]));
  const kanto = t.speciesFlavor(species, "kanto");
  const hoenn = t.speciesFlavor(species, "hoenn");
  const held = species.heldItems["firered-leafgreen"];
  const heldList = [held?.common && ["Comum (50%)", held.common], held?.rare && ["Raro (5%)", held.rare]].filter(Boolean) as [string, string][];
  const ev = STAT_KEYS.filter((key) => species.evYield[key] > 0).map((key) => species.evYield[key] + " " + STAT_LABELS[key]);
  const sprites: [string, string][] = [["front", "Normal"], ["front-shiny", "Brilhante"], ["back", "De costas"], ["animated", "Emerald"]];
  return page({
    title: species.displayName,
    active: "pokedex",
    description: species.displayName + " (" + t.genus(species) + "): atributos, fraquezas, evoluções, golpes e onde encontrar.",
    body: detail`
<nav class="pager">${prev ? html`<a href="/pokedex/${prev.name}">${icon("chevron-left")}<span>${dexNo(prev.dex)} ${prev.displayName}</span></a>` : raw("<span></span>")}${next ? html`<a href="/pokedex/${next.name}"><span>${dexNo(next.dex)} ${next.displayName}</span>${icon("chevron-right")}</a>` : ""}</nav>
<section class="mon-head">
  <div class="mon-art"><img src="${pokemonImg(species, "animated")}" alt="${species.displayName}" width="192" height="192"></div>
  <div>
    <p class="no">${dexNo(species.dex)}${species.pokedex.kanto ? " · Kanto " + dexNo(species.pokedex.kanto) : ""}</p>
    <h1>${species.displayName}</h1>
    <p class="genus">${t.genus(species)}</p>
    <p class="types">${species.types.map((type) => typeBadge(type))}</p>
    ${kanto ? html`<blockquote>${kanto}<cite>Pokédex de Kanto</cite></blockquote>` : ""}
    ${hoenn && hoenn !== kanto ? html`<blockquote>${hoenn}<cite>Pokédex de Hoenn</cite></blockquote>` : ""}
  </div>
</section>
<div class="grid2">
  <section class="card">
    ${heading("chart-column", "Atributos base")}
    <table class="stats">${STAT_KEYS.map((key) => html`<tr><th>${STAT_LABELS[key]}</th><td class="num">${species.baseStats[key]}</td><td class="bar"><span style="width:${Math.min(100, (species.baseStats[key] / 200) * 100).toFixed(1)}%;--h:${Math.min(140, species.baseStats[key])}"></span></td></tr>`)}
      <tr class="total"><th>Total</th><td class="num">${total}</td><td></td></tr></table>
  </section>
  <section class="card">
    ${heading("info", "Dados")}
    <dl class="facts">
      <dt>Altura</dt><dd>${number(species.heightDm / 10)} m</dd>
      <dt>Peso</dt><dd>${number(species.weightHg / 10)} kg</dd>
      <dt>Gênero</dt><dd>${genderLabel(species.genderRate)}</dd>
      <dt>Captura</dt><dd>${species.catchRate} de 255</dd>
      <dt>Experiência base</dt><dd>${species.expYield}</dd>
      <dt>Crescimento</dt><dd>${GROWTH_LABELS[species.growthRate] ?? species.growthRate}</dd>
      <dt>Amizade inicial</dt><dd>${species.baseFriendship}</dd>
      <dt>Grupos de ovo</dt><dd>${species.eggGroups.map((group) => EGG_GROUP_LABELS[group] ?? group).join(", ")}</dd>
      <dt>Eclosão</dt><dd>${number(species.eggCycles * 256)} passos</dd>
      <dt>EVs ao derrotar</dt><dd>${ev.join(", ") || none()}</dd>
      ${heldList.length ? html`<dt>Item segurado</dt><dd>${heldList.map(([label, name]) => html`<a href="/itens/${name}">${catalog.itemByName.get(name)?.displayName ?? name}</a> <span class="muted">${label}</span><br>`)}</dd>` : ""}
    </dl>
  </section>
  <section class="card">
    ${heading("sparkles", "Habilidades")}
    ${species.abilities.map((name) => {
      const ability = catalog.abilityByName.get(name);
      return html`<div class="ability"><b>${ability?.displayName ?? name}</b><p>${(ability && t.abilityDescription(ability)) ?? ""}</p></div>`;
    })}
  </section>
  <section class="card">
    ${heading("shield", "Fraquezas e resistências")}
    <p class="muted small">Dano que golpes de cada tipo causam neste Pokémon.</p>
    ${weaknesses(catalog, species.types)}
  </section>
</div>
<section class="card">
  ${heading("map-pin", "Onde encontrar no SlideDex")}
  ${sourceList(catalog.speciesSources.get(species.dex))}
</section>
<section class="card">
  ${heading("git-fork", "Evoluções")}
  ${evolutionTree(catalog, species)}
</section>
<section class="card">
  ${heading("presentation", "Visual")}
  <div class="sprites">${sprites.map(([kind, label]) => html`<figure><img src="${pokemonImg(species, kind)}" alt="" width="128" height="128" loading="lazy"><figcaption>${label}</figcaption></figure>`)}</div>
</section>
${learnset ? html`
<section class="card">
  ${heading("chart-column", "Golpes por nível")}
  <div class="scroll"><table class="moves">${moveHead("Nível")}<tbody>${learnset.levelUp.map((row) => moveRow(catalog, row.move, row.level <= 1 ? "Início" : String(row.level)))}</tbody></table></div>
</section>
${learnset.machine.length ? html`<section class="card">${heading("disc-3", "TMs e HMs")}<div class="scroll"><table class="moves">${moveHead("Item")}<tbody>${learnset.machine
  .map((move) => ({ move, item: machineOf.get(move) ?? "" }))
  .sort((a, b) => (a.item.startsWith("hm") ? 1 : 0) - (b.item.startsWith("hm") ? 1 : 0) || a.item.localeCompare(b.item))
  .map(({ move, item }) => moveRow(catalog, move, item ? html`<a href="/itens/${item}">${item.toUpperCase()}</a>` : none()))}</tbody></table></div></section>` : ""}
${learnset.tutor.length ? html`<section class="card">${heading("user-round", "Com tutor")}<div class="scroll"><table class="moves">${moveHead("")}<tbody>${learnset.tutor.map((move) => moveRow(catalog, move, ""))}</tbody></table></div></section>` : ""}
${learnset.egg.length ? html`<section class="card">${heading("egg", "Golpes de ovo")}<div class="scroll"><table class="moves">${moveHead("")}<tbody>${learnset.egg.map((move) => moveRow(catalog, move, ""))}</tbody></table></div></section>` : ""}` : ""}`,
  });
}

export function movesPage(catalog: Catalog): string {
  return page({
    title: "Golpes",
    active: "pokedex",
    description: "Todos os golpes da Gen 3 com tipo, categoria, poder, precisão, PP e efeito em português.",
    page: "lista",
    body: detail`
<div class="page-h"><div><h1>Golpes</h1><p>${catalog.moves.length} golpes da Gen 3. Clique no nome para ver o efeito completo e quem aprende.</p></div>${catalogTabs("golpes")}</div>
<div class="filters" data-list="moves">
  ${searchBox("Buscar golpe")}
  <select name="tipo" aria-label="Tipo"><option value="">Todos os tipos</option>${TYPES.map((type) => html`<option value="${type}">${TYPE_LABELS[type]}</option>`)}</select>
  <select name="cat" aria-label="Categoria"><option value="">Todas as categorias</option>${Object.entries(CATEGORY_LABELS).map(([key, label]) => html`<option value="${key}">${label}</option>`)}</select>
</div>
<div class="scroll"><table class="moves list" id="moves">
<thead><tr><th>Golpe</th><th>Tipo</th><th>Categoria</th><th>Poder</th><th>Precisão</th><th>PP</th><th class="hide-sm">Efeito</th></tr></thead>
<tbody>${catalog.moves.map((move) => html`<tr data-q="${move.displayName.toLowerCase()}" data-tipo="${move.type}" data-cat="${move.category}"><td><a href="/golpes/${move.name}">${move.displayName}</a></td><td>${typeBadge(move.type, true)}</td><td>${CATEGORY_LABELS[move.category]}</td><td class="num">${powerOf(move)}</td><td class="num">${accuracyOf(move)}</td><td class="num">${move.pp}</td><td class="hide-sm small muted">${catalog.t.moveDescription(move) ?? ""}</td></tr>`)}</tbody>
</table></div>
<p class="empty" hidden>Nenhum golpe encontrado.</p>`,
  });
}

export function movePage(catalog: Catalog, move: MoveData): string {
  const { t } = catalog;
  const learners = catalog.learners.get(move.name) ?? [];
  const machine = [...catalog.machineMove].find(([, name]) => name === move.name)?.[0];
  const group = (test: (how: string) => boolean) => learners.filter((learner) => test(learner.how));
  const groups: [string, typeof learners][] = [
    ["Por nível", group((how) => /^(Nv\.|Início)/.test(how))],
    [machine ? "Com " + machine.toUpperCase() : "Com TM ou HM", group((how) => /^(TM|HM)/.test(how))],
    ["Com tutor", group((how) => how === "Tutor")],
    ["Por ovo", group((how) => how === "Ovo")],
  ];
  const flags = [move.flags.includes("MAKES_CONTACT") ? "Faz contato" : "Não faz contato", move.flags.includes("PROTECT_AFFECTED") ? "Bloqueado por Protect" : "Passa por Protect"];
  return page({
    title: move.displayName,
    active: "pokedex",
    description: move.displayName + ": " + (t.moveDescription(move) ?? "golpe da Gen 3"),
    body: detail`
<p class="crumb"><a href="/golpes">${icon("chevron-left")}<span>Golpes</span></a></p>
<section class="mon-head plain">
  <div>
    <h1>${move.displayName}</h1>
    <p class="types">${typeBadge(move.type)} <span class="pill">${CATEGORY_LABELS[move.category]}</span></p>
    ${t.moveDescription(move) ? html`<blockquote>${t.moveDescription(move)}</blockquote>` : ""}
  </div>
</section>
<div class="grid2">
  <section class="card">
${heading("info", "Dados")}
    <dl class="facts">
      <dt>Poder</dt><dd>${move.power > 1 ? move.power : move.power === 1 ? "Variável" : none()}</dd>
      <dt>Precisão</dt><dd>${move.accuracy ? move.accuracy + "%" : "Não erra"}</dd>
      <dt>PP</dt><dd>${move.pp} (máximo ${Math.floor(move.pp * 1.6)})</dd>
      <dt>Prioridade</dt><dd>${move.priority > 0 ? "+" + move.priority : move.priority}</dd>
      <dt>Alvo</dt><dd>${TARGET_LABELS[move.target] ?? move.target}</dd>
      <dt>Contato</dt><dd>${flags.join(" · ")}</dd>
      ${machine ? html`<dt>Item</dt><dd><a href="/itens/${machine}">${machine.toUpperCase()}</a></dd>` : ""}
    </dl>
  </section>
  <section class="card">
${heading("zap", "Efeito")}
    <p>${t.moveEffect(move) ?? "Causa dano sem efeito extra."}</p>
    ${move.effectChance ? html`<p class="muted">Chance do efeito: ${move.effectChance}%</p>` : ""}
  </section>
</div>
<section class="card">
${heading("book-open", "Quem aprende")}
  ${learners.length ? groups.filter(([, list]) => list.length).map(([label, list]) => html`<h3>${label}</h3><div class="mini-grid">${list.map((learner) => html`<a class="mini" href="/pokedex/${learner.species.name}"><img src="${pokemonImg(learner.species, "icon")}" alt="" width="32" height="32" loading="lazy"><span>${learner.species.displayName}</span>${/^(Nv\.|Início)/.test(learner.how) ? html`<small>${learner.how}</small>` : ""}</a>`)}</div>`) : html`<p class="muted">Nenhum Pokémon aprende este golpe na Gen 3.</p>`}
</section>`,
  });
}


function itemMove(catalog: Catalog, item: ItemData): MoveData | undefined {
  const move = catalog.machineMove.get(item.name);
  return move ? catalog.moveByName.get(move) : undefined;
}

function priceTag(item: ItemData): Html {
  return item.price ? html`<span class="price">${icon("coins")}<span>₽${number(item.price)}</span></span>` : html`<span class="price off">Não vende</span>`;
}

function itemCard(catalog: Catalog, item: ItemData): Html {
  const move = itemMove(catalog, item);
  const inGame = catalog.itemSources.has(item.name);
  return html`<a class="item-card" href="/itens/${item.name}" data-q="${(item.displayName + " " + (move?.displayName ?? "")).toLowerCase()}" data-bolso="${item.pocket}" data-jogo="${inGame ? "1" : ""}">
  <span class="item-ic"><img src="${itemImg(item)}" alt="" width="24" height="24" loading="lazy"></span>
  <span class="item-main">
    <span class="item-name"><b>${item.displayName}</b>${move ? html`<span class="item-sub">${move.displayName}</span>${typeBadge(move.type, true, false)}` : ""}</span>
    <span class="item-desc">${catalog.t.itemDescription(item) ?? ""}</span>
  </span>
  <span class="item-meta">${priceTag(item)}${inGame ? html`<span class="ingame" title="Dá para conseguir no jogo">${icon("map-pin")}<span>No jogo</span></span>` : ""}</span>
</a>`;
}

export function itemsPage(catalog: Catalog): string {
  const sorted = [...catalog.items].sort((a, b) => POCKET_ORDER.indexOf(a.pocket) - POCKET_ORDER.indexOf(b.pocket) || a.id - b.id);
  const pockets = POCKET_ORDER.map((pocket) => ({ pocket, items: sorted.filter((item) => item.pocket === pocket) })).filter((group) => group.items.length);
  return page({
    title: "Itens",
    active: "pokedex",
    description: "Todos os itens da Gen 3 com descrição em português, preço e onde conseguir no SlideDex.",
    page: "lista",
    body: detail`
<div class="page-h"><div><h1>Itens</h1><p>${catalog.items.length} itens da Gen 3, separados pelos bolsos da mochila.</p></div>${catalogTabs("itens")}</div>
<div class="filters" data-list="items">
  ${searchBox("Buscar item ou golpe de TM")}
  <input type="hidden" name="bolso" value="">
  <label class="toggle"><input type="checkbox" name="jogo">${icon("map-pin")}<span>Só os que dá para conseguir no jogo</span></label>
  <div class="tabs" data-field="bolso" role="group" aria-label="Bolso da mochila">
    <button type="button" data-value="" aria-pressed="true">${icon("backpack")}<span>Todos</span><span class="count">${catalog.items.length}</span></button>
    ${pockets.map((group) => html`<button type="button" data-value="${group.pocket}" aria-pressed="false">${icon(POCKET_ICONS[group.pocket] ?? "package")}<span>${POCKET_LABELS[group.pocket] ?? group.pocket}</span><span class="count">${group.items.length}</span></button>`)}
  </div>
</div>
<div id="items">
${pockets.map((group) => html`<section class="group" data-group>
  <h2 class="hd">${icon(POCKET_ICONS[group.pocket] ?? "package")}<span>${POCKET_LABELS[group.pocket] ?? group.pocket}</span></h2>
  <div class="item-grid">${group.items.map((item) => itemCard(catalog, item))}</div>
</section>`)}
</div>
<p class="empty" hidden>Nenhum item encontrado.</p>`,
  });
}

function statTile(name: IconName, label: string, value: Html | string, muted = false): Html {
  return html`<div class="stat-tile${muted ? " off" : ""}"><span class="st-ic">${icon(name)}</span><span class="st-label">${label}</span><b>${value}</b></div>`;
}

export function itemPage(catalog: Catalog, item: ItemData): string {
  const move = itemMove(catalog, item);
  const description = catalog.t.itemDescription(item);
  const usable = ["items", "berries", "poke-balls"].includes(item.pocket);
  const similar = catalog.items
    .filter((other) => other.category === item.category && other.name !== item.name && other.pocket === item.pocket)
    .sort((a, b) => Math.abs(a.id - item.id) - Math.abs(b.id - item.id))
    .slice(0, 12)
    .sort((a, b) => a.id - b.id);
  const tiles: Html[] = [
    statTile("coins", "Preço na loja", item.price ? "₽" + number(item.price) : "Não está à venda", !item.price),
    statTile("hand-coins", "Vende por", item.price ? "₽" + number(Math.floor(item.price / 2)) : "Não dá para vender", !item.price),
  ];
  if (usable) tiles.push(statTile("swords", "Em batalha", item.pocket === "poke-balls" ? "Serve para capturar" : item.battleUsage ? "Pode ser usado" : "Não pode ser usado", !item.battleUsage && item.pocket !== "poke-balls"));
  if (usable && item.pocket !== "poke-balls") tiles.push(statTile("hand", "Segurando", item.holdEffect ? "Tem efeito" : "Sem efeito", !item.holdEffect));
  return page({
    title: item.displayName + (move ? " (" + move.displayName + ")" : ""),
    active: "pokedex",
    description: item.displayName + ": " + (description ?? "item da Gen 3"),
    body: detail`
<p class="crumb"><a href="/itens">${icon("chevron-left")}<span>Itens</span></a></p>
<section class="item-hero">
  <div class="item-art"><img src="${itemImg(item)}" alt="" width="24" height="24"></div>
  <div>
    <p class="chips"><span class="chip static">${icon(POCKET_ICONS[item.pocket] ?? "package")}<span>${POCKET_LABELS[item.pocket] ?? item.pocket}</span></span>${item.category && ITEM_CATEGORY_LABELS[item.category] ? html`<span class="chip static">${icon("tag")}<span>${ITEM_CATEGORY_LABELS[item.category]}</span></span>` : ""}</p>
    <h1>${item.displayName}${move ? html` <span class="h1-sub">${move.displayName}</span>` : ""}</h1>
    ${description ? html`<p class="lead">${description}</p>` : ""}
  </div>
</section>
<div class="stat-tiles">${tiles}</div>
${move ? html`<section class="card">
  ${heading("disc-3", "Golpe que ensina")}
  <a class="move-feature" href="/golpes/${move.name}">
    <span class="mf-name"><b>${move.displayName}</b>${typeBadge(move.type, true, false)}<span class="pill">${CATEGORY_LABELS[move.category]}</span></span>
    <span class="mf-stats"><span><small>Poder</small>${powerOf(move)}</span><span><small>Precisão</small>${accuracyOf(move)}</span><span><small>PP</small>${move.pp}</span></span>
    <span class="mf-desc">${catalog.t.moveDescription(move) ?? ""}</span>
    <span class="mf-go">Ver quem aprende ${icon("arrow-right")}</span>
  </a>
</section>` : ""}
<div class="grid2">
  <section class="card">
    ${heading("map-pin", "Onde conseguir no SlideDex")}
    ${sourceList(catalog.itemSources.get(item.name))}
  </section>
  <section class="card">
    ${heading("layers-2", "Itens parecidos")}
    ${similar.length ? html`<div class="mini-items">${similar.map((other) => html`<a href="/itens/${other.name}"><img src="${itemImg(other)}" alt="" width="24" height="24" loading="lazy"><span>${other.displayName}</span>${itemMove(catalog, other) ? html`<span class="muted">${itemMove(catalog, other)!.displayName}</span>` : ""}</a>`)}</div>` : html`<p class="muted">Nenhum outro item desse tipo.</p>`}
  </section>
</div>`,
  });
}

const COMMAND_GROUPS: [string, IconName, [string, string, string, string][]][] = [
  [
    "Começar",
    "sparkles",
    [
      ["cadastro", "", "iniciar, start, registrar", "Cria o seu treinador: menino ou menina e o relógio do jogo."],
      ["jogar", "", "jogo, mapa, play", "Abre o jogo no ponto onde você parou: o mapa, as setas para andar e o menu com o que está na tela."],
    ],
  ],
  [
    "Seus Pokémon",
    "heart-pulse",
    [
      ["equipe", "", "pokemon, party, time", "Mostra a sua equipe (até 6), como o POKéMON do menu do jogo: escolha o Pokémon no menu e veja o resumo ou o item dele. Para guardar ou tirar Pokémon, use o PC do Centro Pokémon, onde também dá para dar nome e papel de parede a cada caixa, como no jogo."],
      ["equipe info", "[posição]", "equipe resumo", "Mostra o resumo do Pokémon nessa posição da equipe (1 a 6). Sem a posição, um menu pergunta qual. Ex.: .equipe info 2."],
      ["equipe lider", "<posição>", "equipe primeiro", "Põe esse Pokémon em primeiro na equipe. Ex.: .equipe lider 3."],
      ["equipe posicao", "<posição> <posição>", "equipe posição, equipe pos", "Troca dois Pokémon da equipe de lugar. Ex.: .equipe posicao 1 2. Não vale no meio de uma batalha, troca, conversa ou viagem andando."],
      ["equipe item", "<posição>", "pokemon item", "Dá um item da mochila para esse Pokémon segurar ou tira o que ele segura. Ex.: .equipe item 1."],
      ["pokedex", "[nome ou número]", "dex", "Abre a sua Pokédex: vistos, capturados, listas, habitats e a página de cada Pokémon. Funciona depois que o Prof. Oak te entrega a Pokédex."],
    ],
  ],
  [
    "Itens e batalha",
    "backpack",
    [
      ["mochila", "[bolso]", "bolsa, bag, itens, inventario", "Abre a mochila: escolha o bolso e o item nos menus, leia a descrição e só então use ou dê a um Pokémon."],
      ["mochila usar", "<item> [posição 1-6]", "bolsa usar, bag use", "Usa um item direto num Pokémon da equipe (fora de batalha), pela posição dele na equipe: .mochila usar potion 1. Sem a posição, a equipe pergunta em qual. Nas TMs e HMs ensina o golpe: a equipe mostra quem é APTO! e o botão é Ensinar (a HM não se gasta)."],
      ["batalha", "", "b, battle", "Mostra de novo a sua batalha em andamento."],
    ],
  ],
  [
    "Treinador e outros",
    "user-round",
    [
      ["perfil", "[@usuário]", "treinador, card", "Mostra o seu cartão de treinador ou o de outra pessoa."],
      ["relogio", "", "hora, clock", "Mostra o relógio do jogo."],
      ["missoes", "", "missões, tarefas, quests", "Mostra as suas 3 missões do dia e as 3 da semana, com o progresso, os prêmios e o Pokémon da semana."],
      ["conquistas", "", "titulo, títulos", "Mostra as suas conquistas e deixa escolher uma como título no cartão de treinador."],
      ["conversa", "", "chat, papo, sequencia", "Mostra o que a conversa no chat já fez pelo seu jogo: a sequência de dias, a amizade de hoje, o placar da semana e a Hora do Rush."],
      ["site", "", "website, link", "Manda o link deste site."],
      ["ajuda", "[comando]", "help, comandos", "Lista os comandos ou explica um deles."],
    ],
  ],
];

/** Como jogar: os passos do cadastro ao primeiro Pokémon e, do lado, os comandos (clique copia). */
export function commandsPage(): string {
  return page({
    title: "Como jogar",
    active: "guia",
    page: "guia",
    description: "Como começar a jogar o SlideDex no Discord e a lista de comandos.",
    body: html`<div class="screen"><div class="wrap">
<div class="page-h"><div><h1>Como jogar</h1><p>Do cadastro ao primeiro Pokémon em poucos minutos. O prefixo dos comandos é o ponto: <code class="inline-code">.jogar</code>.</p></div></div>
<div class="guide">
<ol class="steps">
  <li><div><h3>Crie o seu treinador</h3><p>Mande <code>.cadastro</code> num canal onde o SlideDex está, escolha menino ou menina e acerte o relógio do jogo.</p></div></li>
  <li><div><h3>Abra o jogo</h3><p>Mande <code>.jogar</code>. Aparece a tela do jogo com a imagem do mapa, as setas e um menu com o que está na tela: pessoas para conversar, placas, portas e saídas.</p></div></li>
  <li><div><h3>Ande pelo mapa</h3><p>As setas andam meia tela para cada lado; seguindo em frente até uma porta, escada ou saída da cidade, você passa direto por ela. No menu, escolha um destino e o personagem vai andando até lá. No mato, a caminhada pode ser interrompida por um Pokémon selvagem, e o botão <b>Procurar</b> faz a rodada no mato (vai e volta até aparecer um Pokémon, por até 30 segundos).</p></div></li>
  <li><div><h3>Escolha nos menus, aja nos botões</h3><p>Mochila, equipe, loja, PC, Pokédex, Fame Checker, Teachy TV, ranking e as perguntas dos NPCs usam menus de seleção: escolher só mostra o item ou o Pokémon com a descrição, e o botão embaixo faz a ação (<b>Usar</b>, <b>Comprar</b>, <b>Levar para a equipe</b>, <b>Assistir</b>…). Listas grandes têm os botões de página anterior e próxima, e para sair de uma tela há um botão com o destino (Mochila, Menu do PC, Voltar).</p></div></li>
  <li><div><h3>Viaje a pé pelo site</h3><p>Entre com o Discord, abra o <a href="/mapa?eu=1">mapa</a> e clique em qualquer ponto (ou use o botão direito): o menu do ponto tem <b>Viajar até aqui</b>, que vale até para lugares que você ainda não visitou, se o caminho já estiver aberto no seu jogo. Antes de partir aparecem o traçado, o tempo, os passos e o que tem no caminho (treinadores que veem a rota, cenas da história, passos no mato, cavernas e Centros Pokémon); se não der para chegar, o site diz o que falta (um golpe como Cut ou Surf, ou um caminho ainda fechado pela história). No Discord, <code>.viagem</code> mostra a viagem em andamento. A viagem anda sozinha, na mesma velocidade de andar pelos botões (correndo, surfando ou de Bicycle quando dá), e, quando aparece um Pokémon selvagem, um treinador ou uma cena da história, o bot te marca no canal. Dá para usar Repel no caminho, continuar depois da parada ou cancelar. <b>Conversar adianta:</b> cada mensagem sua no chat encurta a viagem em 15 segundos, e responder ou mencionar alguém vale 30 (no máximo uma a cada 30 segundos). Na parada do Pokémon selvagem dá para <b>Fugir</b> direto (com a chance do jogo) e, depois da batalha, a viagem continua sozinha; a chegada mostra o diário da viagem. Com a equipe fraca (alguém desmaiado ou menos de 35% do HP), a viagem passa antes no <b>Centro Pokémon do caminho</b> e cura todo mundo. Dá para montar uma <b>fila de destinos</b> (até 3): ao chegar, a viagem segue sozinha para o próximo. Viajando, um ponto clicado no mapa entra na fila. O caminho aparece desenhado e o seu personagem anda nele até a chegada. Cada passo conta no ranking de <b>Passos andados</b>.</p></div></li>
  <li><div><h3>Escolha o estilo de batalha</h3><p>Em <b>Opções</b> (no menu "Para onde ir? O que fazer?" do <code>.jogar</code>), como no OPTION do jogo: <b>TROCAR (Shift)</b> pergunta se você quer trocar de Pokémon quando o treinador vai mandar o próximo, e <b>FIXO (Set)</b> não pergunta.</p></div></li>
  <li><div><h3>Personagem</h3><p>Quem joga com a Leaf monta a própria foto de treinadora em <a href="/personagem">Personagem</a> (no menu da sua conta ou no seu perfil): roupa, cabelo, chapéu e sapatos, cada um com as cores que quiser (pele, olhos, cabelo, a parte de cima e a de baixo da roupa e o sapato). Ao salvar, a foto nova aparece no cartão de treinador, nas batalhas entre jogadores, no Hall of Fame e no site, e o boneco do mapa veste o mesmo visual em todas as direções, andando, correndo, de Bicycle e surfando (no <code>.jogar</code>, no mapa do site e nas listas). As costas na batalha continuam com o desenho do jogo. A personalização do Red chega depois.</p></div></li>
  <li><div><h3>Deixe o Repel e os treinadores no automático</h3><p>Também em <b>Opções</b>: o <b>Repel automático</b> usa outro Repel igual ao último quando o efeito acaba, e o <b>Evitar treinadores</b> faz a viagem desviar da visão de quem você ainda não enfrentou, batalhando só com os treinadores que fecham o caminho.</p></div></li>
  <li><div><h3>Converse no chat</h3><p>Conversar move o jogo: cada mensagem sua num servidor com o bot conta (uma a cada 30 segundos, com pelo menos 8 letras, sem repetir), e responder ou mencionar alguém vale o dobro. Ela adianta a viagem, conta 64 passos para os ovos, dá amizade ao primeiro da equipe (até 30 por dia), cumpre a meta do dia (5 mensagens fazem a sequência andar, com dinheiro todo dia, Rare Candy a cada 7 dias e Master Ball a cada 30) e soma pontos na semana do servidor (o pódio ganha prêmio na segunda). Com 40 mensagens de 3 pessoas em meia hora começa a <b>Hora do Rush</b>: 20 minutos valendo o dobro. E quando o papo de um canal anima, aparece um <b>Pokémon selvagem</b> no chat: quem clicar primeiro em Batalhar enfrenta ele no próprio jogo, com o nível acompanhando a equipe. O <code>.conversa</code> mostra tudo.</p></div></li>
  <li><div><h3>Cumpra missões</h3><p>Todo dia você tem 3 missões e toda semana mais 3 (capturar, derrotar selvagens, vencer treinadores, viajar, conversar…), com prêmio na hora e bônus por fechar todas. Uma delas é sempre o <b>Pokémon da semana</b>, que aparece mais nos selvagens do chat. As conquistas viram títulos no seu cartão de treinador. Veja em <code>.missoes</code> e <code>.conquistas</code>.</p></div></li>
  <li><div><h3>Siga a história</h3><p>Tente sair de Pallet Town pela Route 1 e o Prof. Oak te leva ao laboratório para escolher o seu primeiro Pokémon. Leve a encomenda do Poké Mart de Viridian City para ele e ganhe a Pokédex. Depois vêm os 8 ginásios, a Liga Pokémon e as Sevii Islands.</p></div></li>
</ol>
<div class="cmd-list">${COMMAND_GROUPS.map(([title, , rows]) => html`<h4>${title}</h4>${rows.map(([command, usage, aliases, description]) => html`<button type="button" class="cmd" data-copy=".${command}" title="Também: ${aliases.split(", ").map((alias) => "." + alias).join(", ")}"><code>.${command}${usage ? " " + usage : ""}</code><span>${description}</span>${icon("copy")}</button>`)}`)}</div>
</div>
</div></div>`,
  });
}

/** O mapa em tela cheia: os blocos de Kanto, quem está jogando, os lugares e a viagem pelo site. */
export function mapPage(views: MapView[]): string {
  const payload = {
    region: REGION,
    views: Object.fromEntries(views.map((view) => [view.id, { id: view.id, label: view.label, width: view.width, height: view.height, v: viewVersion(view), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}), markers: view.markers, areas: view.areas }])),
  };
  const layer = (kind: string, name: IconName, label: string) => html`<label class="layer-opt"><input type="checkbox" data-kind="${kind}" checked>${icon(name)}<span>${label}</span></label>`;
  return page({
    title: "Mapa",
    active: "mapa",
    page: "mapa",
    full: true,
    data: payload,
    description: "Mapa de Kanto e das Sevii Islands no SlideDex: quem está jogando agora, as pessoas, placas e lojas e os Pokémon de cada rota.",
    body: html`<div class="mapx" id="mapx">
  <div class="viewport" id="viewport"><div class="stage" id="stage"><div class="map-tiles" id="tiles"></div><img id="map-img" alt="" draggable="false"></div></div>
  <div class="map-status" id="map-status" hidden></div>
  <div class="mtop">
    <button type="button" class="pill" id="back" hidden>${icon("arrow-left")}<span id="back-label">Voltar</span></button>
    <div class="picker" id="picker">
      <button type="button" class="pill" id="jump" aria-haspopup="listbox" aria-expanded="false" aria-controls="jump-pop">${icon("map-pin")}<span id="jump-label">Ir para…</span>${icon("chevrons-up-down")}</button>
      <div class="pick-pop" id="jump-pop" hidden>
        <label class="input pick-search">${icon("search")}<input type="search" id="jump-q" placeholder="Buscar cidade, rota ou lugar" autocomplete="off" aria-label="Buscar lugar"></label>
        <div class="pick-list" id="jump-list" role="listbox" aria-label="Lugares"></div>
      </div>
    </div>
  </div>
  <div class="follow-slot" id="follow-slot"></div>
  <button type="button" class="pill panel-toggle" id="panel-open" hidden aria-controls="panel-wrap" aria-expanded="false" title="Mostrar o painel">${icon("users")}<span>Jogadores</span><span class="panel-n" id="panel-open-n">0</span>${icon("panel-right-open")}</button>
  <aside class="panel" id="panel-wrap" aria-label="Jogadores e lugares">
    <button type="button" class="sheet-handle" id="sheet-handle" aria-label="Abrir ou fechar o painel"></button>
    <div class="panel-h"><div class="seg" role="tablist"><button type="button" role="tab" data-ptab="jogadores" aria-selected="true">Jogadores</button><button type="button" role="tab" data-ptab="lugar" aria-selected="false">Lugar</button></div><button type="button" class="icon-btn panel-hide" id="panel-x" aria-label="Recolher o painel" aria-controls="panel-wrap" aria-expanded="true" data-tip="Recolher">${icon("panel-right-close")}</button></div>
    <div class="panel-b" id="panel-players" role="tabpanel"></div>
    <div class="panel-b panel-place" id="panel" role="tabpanel" hidden></div>
  </aside>
  <div class="mtools">
    <div class="layers" id="layers" hidden>${layer("players", "users", "Jogadores")}${layer("person", "user-round", "Pessoas")}${layer("sign", "signpost", "Placas")}${layer("door", "door-open", "Portas")}${layer("item", "circle-dot", "Itens")}</div>
    <div class="mtool-grp"><button type="button" class="mtool" id="zoom-in" aria-label="Aproximar" title="Aproximar">${icon("plus")}</button><button type="button" class="mtool" id="zoom-out" aria-label="Afastar" title="Afastar">${icon("minus")}</button></div>
    <div class="mtool-grp"><button type="button" class="mtool" id="find-me" aria-label="Ir até você" title="Ir até você" hidden>${icon("locate-fixed")}</button><button type="button" class="mtool" id="layers-toggle" aria-label="Camadas" title="Camadas" aria-expanded="false" aria-controls="layers">${icon("layers")}</button><button type="button" class="mtool" id="refresh" aria-label="Atualizar o mapa" title="Atualizar o mapa">${icon("refresh-cw")}</button></div>
  </div>
</div>`,
  });
}

/** O logo do Discord (só no botão de entrar). */
const DISCORD = raw('<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.74 19.74 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.1 13.1 0 0 1-1.872-.892.077.077 0 0 1-.008-.128c.126-.094.252-.192.372-.292a.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.3 12.3 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.84 19.84 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>');

/** O que deu errado no login, com o que fazer. */
const LOGIN_ERRORS: Record<string, { title: string; text: string; again: string; other?: boolean }> = {
  servidor: { title: "Essa conta não está no servidor", text: "O SlideDex é só para quem está no servidor do bot. Entre com a conta certa ou peça um convite para a galera.", again: "Usar outra conta", other: true },
  falhou: { title: "O Discord não confirmou o login", text: "Tente de novo em alguns instantes.", again: "Tentar de novo" },
  incompleto: { title: "O login não foi concluído", text: "A janela do Discord fechou antes de terminar. Tente entrar de novo.", again: "Tentar de novo" },
};

/** Entrar: metade o mapa ao vivo, metade o botão do Discord e quantas pessoas estão jogando. */
export function loginPage(views: MapView[], options: { error?: string; enabled: boolean }): string {
  const error = options.error ? LOGIN_ERRORS[options.error] : undefined;
  return page({
    title: "Entrar",
    page: "entrar",
    bare: true,
    data: { mapa: mapMeta(views) },
    description: "Entre com o Discord para ver o mapa ao vivo do servidor, o ranking e o seu perfil.",
    body: html`<div class="login screen">
<div class="login-art"><div class="mini" id="login-mini"></div></div>
<div class="login-side">
  <a class="mark" href="/" aria-label="SlideDex">Slide<span>Dex</span></a>
  <div class="login-main">
    <h1>Kanto está rolando.</h1>
    <p class="lead">O mapa ao vivo do nosso servidor: quem está jogando, onde e o que acabou de acontecer.</p>
    ${options.enabled ? html`<a class="btn btn-discord" href="/entrar/ir">${DISCORD}<span>Entrar com Discord</span></a>` : html`<p class="err-plain">O login com o Discord ainda não foi configurado neste site.</p>`}
    ${error ? html`<div class="err" role="alert">${icon("lock")}<div><p>${error.title}</p><span>${error.text}</span><div class="acts"><a class="btn btn-ink btn-xs" href="/entrar/ir${error.other ? "?outra=1" : ""}">${error.again}</a><a class="btn btn-line btn-xs" href="/pokedex">Ver a Pokédex</a></div></div></div>` : ""}
    <div class="login-who" id="login-who" hidden><span class="av-stack" id="login-avs"></span><span><b><span data-online>0</span> jogando agora</b></span></div>
  </div>
  <div class="login-foot"><span>Pedimos seu nome, seu avatar e a lista dos seus servidores, só para conferir se você está no nosso.</span><a href="/pokedex">Ver a Pokédex sem entrar</a></div>
</div>
</div>`,
  });
}

/** O perfil público: os dados vêm prontos na página (e ao vivo depois). */
export function profilePage(views: MapView[], name: string, data: { perfil: unknown } | { erro: string }): string {
  return page({
    title: "erro" in data ? "Perfil" : name,
    active: "voce",
    page: "perfil",
    data: { ...data, mapa: mapMeta(views) },
    body: html`<div class="screen"><div class="wrap prof" id="perfil"><a class="back" href="/">${icon("arrow-left")}<span>Início</span></a><p class="muted">Carregando…</p></div></div>`,
  });
}

/** Ranking: as abas com dado de verdade, o pódio e a lista, com a sua linha destacada. */
export function rankingPage(data: unknown): string {
  return page({
    title: "Ranking",
    active: "ranking",
    page: "ranking",
    data,
    body: html`<div class="screen"><div class="wrap"><div class="page-h"><div><h1>Ranking</h1><p id="rank-sub">O placar de quem está no servidor.</p></div></div><div class="rank-ctrl"><div class="seg" role="tablist" aria-label="Categoria" id="rank-tabs"></div></div><div id="rank-body"></div></div></div>`,
  });
}

/** A tela Personagem: a foto de frente da Leaf montada no site (client/pages/personagem.ts). */
export function characterPage(): string {
  return page({
    title: "Personagem",
    description: "Monte a foto de treinadora da sua Leaf no SlideDex: roupa, cabelo, chapéu, sapatos e cores.",
    active: "voce",
    page: "personagem",
    body: html`<div class="screen"><div class="wrap" id="personagem"><p class="muted">Carregando…</p></div></div>`,
  });
}

export function notFoundPage(): string {
  return page({ title: "Não encontrado", body: html`<div class="screen"><div class="wrap"><div class="empty"><b>Página não encontrada</b><span>Esse endereço não existe.</span><br><a class="btn btn-ghost" href="/">Voltar ao início</a></div></div></div>` });
}
