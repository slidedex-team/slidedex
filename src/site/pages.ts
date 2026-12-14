import type { EvolutionData, ItemData, MoveData, SpeciesData } from "../domain/gamedata.js";
import { STAT_KEYS } from "../domain/stats.js";
import { POKEMON_TYPES, type PokemonType } from "../domain/types.js";
import { CATEGORY_LABELS, EGG_GROUP_LABELS, genderLabel, GROWTH_LABELS, POCKET_LABELS, STAT_LABELS, TYPE_LABELS } from "../modules/presentation/labels.js";
import type { Catalog, Source } from "./catalog.js";
import { dexNo, html, number, page, raw, typeBadge, type Html } from "./html.js";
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

export const pokemonImg = (species: SpeciesData, kind = "front") => "/img/pokemon/" + species.name + "/" + kind + ".png";
export const itemImg = (item: ItemData) => "/img/item/" + item.name + ".png";

function sourceList(sources: Source[] | undefined): Html {
  if (!sources?.length) return html`<p class="muted">Ainda não aparece no trecho jogável do bot (Pallet Town até Viridian City).</p>`;
  return html`<ul class="sources">${sources.map((source) => html`<li><a href="/mapa?local=${source.map}">${source.label}</a><span>${source.detail}</span></li>`)}</ul>`;
}

function moveRow(catalog: Catalog, name: string, first: Html | string): Html {
  const move = catalog.moveByName.get(name);
  if (!move) return html`<tr><td>${first}</td><td colspan="6">${name}</td></tr>`;
  return html`<tr><td class="num">${first}</td><td><a href="/golpes/${move.name}">${move.displayName}</a></td><td>${typeBadge(move.type, true)}</td><td>${CATEGORY_LABELS[move.category]}</td><td class="num">${move.power > 1 ? move.power : "—"}</td><td class="num">${move.accuracy ? move.accuracy + "%" : "—"}</td><td class="num">${move.pp}</td></tr>`;
}

const moveHead = (first: string) => html`<thead><tr><th>${first}</th><th>Golpe</th><th>Tipo</th><th>Categoria</th><th>Poder</th><th>Precisão</th><th>PP</th></tr></thead>`;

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
      next.length ? html`<div class="evo-next">${next.map((evolution) => html`<div class="evo-branch"><span class="evo-how">${evolutionLabel(catalog, evolution)}</span>${node(evolution.to)}</div>`)}</div>` : ""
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
  return page({
    title: "SlideDex",
    active: "/",
    body: html`
<section class="hero">
  <div>
    <h1>Pokémon FireRed, jogado no Discord.</h1>
    <p class="lead">O SlideDex leva a aventura de Kanto para o seu servidor: saia de casa em Pallet Town, escolha seu primeiro Pokémon no laboratório do Prof. Oak e siga pela Route 1 até Viridian City. Tudo em português.</p>
    <div class="cta">
      <a class="btn primary" href="/mapa">Ver o mapa</a>
      <a class="btn" href="/comandos">Como jogar</a>
    </div>
  </div>
  <div class="hero-art">${starters.map((entry) => html`<a href="/pokedex/${entry.name}"><img src="${pokemonImg(entry, "animated")}" alt="${entry.displayName}" width="96" height="96"></a>`)}</div>
</section>
<section class="tiles">
  <a class="tile" href="/mapa"><b>Mapa</b><span>Pallet Town, Route 1 e Viridian City com quem está em cada lugar, o que cada placa diz e os Pokémon de cada rota.</span></a>
  <a class="tile" href="/pokedex"><b>Pokédex</b><span>${catalog.species.length} Pokémon com atributos, fraquezas, evoluções, golpes e onde encontrar no jogo.</span></a>
  <a class="tile" href="/golpes"><b>Golpes</b><span>${catalog.moves.length} golpes com poder, precisão, PP, efeito e quem aprende.</span></a>
  <a class="tile" href="/itens"><b>Itens</b><span>${catalog.items.length} itens com descrição, preço e onde conseguir.</span></a>
</section>`,
  });
}

