import { createHash } from "node:crypto";
import type { EvolutionData, ItemData, MoveData, SpeciesData } from "../domain/gamedata.js";
import { STAT_KEYS } from "../domain/stats.js";
import { POKEMON_TYPES, type PokemonType } from "../domain/types.js";
import { CATEGORY_LABELS, EGG_GROUP_LABELS, genderLabel, GROWTH_LABELS, POCKET_LABELS, STAT_LABELS, TYPE_LABELS } from "../modules/presentation/labels.js";
import type { Catalog, Source } from "./catalog.js";
import { dexNo, heading, html, icon, none, number, page, raw, typeBadge, type Html } from "./html.js";
import { ICONS, type IconName } from "./icons.js";
import { REGION, type MapView } from "./map.js";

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

export const pokemonImg = (species: SpeciesData, kind = "front") => "/img/pokemon/" + species.name + "/" + kind + ".png";
export const itemImg = (item: ItemData) => "/img/item/" + item.name + ".png";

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

export function homePage(catalog: Catalog): string {
  const starters = ["bulbasaur", "charmander", "squirtle"].map((name) => catalog.speciesBySlug.get(name)!).filter(Boolean);
  const tiles: [string, IconName, string, string][] = [
    ["/mapa", "map", "Mapa", "Kanto inteiro e as Sevii Islands: quem está em cada lugar, o que cada placa diz, os Pokémon de cada rota e onde os jogadores estão."],
    ["/pokedex", "book-open", "Pokédex", catalog.species.length + " Pokémon com atributos, fraquezas, evoluções, golpes e onde encontrar no jogo."],
    ["/golpes", "swords", "Golpes", catalog.moves.length + " golpes com poder, precisão, PP, efeito e quem aprende."],
    ["/itens", "backpack", "Itens", catalog.items.length + " itens com descrição, preço e onde conseguir."],
    ["/comandos", "gamepad-2", "Como jogar", "Do cadastro ao primeiro Pokémon, como andar pelo mapa e todos os comandos do bot."],
  ];
  return page({
    title: "SlideDex",
    active: "/",
    body: html`
<section class="hero">
  <div>
    <p class="eyebrow">Bot de Discord · Gen 3</p>
    <h1>Pokémon FireRed, jogado no Discord.</h1>
    <p class="lead">Saia de casa em Pallet Town, escolha seu primeiro Pokémon no laboratório do Prof. Oak, vença os 8 ginásios e a Liga Pokémon e depois explore as Sevii Islands, tudo em português, direto no seu servidor.</p>
    <div class="cta">
      <a class="btn primary" href="/mapa">${icon("map")}<span>Ver o mapa</span></a>
      <a class="btn" href="/comandos">${icon("gamepad-2")}<span>Como jogar</span></a>
    </div>
  </div>
  <div class="hero-art">${starters.map((entry) => html`<a href="/pokedex/${entry.name}" title="${entry.displayName}"><img src="${pokemonImg(entry, "animated")}" alt="${entry.displayName}" width="128" height="128"></a>`)}</div>
</section>
<section class="tiles">
${tiles.map(([href, name, title, text]) => html`<a class="tile" href="${href}"><span class="tile-ic">${icon(name)}</span><b>${title}</b><span>${text}</span><span class="tile-go">${icon("arrow-right")}</span></a>`)}
</section>`,
  });
}

