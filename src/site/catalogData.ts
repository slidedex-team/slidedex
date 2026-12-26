import { EDITIONS, editionsOf, REGIONS, type EditionId, type RegionId } from "../domain/games.js";
import type { EvolutionData, ItemData, MoveData, SpeciesData } from "../domain/gamedata.js";
import { STAT_KEYS } from "../domain/stats.js";
import { baseStatsOf } from "../domain/pokemon/stats.js";
import { POKEMON_TYPES, type PokemonType } from "../domain/types.js";
import { CATEGORY_LABELS, EGG_GROUP_LABELS, genderLabel, GROWTH_LABELS, POCKET_LABELS, STAT_LABELS, TYPE_COLORS, TYPE_LABELS } from "../modules/presentation/labels.js";
import { isPostGame } from "../modules/region/postGame.js";
import type { Catalog, Source } from "./catalog.js";
import type { IconName } from "./icons.js";

/**
 * Os dados da central de consulta (Pokédex, golpes e itens) como o navegador recebe: as listas e o detalhe de cada um,
 * já com os nomes em português. Quem desenha é o React (src/site/client/pages).
 */

/**
 * Muda quando uma imagem que já deu 404 passa a existir: o Cloudflare da Square guarda até o 404 por 31 dias, então a
 * correção só chega com outro endereço. O navegador recebe o número na casca de cada página.
 */
export const IMAGE_VERSION = "2";

/** Os ícones de tipo do bot (emojis do app no Discord); o catálogo preenche ao carregar. */
export const TYPE_ICONS: Partial<Record<PokemonType, string>> = {};

export const TYPES = POKEMON_TYPES.filter((type) => type !== "mystery");
export const typeColor = (type: PokemonType) => "#" + TYPE_COLORS[type].toString(16).padStart(6, "0");

/** Os tipos para o navegador: o nome, a cor e o emoji do bot (quando tem). */
export const typeTable = () => Object.fromEntries(TYPES.map((type) => [type, { nome: TYPE_LABELS[type], cor: typeColor(type), ...(TYPE_ICONS[type] ? { icone: TYPE_ICONS[type] } : {}) }]));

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

function sourceIcon(source: Source): IconName {
  if (source.detail.startsWith("À venda")) return "store";
  if (source.detail.startsWith("Ganho")) return "gift";
  if (source.detail.startsWith("No mato")) return "sprout";
  if (source.detail.startsWith("Na caverna")) return "footprints";
  if (source.detail.startsWith("Na água")) return "waves";
  if (source.detail.startsWith("Pescando")) return "fish";
  if (source.detail.startsWith("Quebrando rochas")) return "mountain";
  if (source.detail.startsWith("Presente")) return "gift";
  if (source.detail.startsWith("Comprado")) return "store";
  if (source.detail.startsWith("Prêmio do Game Corner")) return "coins";
  if (source.detail.startsWith("Ovo")) return "egg";
  if (source.detail.startsWith("Encontro único")) return "sparkles";
  if (source.detail.startsWith("Troca")) return "arrow-left-right";
  if (source.detail.startsWith("Vagando")) return "route";
  return "map-pin";
}

/** Onde conseguir (um Pokémon ou um item): o lugar, o mapa para o link e como. */
const sources = (list: Source[] | undefined) => (list ?? []).map((source) => ({ lugar: source.label, mapa: source.map, como: source.detail, icone: sourceIcon(source) }));

/** O resumo de um golpe numa linha de tabela. */
export function moveRow(move: MoveData) {
  return { slug: move.name, nome: move.displayName, tipo: move.type, categoria: CATEGORY_LABELS[move.category], poder: move.power > 1 ? move.power : null, precisao: move.accuracy || null, pp: move.pp };
}

const ref = (species: SpeciesData) => ({ slug: species.name, nome: species.displayName, numero: species.dex });