export function pokedexPage(catalog: Catalog): string {
  return page({
    title: "Pokédex",
    active: "/pokedex",
    description: "Os 386 Pokémon da Gen 3 com atributos, evoluções, golpes e onde encontrar no SlideDex.",
    scripts: ["/static/list.js"],
    body: html`
<h1>Pokédex</h1>
<div class="filters" data-list="dex">
  <input type="search" name="q" placeholder="Buscar por nome ou número" aria-label="Buscar Pokémon">
  <select name="tipo" aria-label="Tipo"><option value="">Todos os tipos</option>${TYPES.map((type) => html`<option value="${type}">${TYPE_LABELS[type]}</option>`)}</select>
  <label class="check"><input type="checkbox" name="jogo"> Só os que dá para pegar no jogo</label>
</div>
<div class="dex-grid" id="dex">
${catalog.species.map((entry) => html`<a class="dex-card" href="/pokedex/${entry.name}" data-q="${entry.displayName.toLowerCase()} ${entry.dex}" data-tipo="${entry.types.join(" ")}" data-jogo="${catalog.speciesSources.has(entry.dex) ? "1" : ""}">
  <img src="${pokemonImg(entry)}" alt="" width="64" height="64" loading="lazy">
  <span class="no">${dexNo(entry.dex)}</span>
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
<nav class="pager">${prev ? html`<a href="/pokedex/${prev.name}">← ${dexNo(prev.dex)} ${prev.displayName}</a>` : raw("<span></span>")}${next ? html`<a href="/pokedex/${next.name}">${dexNo(next.dex)} ${next.displayName} →</a>` : ""}</nav>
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
    <h2>Atributos base</h2>
    <table class="stats">${STAT_KEYS.map((key) => html`<tr><th>${STAT_LABELS[key]}</th><td class="num">${species.baseStats[key]}</td><td class="bar"><span style="width:${Math.min(100, (species.baseStats[key] / 200) * 100).toFixed(1)}%;--h:${Math.min(140, species.baseStats[key])}"></span></td></tr>`)}
      <tr class="total"><th>Total</th><td class="num">${total}</td><td></td></tr></table>
  </section>
  <section class="card">
    <h2>Dados</h2>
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
      <dt>EVs ao derrotar</dt><dd>${ev.join(", ") || "—"}</dd>
      ${heldList.length ? html`<dt>Item segurado</dt><dd>${heldList.map(([label, name]) => html`<a href="/itens/${name}">${catalog.itemByName.get(name)?.displayName ?? name}</a> <span class="muted">${label}</span><br>`)}</dd>` : ""}
    </dl>
  </section>
  <section class="card">
    <h2>Habilidades</h2>
    ${species.abilities.map((name) => {
      const ability = catalog.abilityByName.get(name);
      return html`<div class="ability"><b>${ability?.displayName ?? name}</b><p>${(ability && t.abilityDescription(ability)) ?? ""}</p></div>`;
    })}
  </section>
  <section class="card">
    <h2>Fraquezas e resistências</h2>
    <p class="muted small">Dano que golpes de cada tipo causam neste Pokémon.</p>
    ${weaknesses(catalog, species.types)}
  </section>
</div>
<section class="card">
  <h2>Onde encontrar no SlideDex</h2>
  ${sourceList(catalog.speciesSources.get(species.dex))}
</section>
<section class="card">
  <h2>Evoluções</h2>
  ${evolutionTree(catalog, species)}
</section>
<section class="card">
  <h2>Visual</h2>
  <div class="sprites">${sprites.map(([kind, label]) => html`<figure><img src="${pokemonImg(species, kind)}" alt="" width="128" height="128" loading="lazy"><figcaption>${label}</figcaption></figure>`)}</div>
</section>
${learnset ? html`
<section class="card">
  <h2>Golpes por nível</h2>
  <div class="scroll"><table class="moves">${moveHead("Nível")}<tbody>${learnset.levelUp.map((row) => moveRow(catalog, row.move, row.level <= 1 ? "Início" : String(row.level)))}</tbody></table></div>
</section>
${learnset.machine.length ? html`<section class="card"><h2>TMs e HMs</h2><div class="scroll"><table class="moves">${moveHead("Item")}<tbody>${learnset.machine
  .map((move) => ({ move, item: machineOf.get(move) ?? "" }))
  .sort((a, b) => (a.item.startsWith("hm") ? 1 : 0) - (b.item.startsWith("hm") ? 1 : 0) || a.item.localeCompare(b.item))
  .map(({ move, item }) => moveRow(catalog, move, item ? html`<a href="/itens/${item}">${item.toUpperCase()}</a>` : "—"))}</tbody></table></div></section>` : ""}
${learnset.tutor.length ? html`<section class="card"><h2>Com tutor</h2><div class="scroll"><table class="moves">${moveHead("")}<tbody>${learnset.tutor.map((move) => moveRow(catalog, move, ""))}</tbody></table></div></section>` : ""}
${learnset.egg.length ? html`<section class="card"><h2>Golpes de ovo</h2><div class="scroll"><table class="moves">${moveHead("")}<tbody>${learnset.egg.map((move) => moveRow(catalog, move, ""))}</tbody></table></div></section>` : ""}` : ""}`,
  });
}

export function movesPage(catalog: Catalog): string {
  return page({
    title: "Golpes",
    active: "/golpes",
    description: "Todos os golpes da Gen 3 com tipo, categoria, poder, precisão, PP e efeito em português.",
    scripts: ["/static/list.js"],
    body: html`
<h1>Golpes</h1>
<div class="filters" data-list="moves">
  <input type="search" name="q" placeholder="Buscar golpe" aria-label="Buscar golpe">
  <select name="tipo" aria-label="Tipo"><option value="">Todos os tipos</option>${TYPES.map((type) => html`<option value="${type}">${TYPE_LABELS[type]}</option>`)}</select>
  <select name="cat" aria-label="Categoria"><option value="">Todas as categorias</option>${Object.entries(CATEGORY_LABELS).map(([key, label]) => html`<option value="${key}">${label}</option>`)}</select>
</div>
<div class="scroll"><table class="moves list" id="moves">
<thead><tr><th>Golpe</th><th>Tipo</th><th>Categoria</th><th>Poder</th><th>Precisão</th><th>PP</th><th class="hide-sm">Efeito</th></tr></thead>
<tbody>${catalog.moves.map((move) => html`<tr data-q="${move.displayName.toLowerCase()}" data-tipo="${move.type}" data-cat="${move.category}"><td><a href="/golpes/${move.name}">${move.displayName}</a></td><td>${typeBadge(move.type, true)}</td><td>${CATEGORY_LABELS[move.category]}</td><td class="num">${move.power > 1 ? move.power : "—"}</td><td class="num">${move.accuracy ? move.accuracy + "%" : "—"}</td><td class="num">${move.pp}</td><td class="hide-sm small">${catalog.t.moveDescription(move) ?? ""}</td></tr>`)}</tbody>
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
<p class="crumb"><a href="/golpes">Golpes</a></p>
<section class="mon-head plain">
  <div>
    <h1>${move.displayName}</h1>
    <p class="types">${typeBadge(move.type)} <span class="pill">${CATEGORY_LABELS[move.category]}</span></p>
    ${t.moveDescription(move) ? html`<blockquote>${t.moveDescription(move)}</blockquote>` : ""}
  </div>
</section>
<div class="grid2">
  <section class="card">
    <h2>Dados</h2>
    <dl class="facts">
      <dt>Poder</dt><dd>${move.power > 1 ? move.power : move.power === 1 ? "Variável" : "—"}</dd>
      <dt>Precisão</dt><dd>${move.accuracy ? move.accuracy + "%" : "Não erra"}</dd>
      <dt>PP</dt><dd>${move.pp} (máximo ${Math.floor(move.pp * 1.6)})</dd>
      <dt>Prioridade</dt><dd>${move.priority > 0 ? "+" + move.priority : move.priority}</dd>
      <dt>Alvo</dt><dd>${TARGET_LABELS[move.target] ?? move.target}</dd>
      <dt>Contato</dt><dd>${flags.join(" · ")}</dd>
      ${machine ? html`<dt>Item</dt><dd><a href="/itens/${machine}">${machine.toUpperCase()}</a></dd>` : ""}
    </dl>
  </section>
  <section class="card">
    <h2>Efeito</h2>
    <p>${t.moveEffect(move) ?? "Causa dano sem efeito extra."}</p>
    ${move.effectChance ? html`<p class="muted">Chance do efeito: ${move.effectChance}%</p>` : ""}
  </section>
</div>
<section class="card">
  <h2>Quem aprende</h2>
  ${learners.length ? groups.filter(([, list]) => list.length).map(([label, list]) => html`<h3>${label}</h3><div class="mini-grid">${list.map((learner) => html`<a class="mini" href="/pokedex/${learner.species.name}"><img src="${pokemonImg(learner.species, "icon")}" alt="" width="32" height="32" loading="lazy"><span>${learner.species.displayName}</span>${/^(Nv\.|Início)/.test(learner.how) ? html`<small>${learner.how}</small>` : ""}</a>`)}</div>`) : html`<p class="muted">Nenhum Pokémon aprende este golpe na Gen 3.</p>`}
</section>`,
  });
}

const POCKET_ORDER = ["items", "poke-balls", "key-items", "tm-hm", "berries"];

export function itemsPage(catalog: Catalog): string {
  return page({
    title: "Itens",
    active: "/itens",
    description: "Todos os itens da Gen 3 com descrição em português, preço e onde conseguir no SlideDex.",
    scripts: ["/static/list.js"],
    body: html`
<h1>Itens</h1>
<div class="filters" data-list="items">
  <input type="search" name="q" placeholder="Buscar item" aria-label="Buscar item">
  <select name="bolso" aria-label="Bolso"><option value="">Todos os bolsos</option>${POCKET_ORDER.map((pocket) => html`<option value="${pocket}">${POCKET_LABELS[pocket] ?? pocket}</option>`)}</select>
  <label class="check"><input type="checkbox" name="jogo"> Só os que dá para conseguir no jogo</label>
</div>
<div class="item-grid" id="items">
${[...catalog.items].sort((a, b) => POCKET_ORDER.indexOf(a.pocket) - POCKET_ORDER.indexOf(b.pocket) || a.id - b.id).map((item) => html`<a class="item-card" href="/itens/${item.name}" data-q="${item.displayName.toLowerCase()}" data-bolso="${item.pocket}" data-jogo="${catalog.itemSources.has(item.name) ? "1" : ""}">
  <img src="${itemImg(item)}" alt="" width="24" height="24" loading="lazy">
  <div><b>${item.displayName}</b><span class="small muted">${catalog.t.itemDescription(item) ?? ""}</span></div>
  ${item.price ? html`<span class="price">₽${number(item.price)}</span>` : ""}
</a>`)}
</div>
<p class="empty" hidden>Nenhum item encontrado.</p>`,
  });
}

export function itemPage(catalog: Catalog, item: ItemData): string {
  const move = catalog.machineMove.get(item.name);
  const moveData = move ? catalog.moveByName.get(move) : undefined;
  return page({
    title: item.displayName,
    active: "/itens",
    description: item.displayName + ": " + (catalog.t.itemDescription(item) ?? "item da Gen 3"),
    body: html`
<p class="crumb"><a href="/itens">Itens</a></p>
<section class="mon-head plain">
  <div class="item-art"><img src="${itemImg(item)}" alt="" width="72" height="72"></div>
  <div>
    <h1>${item.displayName}</h1>
    <p class="types"><span class="pill">${POCKET_LABELS[item.pocket] ?? item.pocket}</span></p>
    ${catalog.t.itemDescription(item) ? html`<blockquote>${catalog.t.itemDescription(item)}</blockquote>` : ""}
  </div>
</section>
<div class="grid2">
  <section class="card">
    <h2>Dados</h2>
    <dl class="facts">
      <dt>Preço</dt><dd>${item.price ? "₽" + number(item.price) : "Não está à venda"}</dd>
      <dt>Venda</dt><dd>${item.price ? "₽" + number(Math.floor(item.price / 2)) : "Não dá para vender"}</dd>
      ${moveData ? html`<dt>Ensina</dt><dd><a href="/golpes/${moveData.name}">${moveData.displayName}</a> ${typeBadge(moveData.type, true)}</dd>` : ""}
    </dl>
  </section>
  <section class="card">
    <h2>Onde conseguir no SlideDex</h2>
    ${sourceList(catalog.itemSources.get(item.name))}
  </section>
</div>`,
  });
}

const COMMANDS: [string, string, string, string][] = [
  ["cadastro", "", "iniciar, start", "Cria o seu treinador: menino ou menina e o relógio do jogo."],
  ["jogar", "", "jogo, mapa, play", "Abre o jogo no ponto onde você parou: o mapa, as pessoas e os lugares que estão na tela."],
  ["equipe", "[lider <número>]", "party, time", "Mostra a sua equipe (até 6) e troca o líder."],
  ["pokemon", "[página]", "p, lista", "Lista todos os seus Pokémon."],
  ["info", "[número|ultimo]", "i", "Mostra o resumo de um Pokémon seu."],
  ["mochila", "[itens|bolas|tm|berries|chave]", "bag, inventario", "Abre a mochila, separada em bolsos como no jogo."],
  ["usar", "<item> [posição 1-6]", "use", "Usa um item da mochila num Pokémon da equipe (fora de batalha)."],
  ["batalha", "", "b, battle", "Mostra de novo a sua batalha em andamento."],
  ["perfil", "[@usuário]", "treinador, card", "Mostra o seu cartão de treinador ou o de outra pessoa."],
  ["relogio", "", "hora, clock", "Mostra o relógio do jogo."],
  ["ajuda", "[comando]", "help, comandos", "Lista os comandos ou explica um deles."],
];

export function commandsPage(): string {
  return page({
    title: "Como jogar",
    active: "/comandos",
    description: "Como começar a jogar o SlideDex no Discord e a lista de comandos.",
    body: html`
<h1>Como jogar</h1>
<ol class="steps">
  <li><b>Crie o seu treinador.</b> Mande <code>.cadastro</code> num canal onde o SlideDex está, escolha menino ou menina e acerte o relógio do jogo.</li>
  <li><b>Abra o jogo.</b> Mande <code>.jogar</code>. Aparece a tela do jogo com a imagem do mapa e um menu com o que está na tela: pessoas para conversar, placas, portas e saídas.</li>
  <li><b>Ande pelo mapa.</b> Escolha um destino no menu e o personagem vai andando até lá. Nas rotas, a caminhada pode ser interrompida por um Pokémon selvagem no mato.</li>
  <li><b>Siga a história.</b> Desça a escada, tente sair de Pallet Town pela Route 1 e o Prof. Oak vai te levar ao laboratório para escolher o seu primeiro Pokémon.</li>
</ol>
<p>Dúvida sobre um lugar? Veja o <a href="/mapa">mapa</a> com o que cada pessoa fala e os Pokémon de cada rota.</p>
<h2>Comandos</h2>
<p class="muted">O prefixo é o ponto: <code>.jogar</code>, <code>.equipe</code> e assim por diante.</p>
<div class="commands">${COMMANDS.map(([name, usage, aliases, description]) => html`<div class="command"><code>.${name}${usage ? " " + usage : ""}</code><p>${description}</p><span class="small muted">Também: ${aliases.split(", ").map((alias) => "." + alias).join(", ")}</span></div>`)}</div>`,
  });
}

export function mapPage(views: MapView[]): string {
  const payload = {
    region: REGION,
    views: Object.fromEntries(views.map((view) => [view.id, { id: view.id, label: view.label, width: view.width, height: view.height, markers: view.markers, areas: view.areas }])),
  };
  return page({
    title: "Mapa",
    active: "/mapa",
    wide: true,
    description: "Mapa de Pallet Town até Viridian City no SlideDex: pessoas, placas, lojas e os Pokémon de cada rota.",
    scripts: ["/static/map.js"],
    body: html`
<div class="map-app">
  <div class="map-bar">
    <div class="crumbs" id="crumbs"></div>
    <select id="jump" aria-label="Ir para um lugar"></select>
    <div class="layers" id="layers">
      <label><input type="checkbox" data-kind="person" checked> Pessoas</label>
      <label><input type="checkbox" data-kind="sign" checked> Placas</label>
      <label><input type="checkbox" data-kind="door" checked> Portas</label>
      <label><input type="checkbox" data-kind="item" checked> Itens</label>
    </div>
    <div class="zoom"><button type="button" id="zoom-out" aria-label="Diminuir">−</button><button type="button" id="zoom-in" aria-label="Aumentar">+</button></div>
  </div>
  <div class="map-body">
    <div class="viewport" id="viewport"><div class="stage" id="stage"><img id="map-img" alt="" draggable="false"></div></div>
    <aside class="panel" id="panel"></aside>
  </div>
</div>
<script type="application/json" id="map-data">${raw(JSON.stringify(payload).replace(/</g, "\\u003c"))}</script>`,
  });
}

export function notFoundPage(): string {
  return page({ title: "Não encontrado", body: html`<h1>Página não encontrada</h1><p>Esse endereço não existe. Volte para o <a href="/">início</a>.</p>` });
}