export function pokedexPage(catalog: Catalog): string {
  return page({
    title: "Pokédex",
    active: "/pokedex",
    description: "Os 386 Pokémon da Gen 3 com atributos, evoluções, golpes e onde encontrar no SlideDex.",
    scripts: ["list.js"],
    body: html`
<header class="page-head"><h1>Pokédex</h1><p class="muted">${catalog.species.length} Pokémon da Gen 3, do Bulbasaur ao Deoxys.</p></header>
<div class="filters" data-list="dex">
  ${searchBox("Buscar por nome ou número")}
  <select name="tipo" aria-label="Tipo"><option value="">Todos os tipos</option>${TYPES.map((type) => html`<option value="${type}">${TYPE_LABELS[type]}</option>`)}</select>
  <label class="toggle"><input type="checkbox" name="jogo">${icon("map-pin")}<span>Só os que dá para pegar no jogo</span></label>
</div>
<div class="dex-grid" id="dex">
${catalog.species.map((entry) => html`<a class="dex-card" href="/pokedex/${entry.name}" data-q="${entry.displayName.toLowerCase()} ${entry.dex}" data-tipo="${entry.types.join(" ")}" data-jogo="${catalog.speciesSources.has(entry.dex) ? "1" : ""}">
  <span class="no">${dexNo(entry.dex)}</span>
  <img src="${pokemonImg(entry)}" alt="" width="64" height="64" loading="lazy">
  <b>${entry.displayName}</b>
  <span class="types">${entry.types.map((type) => typeBadge(type, true, false))}</span>
</a>`)}
</div>
<p class="empty" hidden>Nenhum Pokémon encontrado.</p>`,
  });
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
    active: "/pokedex",
    description: species.displayName + " (" + t.genus(species) + "): atributos, fraquezas, evoluções, golpes e onde encontrar.",
    body: html`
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
    active: "/golpes",
    description: "Todos os golpes da Gen 3 com tipo, categoria, poder, precisão, PP e efeito em português.",
    scripts: ["list.js"],
    body: html`
<header class="page-head"><h1>Golpes</h1><p class="muted">${catalog.moves.length} golpes da Gen 3. Clique no nome para ver o efeito completo e quem aprende.</p></header>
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
    active: "/golpes",
    description: move.displayName + ": " + (t.moveDescription(move) ?? "golpe da Gen 3"),
    body: html`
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
    active: "/itens",
    description: "Todos os itens da Gen 3 com descrição em português, preço e onde conseguir no SlideDex.",
    scripts: ["list.js"],
    body: html`
<header class="page-head"><h1>Itens</h1><p class="muted">${catalog.items.length} itens da Gen 3, separados pelos bolsos da mochila.</p></header>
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
    active: "/itens",
    description: item.displayName + ": " + (description ?? "item da Gen 3"),
    body: html`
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
      ["pokemon", "[lider <número>]", "equipe, party, time", "Mostra a sua equipe (até 6), como o POKéMON do menu do jogo: escolha o Pokémon no menu e veja o resumo ou o item dele. Também troca o líder. Para guardar ou tirar Pokémon, use o PC do Centro Pokémon, onde também dá para dar nome e papel de parede a cada caixa, como no jogo."],
      ["info", "[número|ultimo]", "i", "Mostra o resumo de um Pokémon seu."],
      ["pokedex", "[nome ou número]", "dex", "Abre a sua Pokédex: vistos, capturados, listas, habitats e a página de cada Pokémon. Funciona depois que o Prof. Oak te entrega a Pokédex."],
      ["troca", "<@treinador>", "trocar, trade", "Troca um Pokémon da sua equipe com outro treinador, na tela do Trade Center."],
    ],
  ],
  [
    "Itens e batalha",
    "backpack",
    [
      ["mochila", "[bolso] | usar <item> [posição]", "bolsa, bag, itens, inventario", "Abre a mochila: escolha o bolso e o item nos menus, leia a descrição e só então use ou dê a um Pokémon. Com usar, usa direto: .mochila usar potion 1, .bolsa usar, .bag use."],
      ["usar", "<item> [posição 1-6]", "use", "O mesmo que .mochila usar: usa um item num Pokémon da equipe (fora de batalha). Nas TMs e HMs ensina o golpe: a equipe mostra quem é APTO! e o botão é Ensinar (a HM não se gasta)."],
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

export function commandsPage(): string {
  return page({
    title: "Como jogar",
    active: "/comandos",
    description: "Como começar a jogar o SlideDex no Discord e a lista de comandos.",
    body: html`
<header class="page-head"><h1>Como jogar</h1><p class="muted">Do cadastro ao primeiro Pokémon em poucos minutos.</p></header>
<ol class="steps">
  <li><b>Crie o seu treinador.</b> Mande <code>.cadastro</code> num canal onde o SlideDex está, escolha menino ou menina e acerte o relógio do jogo.</li>
  <li><b>Abra o jogo.</b> Mande <code>.jogar</code>. Aparece a tela do jogo com a imagem do mapa, as setas e um menu com o que está na tela: pessoas para conversar, placas, portas e saídas.</li>
  <li><b>Ande pelo mapa.</b> As setas andam meia tela para cada lado; seguindo em frente até uma porta, escada ou saída da cidade, você passa direto por ela. No menu, escolha um destino e o personagem vai andando até lá. No mato, a caminhada pode ser interrompida por um Pokémon selvagem, e o botão <b>Procurar</b> faz a rodada no mato (vai e volta até aparecer um Pokémon, por até 30 segundos).</li>
  <li><b>Escolha nos menus, aja nos botões.</b> Mochila, equipe, loja, PC, Pokédex, Fame Checker, Teachy TV, ranking e as perguntas dos NPCs usam menus de seleção: escolher só mostra o item ou o Pokémon com a descrição, e o botão embaixo faz a ação (<b>Usar</b>, <b>Comprar</b>, <b>Levar para a equipe</b>, <b>Assistir</b>…). Listas grandes têm os botões de página anterior e próxima, e para sair de uma tela há um botão com o destino (Mochila, Menu do PC, Voltar).</li>
  <li><b>Viaje a pé pelo site.</b> Entre com o Discord, abra o <a href="/mapa?eu=1">mapa</a> e clique em qualquer ponto (ou use o botão direito): o menu do ponto tem <b>Viajar até aqui</b>, que vale até para lugares que você ainda não visitou, se o caminho já estiver aberto no seu jogo. Antes de partir aparecem o traçado, o tempo, os passos e o que tem no caminho (treinadores que veem a rota, cenas da história, passos no mato, cavernas e Centros Pokémon); se não der para chegar, o site diz o que falta (um golpe como Cut ou Surf, ou um caminho ainda fechado pela história). No Discord, <code>.viagem</code> mostra a viagem em andamento. A viagem anda sozinha, na mesma velocidade de andar pelos botões (correndo, surfando ou de Bicycle quando dá), e, quando aparece um Pokémon selvagem, um treinador ou uma cena da história, o bot te marca no canal. Dá para usar Repel no caminho, continuar depois da parada ou cancelar. <b>Conversar adianta:</b> cada mensagem sua no chat encurta a viagem em 15 segundos, e responder ou mencionar alguém vale 30 (no máximo uma a cada 30 segundos). Na parada do Pokémon selvagem dá para <b>Fugir</b> direto (com a chance do jogo) e, depois da batalha, a viagem continua sozinha; a chegada mostra o diário da viagem. Com a equipe fraca (alguém desmaiado ou menos de 35% do HP), a viagem passa antes no <b>Centro Pokémon do caminho</b> e cura todo mundo. Dá para montar uma <b>fila de destinos</b> (até 3): ao chegar, a viagem segue sozinha para o próximo. Viajando, um ponto clicado no mapa entra na fila. O caminho aparece desenhado e o seu personagem anda nele até a chegada. Cada passo conta no ranking de <b>Passos andados</b>.</li>
  <li><b>Escolha o estilo de batalha.</b> Em <b>Opções</b> (no menu "Para onde ir? O que fazer?" do <code>.jogar</code>), como no OPTION do jogo: <b>TROCAR (Shift)</b> pergunta se você quer trocar de Pokémon quando o treinador vai mandar o próximo, e <b>FIXO (Set)</b> não pergunta.</li>
  <li><b>Personalize o seu personagem.</b> No site, clique no seu nome e escolha <b>Personagem</b>: troque as cores do boné, cabelo, roupa, pele, mochila e sapatos e escolha o <b>Cabelo</b>, o <b>Chapéu</b> e a <b>Roupa</b> de outros personagens do FireRed (o cabelo do Blue, da Lass ou da Beauty, o boné do Youngster, o chapéu do Hiker ou do Chef e muitos outros), como os cosméticos do PokeMMO: o rosto continua o seu, o chapéu fica por cima do cabelo e cada cor cai só na peça dela (a jaqueta, a calça, os sapatos e a mochila de cada roupa). Cabelo e chapéu vão junto de Bicycle e surfando. Dá para ver o personagem de corpo inteiro (na foto de frente, o chapéu e o cabelo também mudam de forma, e na de costas da batalha, o chapéu e o cabelo comprido), no mapa e de costas, e clicar em qualquer parte abre o guarda-roupa com todas as opções lado a lado, já no seu boneco. O visual aparece no mapa do site, no <code>.jogar</code>, nas batalhas, no cartão de treinador e no ranking.</li>
  <li><b>Deixe o Repel e os treinadores no automático.</b> Também em <b>Opções</b>: o <b>Repel automático</b> usa outro Repel igual ao último quando o efeito acaba, e o <b>Evitar treinadores</b> faz a viagem desviar da visão de quem você ainda não enfrentou, batalhando só com os treinadores que fecham o caminho.</li>
  <li><b>Converse no chat.</b> Conversar move o jogo: cada mensagem sua num servidor com o bot conta (uma a cada 30 segundos, com pelo menos 8 letras, sem repetir), e responder ou mencionar alguém vale o dobro. Ela adianta a viagem, conta 64 passos para os ovos, dá amizade ao primeiro da equipe (até 30 por dia), cumpre a meta do dia (5 mensagens fazem a sequência andar, com dinheiro todo dia, Rare Candy a cada 7 dias e Master Ball a cada 30) e soma pontos na semana do servidor (o pódio ganha prêmio na segunda). Com 40 mensagens de 3 pessoas em meia hora começa a <b>Hora do Rush</b>: 20 minutos valendo o dobro. E quando o papo de um canal anima, aparece um <b>Pokémon selvagem</b> no chat: quem clicar primeiro em Batalhar enfrenta ele no próprio jogo, com o nível acompanhando a equipe. O <code>.conversa</code> mostra tudo.</li>
  <li><b>Cumpra missões.</b> Todo dia você tem 3 missões e toda semana mais 3 (capturar, derrotar selvagens, vencer treinadores, viajar, conversar…), com prêmio na hora e bônus por fechar todas. Uma delas é sempre o <b>Pokémon da semana</b>, que aparece mais nos selvagens do chat. As conquistas viram títulos no seu cartão de treinador. Veja em <code>.missoes</code> e <code>.conquistas</code>.</li>
  <li><b>Siga a história.</b> Tente sair de Pallet Town pela Route 1 e o Prof. Oak te leva ao laboratório para escolher o seu primeiro Pokémon. Leve a encomenda do Poké Mart de Viridian City para ele e ganhe a Pokédex. Depois vêm os 8 ginásios, a Liga Pokémon e as Sevii Islands.</li>
</ol>
<p>Dúvida sobre um lugar? Veja o <a href="/mapa">mapa</a> com o que cada pessoa fala e os Pokémon de cada rota.</p>
${heading("gamepad-2", "Comandos")}
<p class="muted">O prefixo é o ponto: <code>.jogar</code>, <code>.pokemon</code> e assim por diante.</p>
${COMMAND_GROUPS.map(([title, name, rows]) => html`<h3 class="command-group">${icon(name)}<span>${title}</span></h3><div class="commands">${rows.map(([command, usage, aliases, description]) => html`<div class="command"><code>.${command}${usage ? " " + usage : ""}</code><p>${description}</p><span class="small muted">Também: ${aliases.split(", ").map((alias) => "." + alias).join(", ")}</span></div>`)}</div>`)}`,
  });
}

export function mapPage(views: MapView[]): string {
  const payload = {
    region: REGION,
    icons: ICONS,
    views: Object.fromEntries(views.map((view) => [view.id, { id: view.id, label: view.label, width: view.width, height: view.height, v: view.version ?? createHash("sha1").update(view.png ?? view.id).digest("hex").slice(0, 10), ...(view.tiles ? { tiles: { size: view.tiles.size, levels: view.tiles.levels } } : {}), markers: view.markers, areas: view.areas }])),
  };
  return page({
    title: "Mapa",
    active: "/mapa",
    wide: true,
    description: "Mapa de Kanto e das Sevii Islands no SlideDex: pessoas, placas, lojas e os Pokémon de cada rota.",
    scripts: ["map.js"],
    body: html`
<div class="map-app">
  <div class="map-bar">
    <div class="crumbs" id="crumbs"></div>
    <div class="picker" id="picker">
      <button type="button" class="pick-btn" id="jump" aria-haspopup="listbox" aria-expanded="false" aria-controls="jump-pop">${icon("map-pin")}<span id="jump-label">Ir para…</span>${icon("chevrons-up-down")}</button>
      <div class="pick-pop" id="jump-pop" hidden>
        <label class="pick-search">${icon("search")}<input type="search" id="jump-q" placeholder="Buscar cidade, rota ou lugar" autocomplete="off" aria-label="Buscar lugar"></label>
        <div class="pick-list" id="jump-list" role="listbox" aria-label="Lugares"></div>
      </div>
    </div>
    <button type="button" class="chip layers-toggle" id="layers-toggle" aria-expanded="false" aria-controls="layers">${icon("layers")}<span>Camadas</span></button>
    <div class="layers" id="layers">
      <label class="chip"><input type="checkbox" data-kind="person" checked>${icon("user-round")}<span>Pessoas</span></label>
      <label class="chip"><input type="checkbox" data-kind="sign" checked>${icon("signpost")}<span>Placas</span></label>
      <label class="chip"><input type="checkbox" data-kind="door" checked>${icon("door-open")}<span>Portas</span></label>
      <label class="chip"><input type="checkbox" data-kind="item" checked>${icon("circle-dot")}<span>Itens</span></label>
      <label class="chip"><input type="checkbox" data-kind="players" checked>${icon("users")}<span>Jogadores</span></label>
    </div>
  </div>
  <div class="map-body">
    <div class="viewport" id="viewport">
      <div class="stage" id="stage"><div class="map-tiles" id="tiles"></div><img id="map-img" alt="" draggable="false"></div>
      <div class="map-status" id="map-status" hidden></div>
      <div class="map-tools">
        <button type="button" id="back" class="tool" aria-label="Voltar" title="Voltar" hidden>${icon("arrow-left")}</button>
        <button type="button" id="refresh" class="tool" aria-label="Atualizar o mapa" title="Atualizar o mapa">${icon("refresh-cw")}</button>
        <div class="zoom"><button type="button" id="zoom-in" class="tool" aria-label="Aumentar o zoom" title="Aumentar o zoom">${icon("plus")}</button><button type="button" id="zoom-out" class="tool" aria-label="Diminuir o zoom" title="Diminuir o zoom">${icon("minus")}</button></div>
      </div>
    </div>
    <aside class="panel" id="panel-wrap"><button type="button" class="sheet-handle" id="sheet-handle" aria-label="Abrir ou fechar o painel"><span></span></button><div id="panel"></div></aside>
  </div>
</div>
<script type="application/json" id="map-data">${raw(JSON.stringify(payload).replace(/</g, "\\u003c"))}</script>`,
  });
}

/** A tela Personagem: as cores do Red ou da Leaf, com as janelas e a fonte do jogo (o look.js monta tudo). */
export function characterPage(): string {
  return page({
    title: "Personagem",
    description: "Escolha as cores do seu personagem no SlideDex: elas aparecem no mapa do site e no jogo do Discord.",
    scripts: ["look.js"],
    body: html`
<section class="gba-screen" id="look" aria-labelledby="look-title">
  <h1 class="gba-title" id="look-title"><img src="/img/ui/texto.png?t=PERSONAGEM&amp;c=branco" alt="Personagem" class="px"></h1>
  <div class="look-grid">
    <div class="gba-win look-preview">
      <div class="look-photo"><img id="look-photo" class="px" src="/img/foto/red-frente.png" alt="Foto do cartão de treinador" width="192" height="192"></div>
      <div class="look-small">
        <div>
          <div class="look-stage"><img id="look-sprite" class="px" src="/img/personagem/red-down.png" alt="Personagem no mapa" width="64" height="128"></div>
          <div class="look-turn">
            <button type="button" class="gba-arrow left" id="look-left" aria-label="Virar para a esquerda"></button>
            <button type="button" class="gba-arrow" id="look-right" aria-label="Virar para a direita"></button>
          </div>
        </div>
        <div class="look-back"><img id="look-back" class="px" src="/img/foto/red-costas.png" alt="De costas na batalha" width="128" height="128"></div>
      </div>
    </div>
    <div class="gba-win look-parts" id="look-parts" role="listbox" aria-label="Partes do personagem"></div>
  </div>
  <div class="look-actions" id="look-actions" hidden>
    <button type="button" class="gba-btn" id="look-save"><img src="/img/ui/texto.png?t=SALVAR" alt="Salvar" class="px"></button>
    <button type="button" class="gba-btn" id="look-random"><img src="/img/ui/texto.png?t=SORTEAR" alt="Sortear" class="px"></button>
    <button type="button" class="gba-btn" id="look-reset"><img src="/img/ui/texto.png?t=ORIGINAL" alt="Original" class="px"></button>
    <button type="button" class="gba-btn" id="look-who" aria-label="Ver a Leaf" hidden><img src="/img/ui/texto.png?t=LEAF" alt="Leaf" class="px"></button>
  </div>
  <div class="gba-win gba-msg" id="look-msg" role="status" aria-live="polite"><img src="/img/ui/texto.png?t=Carregando…" alt="Carregando…" class="px"></div>
</section>`,
  });
}

export function loginErrorPage(message: string): string {
  return page({ title: "Entrar", body: html`<header class="page-head"><h1>Entrar com o Discord</h1><p class="muted">${message}</p></header><p><a class="btn primary" href="/entrar">${icon("log-in")}<span>Tentar de novo</span></a></p>` });
}

export function notFoundPage(): string {
  return page({ title: "Não encontrado", body: html`<h1>Página não encontrada</h1><p>Esse endereço não existe. Volte para o <a href="/">início</a>.</p>` });
}