/**
 * Evoluções que nunca acontecem no FireRed: GetEvolutionTargetSpecies (src/pokemon.c do pokefirered) deixa as de dia e de
 * noite comentadas, porque o jogo não tem relógio, e a Beleza só sobe com os Pokéblocks do Ruby, Sapphire e Emerald.
 */
const NOT_IN_FIRERED = {
  clock: " (não acontece no FireRed, que não tem relógio)",
  beauty: " (não acontece no FireRed, que não tem como aumentar a Beleza)",
};

function evolutionLabel(catalog: Catalog, evolution: EvolutionData): string {
  const missing = (reason: string) => (catalog.game === "firered-leafgreen" ? reason : "");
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
      return "Amizade alta, de dia" + missing(NOT_IN_FIRERED.clock);
    case "friendship-night":
      return "Amizade alta, de noite" + missing(NOT_IN_FIRERED.clock);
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
      // CreateShedinja (evolution_scene.c:553): só a vaga na equipe; a Poké Ball só passa a ser exigida na Gen 4
      return level + ", com vaga na equipe";
    case "beauty":
      return "Beleza alta" + missing(NOT_IN_FIRERED.beauty);
    default:
      return evolution.method;
  }
}

export interface EvolutionNode {
  slug: string;
  nome: string;
  proximas: { como: string; para: EvolutionNode }[];
}

function evolutionTree(catalog: Catalog, species: SpeciesData): EvolutionNode | null {
  let root = species.dex;
  for (let guard = 0; guard < 5; guard++) {
    const from = catalog.data.evolutionsTo(root)[0];
    if (!from) break;
    root = from.from;
  }
  if (!catalog.data.evolutionsFrom(root).length) return null;
  const node = (dex: number): EvolutionNode | null => {
    const entry = catalog.data.species(dex);
    if (!entry) return null;
    const proximas = catalog.data.evolutionsFrom(dex).flatMap((evolution) => {
      const next = node(evolution.to);
      return next ? [{ como: evolutionLabel(catalog, evolution), para: next }] : [];
    });
    return { slug: entry.name, nome: entry.displayName, proximas };
  };
  return node(root);
}

/** A Pokédex: os 386 com o que a lista filtra (nome, número, tipos e se dá para pegar no jogo). */
export function pokedexList(catalog: Catalog) {
  return catalog.species.map((species) => ({ ...ref(species), tipos: species.types, ...(catalog.versionSources.has(species.dex) ? { jogo: true as const } : {}) }));
}

/** O resumo da gaveta (a Pokédex abre sem sair da lista). */
export function pokemonSummary(catalog: Catalog, species: SpeciesData, edition?: EditionId) {
  const { t } = catalog;
  return {
    nome: species.displayName,
    slug: species.name,
    numero: species.dex,
    especie: t.genus(species),
    tipos: species.types.map((type) => ({ id: type, nome: TYPE_LABELS[type], cor: typeColor(type) })),
    texto: t.speciesFlavor(species, edition ? EDITIONS[edition].region : "kanto", edition) ?? "",
    atributos: STAT_KEYS.map((key) => ({ nome: STAT_LABELS[key], valor: baseStatsOf(species)[key] })),
    onde: (catalog.versionSources.get(species.dex) ?? []).slice(0, 8).map((source) => ({ lugar: source.label, mapa: source.map, como: source.detail })),
  };
}

/** Os textos da Pokédex de uma região, cada um com as versões que o mostram; igual em todas, um só, o da região. */
function flavorTexts({ t }: Catalog, species: SpeciesData, region: RegionId) {
  const editions = editionsOf(region);
  const shown = new Map<string, EditionId[]>();
  for (const edition of editions) {
    const texto = t.speciesFlavor(species, region, edition);
    if (texto) shown.set(texto, [...(shown.get(texto) ?? []), edition]);
  }
  return [...shown].map(([texto, same]) => ({ texto, fonte: "Pokédex " + (same.length === editions.length ? "de " + REGIONS[region].label : same.map((id) => "do " + EDITIONS[id].label).join(" e ")) }));
}

/** A página de um Pokémon: atributos, dados, habilidades, fraquezas, onde encontrar, evoluções e golpes. */
export function pokemonDetail(catalog: Catalog, species: SpeciesData) {
  const { t } = catalog;
  const prev = catalog.data.species(species.dex - 1);
  const next = catalog.data.species(species.dex + 1);
  const learnset = catalog.learnset(species);
  const machineOf = new Map([...catalog.machineMove].map(([item, move]) => [move, item]));
  const kanto = flavorTexts(catalog, species, "kanto");
  const hoenn = flavorTexts(catalog, species, "hoenn").filter(({ texto }) => !kanto.some((entry) => entry.texto === texto));
  const held = species.heldItems[catalog.game];
  // SetWildMonHeldItem (pokemon.c:6038): com o mesmo item nas duas vagas, o selvagem sempre está segurando
  const heldChances: [string, string | null | undefined][] = held?.common && held.common === held.rare ? [["Sempre (100%)", held.common]] : [["Comum (50%)", held?.common], ["Raro (5%)", held?.rare]];
  const heldList = heldChances
    .filter((entry): entry is [string, string] => Boolean(entry[1])).map(([chance, name]) => ({ slug: name, nome: catalog.itemByName.get(name)?.displayName ?? name, chance }));
  const ev = STAT_KEYS.filter((key) => species.evYield[key] > 0).map((key) => species.evYield[key] + " " + STAT_LABELS[key]);
  const row = (name: string) => {
    const move = catalog.moveByName.get(name);
    return move ? moveRow(move) : { slug: name, nome: name, tipo: null, categoria: "", poder: null, precisao: null, pp: null };
  };
  const groups: [number, string][] = [[4, "4×"], [2, "2×"], [0.5, "½×"], [0.25, "¼×"], [0, "0×"]];
  const facts: [string, string][] = [
    ["Altura", (species.heightDm / 10).toLocaleString("pt-BR") + " m"],
    ["Peso", (species.weightHg / 10).toLocaleString("pt-BR") + " kg"],
    ["Gênero", genderLabel(species.genderRate)],
    ["Captura", species.catchRate + " de 255"],
    ["Experiência base", String(species.expYield)],
    ["Crescimento", GROWTH_LABELS[species.growthRate] ?? species.growthRate],
    ["Amizade inicial", String(species.baseFriendship)],
    ["Grupos de ovo", species.eggGroups.map((group) => EGG_GROUP_LABELS[group] ?? group).join(", ")],
    // TryProduceOrHatchEgg (daycare.c:1157): o contador de 8 bits tira um ciclo a cada 256 passos e o ovo choca no ciclo
    // seguinte ao que chegou a 0; o primeiro ciclo pode vir logo no passo seguinte, porque o contador é um só
    ["Eclosão", (species.eggCycles * 256 + 1).toLocaleString("pt-BR") + " a " + ((species.eggCycles + 1) * 256).toLocaleString("pt-BR") + " passos"],
    ["EVs ao derrotar", ev.join(", ") || "–"],
  ];
  return {
    ...ref(species),
    kanto: species.pokedex.kanto ?? null,
    especie: t.genus(species),
    tipos: species.types,
    textos: [...kanto, ...hoenn],
    atributos: STAT_KEYS.map((key) => ({ nome: STAT_LABELS[key], valor: baseStatsOf(species)[key] })),
    dados: facts.map(([nome, valor]) => ({ nome, valor })),
    itens: heldList,
    habilidades: species.abilities.map((name) => {
      const ability = catalog.abilityByName.get(name);
      return { nome: ability?.displayName ?? name, texto: (ability && t.abilityDescription(ability)) ?? "" };
    }),
    fraquezas: groups.map(([value, label]) => ({ vezes: label, tipos: TYPES.filter((type) => catalog.data.effectiveness(type, species.types) === value) })).filter((entry) => entry.tipos.length),
    onde: (catalog.versionSources.get(species.dex) ?? []).map((source) => ({ ...sources([source])[0]!, ...(isPostGame(source.map, catalog.world.region) || source.detail.startsWith("Vagando") ? { depois: true as const } : {}) })),
    evolucao: evolutionTree(catalog, species),
    golpes: learnset
      ? {
          nivel: learnset.levelUp.map((entry) => ({ quando: entry.level <= 1 ? "Início" : String(entry.level), golpe: row(entry.move) })),
          maquina: learnset.machine
            .map((move) => ({ move, item: machineOf.get(move) ?? "" }))
            .sort((a, b) => (a.item.startsWith("hm") ? 1 : 0) - (b.item.startsWith("hm") ? 1 : 0) || a.item.localeCompare(b.item))
            .map(({ move, item }) => ({ item: item || null, golpe: row(move) })),
          tutor: learnset.tutor.map(row),
          ovo: learnset.egg.map(row),
        }
      : null,
    anterior: prev ? ref(prev) : null,
    proximo: next ? ref(next) : null,
  };
}

/** Os golpes: a tabela com o efeito curto. */
export function movesList(catalog: Catalog) {
  return {
    golpes: catalog.moves.map((move) => ({ ...moveRow(move), categoriaId: move.category, efeito: catalog.t.moveDescription(move) ?? "" })),
    categorias: Object.entries(CATEGORY_LABELS).map(([id, nome]) => ({ id, nome })),
  };
}

export function moveDetail(catalog: Catalog, move: MoveData) {
  const { t } = catalog;
  const learners = catalog.learners.get(move.name) ?? [];
  const machine = [...catalog.machineMove].find(([, name]) => name === move.name)?.[0];
  const group = (test: (how: string) => boolean) => learners.filter((learner) => test(learner.how));
  const byLevel = (how: string) => /^(Nv\.|Início)/.test(how);
  const groups: [string, typeof learners][] = [
    ["Por nível", group(byLevel)],
    [machine ? "Com " + machine.toUpperCase() : "Com TM ou HM", group((how) => /^(TM|HM)/.test(how))],
    ["Com tutor", group((how) => how === "Tutor")],
    ["Por ovo", group((how) => how === "Ovo")],
  ];
  const facts: [string, string][] = [
    ["Poder", move.power > 1 ? String(move.power) : move.power === 1 ? "Variável" : "–"],
    ["Precisão", move.accuracy ? move.accuracy + "%" : "Não erra"],
    ["PP", move.pp + " (máximo " + Math.floor(move.pp * 1.6) + ")"],
    ["Prioridade", move.priority > 0 ? "+" + move.priority : String(move.priority)],
    ["Alvo", TARGET_LABELS[move.target] ?? move.target],
    ["Contato", [move.flags.includes("MAKES_CONTACT") ? "Faz contato" : "Não faz contato", move.flags.includes("PROTECT_AFFECTED") ? "Bloqueado por Protect" : "Passa por Protect"].join(" · ")],
  ];
  return {
    ...moveRow(move),
    descricao: t.moveDescription(move) ?? "",
    efeito: t.moveEffect(move) ?? "Causa dano sem efeito extra.",
    chance: move.effectChance || null,
    dados: facts.map(([nome, valor]) => ({ nome, valor })),
    maquina: machine ?? null,
    aprendem: groups.filter(([, list]) => list.length).map(([titulo, list]) => ({ titulo, pokemon: list.map((learner) => ({ slug: learner.species.name, nome: learner.species.displayName, ...(byLevel(learner.how) ? { como: learner.how } : {}) })) })),
  };
}

function itemMove(catalog: Catalog, item: ItemData): MoveData | undefined {
  const move = catalog.machineMove.get(item.name);
  return move ? catalog.moveByName.get(move) : undefined;
}

const itemRef = (catalog: Catalog, item: ItemData) => {
  const move = itemMove(catalog, item);
  return { slug: item.name, nome: item.displayName, ...(move ? { golpe: { slug: move.name, nome: move.displayName, tipo: move.type } } : {}) };
};

/** Algum Poké Mart do jogo vende (pokemart nos scripts dos mapas). */
const soldInMart = (catalog: Catalog, item: ItemData) => [...catalog.martItems.values()].some((list) => list.includes(item));

/** Os itens pelos bolsos da mochila. */
export function itemsList(catalog: Catalog) {
  const sorted = [...catalog.items].sort((a, b) => POCKET_ORDER.indexOf(a.pocket) - POCKET_ORDER.indexOf(b.pocket) || a.id - b.id);
  return {
    total: catalog.items.length,
    bolsos: POCKET_ORDER.map((pocket) => ({
      id: pocket,
      nome: POCKET_LABELS[pocket] ?? pocket,
      icone: POCKET_ICONS[pocket] ?? "package",
      itens: sorted.filter((item) => item.pocket === pocket).map((item) => ({ ...itemRef(catalog, item), texto: catalog.t.itemDescription(item) ?? "", preco: soldInMart(catalog, item) ? item.price || null : null, ...(catalog.itemSources.has(item.name) ? { jogo: true as const } : {}) })),
    })).filter((pocket) => pocket.itens.length),
  };
}

export function itemDetail(catalog: Catalog, item: ItemData) {
  const move = itemMove(catalog, item);
  const usable = ["items", "berries", "poke-balls"].includes(item.pocket);
  const similar = catalog.items
    .filter((other) => other.category === item.category && other.name !== item.name && other.pocket === item.pocket)
    .sort((a, b) => Math.abs(a.id - item.id) - Math.abs(b.id - item.id))
    .slice(0, 12)
    .sort((a, b) => a.id - b.id);
  const money = (value: number) => "₽" + value.toLocaleString("pt-BR");
  const tiles: { icone: IconName; nome: string; valor: string; apagado: boolean }[] = [
    // o jogo só mostra o preço no Poké Mart (BuyMenu) e a metade ao vender (SellItem): sem loja, sobra a venda
    { icone: "coins", nome: "Preço na loja", valor: !item.price ? "Não está à venda" : soldInMart(catalog, item) ? money(item.price) : "Nenhuma loja vende", apagado: !item.price || !soldInMart(catalog, item) },
    { icone: "hand-coins", nome: "Vende por", valor: item.price ? money(Math.floor(item.price / 2)) : "Não dá para vender", apagado: !item.price },
  ];
  if (usable) tiles.push({ icone: "swords", nome: "Em batalha", valor: item.pocket === "poke-balls" ? "Serve para capturar" : item.battleUsage ? "Pode ser usado" : "Não pode ser usado", apagado: !item.battleUsage && item.pocket !== "poke-balls" });
  if (usable && item.pocket !== "poke-balls") tiles.push({ icone: "hand", nome: "Segurando", valor: item.holdEffect ? "Tem efeito" : "Sem efeito", apagado: !item.holdEffect });
  return {
    ...itemRef(catalog, item),
    texto: catalog.t.itemDescription(item) ?? "",
    bolso: { id: item.pocket, nome: POCKET_LABELS[item.pocket] ?? item.pocket, icone: POCKET_ICONS[item.pocket] ?? "package" },
    categoria: item.category ? (ITEM_CATEGORY_LABELS[item.category] ?? null) : null,
    quadros: tiles,
    golpeInfo: move ? { ...moveRow(move), texto: catalog.t.moveDescription(move) ?? "" } : null,
    onde: sources(catalog.itemSources.get(item.name)),
    parecidos: similar.map((other) => itemRef(catalog, other)),
  };
}
