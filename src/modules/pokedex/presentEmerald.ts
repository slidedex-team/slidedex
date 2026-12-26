import { ActionRowBuilder, ButtonStyle, ContainerBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { heroOf, lookSuffix } from "../look/catalog.js";
import type { Container } from "../../core/container.js";
import { SPECIES_UNOWN } from "../../domain/pokemon/types.js";
import type { CampaignState } from "../campaign/state.js";
import { editionOf } from "../../domain/games.js";
import { withEdition } from "../campaign/edition.js";
import { loadWorld } from "../campaign/world.js";
import { EMERALD_DEX_TEXT, renderEmeraldDexScreen, type DexSearchField, type EmeraldDexMon, type EmeraldDexScreen } from "../hoenn-render/dex.js";
import { hoennMapScreen } from "../region-map-render/campaignMap.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { dexCategory, dexName, formatHeight, formatWeight, NATIONAL_DEX_COUNT, nationalCount, pokedexFlags, type AreaContext, type DexFlags, type DexRow } from "./dex.js";
import { EMERALD_DEX_ORDERS, EMERALD_DEX_SEARCH, emeraldDexNumber, emeraldDexRows, emeraldSpeciesAreas, HOENN_DEX_COUNT, hoennCount, searchEmeraldDex, type DexOption, type EmeraldDexMode } from "./emerald.js";
import { button, dexSprite, ownedLine, row, select, speciesDex, uniqueIds } from "./present.js";

/**
 * A Pokédex do Emerald nas mensagens: a lista, a ficha com ÁREA, GRITO e TAMANHO, e a busca (SELECT) com as abas BUSCAR
 * e TROCAR. Cada opção é a posição dela na lista do jogo, para caber no customId.
 */

type Field = Exclude<DexSearchField, "ok">;
const FIELDS: Field[] = ["mode", "order", "name", "color", "type1", "type2"];
const MODES: EmeraldDexMode[] = ["hoenn", "national"];

const OPTIONS: Record<Field, readonly DexOption<string | undefined>[]> = {
  mode: EMERALD_DEX_SEARCH.modes,
  order: EMERALD_DEX_SEARCH.orders,
  name: EMERALD_DEX_SEARCH.names,
  color: EMERALD_DEX_SEARCH.colors,
  type1: EMERALD_DEX_SEARCH.types,
  type2: EMERALD_DEX_SEARCH.types,
};

const FIELD_LABELS: Record<Field, string> = { name: "Nome", color: "Cor", type1: "Tipo 1", type2: "Tipo 2", order: "Ordem", mode: "Modo" };

/** O que a lista mostra; `results` é a lista dos resultados da busca, com a cor dela. */
export type DexFilter = Record<Field, number> & { results: boolean };

export type EmeraldDexView =
  | { screen: "list"; filter: DexFilter; cursor: number }
  | { screen: "entry" | "area" | "cry" | "size"; dex: number; filter: DexFilter }
  | { screen: "search"; tab: "search" | "shift"; field: Field; filter: DexFilter; back: DexFilter; backCursor: number };

/** EnableNationalPokedex deixa a Pokédex no modo NACIONAL. */
export const emeraldFilter = (flags: DexFlags): DexFilter => ({ results: false, mode: flags.national ? 1 : 0, order: 0, name: 0, color: 0, type1: 0, type2: 0 });

const PAGES = { entry: "e", area: "a", cry: "c", size: "t" } as const;
const TAB = "em";

const packFilter = (filter: DexFilter): string => (filter.results ? "1" : "0") + FIELDS.map((field) => filter[field].toString(36)).join("");

function unpackFilter(code: string | undefined, flags: DexFlags): DexFilter {
  if (!code || code.length !== FIELDS.length + 1) return emeraldFilter(flags);
  const filter = emeraldFilter(flags);
  filter.results = code[0] === "1";
  FIELDS.forEach((field, index) => {
    const value = Number.parseInt(code[index + 1]!, 36);
    filter[field] = value >= 0 && value < OPTIONS[field].length ? value : 0;
  });
  if (!flags.national) filter.mode = 0;
  return filter;
}

export function encodeEmeraldView(view: EmeraldDexView): (string | number)[] {
  switch (view.screen) {
    case "list":
      return [TAB, "l", packFilter(view.filter), view.cursor];
    case "search":
      return [TAB, "s", packFilter(view.filter), view.tab === "shift" ? 1 : 0, FIELDS.indexOf(view.field), packFilter(view.back), view.backCursor];
    default:
      return [TAB, PAGES[view.screen], packFilter(view.filter), view.dex];
  }
}

/** Os botões de uma mensagem de Kanto (o save mudou) abrem a lista. */
export function decodeEmeraldView(raw: string[], flags: DexFlags): EmeraldDexView {
  const args = raw.filter((arg) => !arg.startsWith("~"));
  const n = (index: number) => Math.max(0, Math.trunc(Number(args[index])) || 0);
  const filter = unpackFilter(args[0] === TAB ? args[2] : undefined, flags);
  if (args[0] !== TAB) return { screen: "list", filter, cursor: 0 };
  if (args[1] === "s") return { screen: "search", filter, tab: n(3) ? "shift" : "search", field: FIELDS[n(4)] ?? "name", back: unpackFilter(args[5], flags), backCursor: n(6) };
  const page = (Object.keys(PAGES) as (keyof typeof PAGES)[]).find((key) => PAGES[key] === args[1]);
  return page ? { screen: page, dex: n(3), filter } : { screen: "list", filter, cursor: n(3) };
}

export function emeraldDexSelection(kind: string, value: string, flags: DexFlags): EmeraldDexView {
  const [name, ...rest] = kind.split(":");
  const view = decodeEmeraldView(rest, flags);
  const n = Math.max(0, Math.trunc(Number(value)) || 0);
  if (name === "mon") return { screen: "entry", dex: n, filter: view.filter };
  if (name === "page") return { screen: "list", filter: view.filter, cursor: n };
  if (view.screen !== "search") return view;
  if (name === "field") return { ...view, field: FIELDS[n] ?? view.field };
  return { ...view, filter: { ...view.filter, [view.field]: Math.min(n, OPTIONS[view.field].length - 1) } };
}

function rowsOf(container: Container, filter: DexFilter, flags: DexFlags): DexRow[] {
  const species = (dex: number) => container.gameData.species(dex);
  const mode = MODES[filter.mode]!;
  const order = EMERALD_DEX_ORDERS[filter.order]!;
  if (!filter.results) return emeraldDexRows(mode, order, flags, species);
  const chosen = (field: Field) => OPTIONS[field][filter[field]]!.value;
  return searchEmeraldDex({ mode, order, letters: chosen("name"), color: chosen("color"), types: [chosen("type1"), chosen("type2")].filter((type) => type !== undefined) }, flags, species);
}

export async function emeraldDexCard(container: Container, userId: string, ownerName: string, asked: EmeraldDexView): Promise<V2Payload> {
  const flags = await pokedexFlags(container, userId);
  const species = (dex: number) => container.gameData.species(dex);
  const hoenn = { seen: hoennCount(flags.seen, species), owned: hoennCount(flags.caught, species) };
  const national = flags.national ? { seen: nationalCount(flags.seen), owned: nationalCount(flags.caught) } : undefined;
  const skin = { ...(national ? { national: true } : {}), ...(asked.screen !== "search" && asked.filter.results ? { results: true } : {}) };
  const numberOf = (dex: number, filter: DexFilter) => emeraldDexNumber(dex, MODES[filter.mode]!, species);
  const mon = (dex: number, filter: DexFilter): EmeraldDexMon => ({ number: numberOf(dex, filter), dex, name: dexName(species(dex)), caught: flags.caught.has(dex), pic: flags.seen.has(dex) ? dexSprite(container, flags, dex, "emerald").pic : undefined });

  const actions: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  let screen: EmeraldDexScreen;
  let footer: string | undefined;
  let view = asked;
  let rows = rowsOf(container, view.screen === "search" ? view.back : view.filter, flags);
  let notFound = false;
  // gText_NoMatchingPkmnWereFound: a busca sem resultado continua na tela dela
  if (view.screen === "list" && view.filter.results && !rows.length) {
    view = { screen: "search", tab: "search", field: "name", filter: view.filter, back: { ...emeraldFilter(flags), mode: view.filter.mode }, backCursor: 0 };
    rows = rowsOf(container, view.back, flags);
    notFound = true;
  }

  if (view.screen === "list") {
    const { filter } = view;
    const cursor = Math.max(0, Math.min(rows.length - 1, view.cursor));
    const at = (n: number): EmeraldDexView => ({ screen: "list", filter, cursor: Math.max(0, Math.min(rows.length - 1, n)) });
    const near = (index: number) => Math.abs(index - cursor) <= 5;
    screen = { ...skin, mode: "list", cursor, counts: { hoenn, ...(national ? { national } : {}) }, rows: rows.map((entry, index) => ({ ...(near(index) && entry.seen ? mon(entry.dex, filter) : { number: numberOf(entry.dex, filter), dex: entry.dex, name: "", caught: entry.caught }), seen: entry.seen })) };
    const label = (entry: DexRow) => (filter.order === 0 ? String(numberOf(entry.dex, filter)).padStart(3, "0") : (species(entry.dex)?.displayName ?? ""));
    const visible = rows.filter((entry, index) => near(index) && entry.seen);
    if (visible.length)
      actions.push(row(select(userId, "mon:" + encodeEmeraldView(view).join(":"), "Abrir um Pokémon desta parte da lista", visible.map((entry) => ({ label: "Nº " + String(numberOf(entry.dex, filter)).padStart(3, "0") + " " + (species(entry.dex)?.displayName ?? ""), value: String(entry.dex), description: entry.caught ? "Capturado" : "Visto" })))));
    if (rows.length > LIST_STEP) {
      const step = Math.max(LIST_STEP, Math.ceil(rows.length / 25));
      const starts = Array.from({ length: Math.ceil(rows.length / step) }, (_, index) => index * step);
      actions.push(row(select(userId, "page:" + encodeEmeraldView(view).join(":"), "Pular para…", starts.map((start) => ({ label: label(rows[start]!) + " a " + label(rows[Math.min(rows.length, start + step) - 1]!), value: String(start), default: cursor >= start && cursor < start + step })))));
    }
    const search = (tab: "search" | "shift"): EmeraldDexView => ({ screen: "search", tab, field: tab === "search" ? "name" : "order", filter: filter.results && tab === "search" ? filter : { ...emeraldFilter(flags), mode: filter.mode, order: filter.order }, back: filter, backCursor: cursor });
    actions.push(
      row(
        button(userId, "◀ Anteriores", encodeEmeraldView(at(cursor - LIST_STEP)), ButtonStyle.Secondary, cursor === 0),
        button(userId, "Próximos ▶", encodeEmeraldView(at(cursor + LIST_STEP)), ButtonStyle.Secondary, cursor >= rows.length - 1),
        button(userId, "Buscar", encodeEmeraldView(search("search")), ButtonStyle.Secondary, false, "🔍"),
        filter.results ? button(userId, "Lista completa", encodeEmeraldView({ screen: "list", filter: { ...emeraldFilter(flags), mode: filter.mode }, cursor: 0 }), ButtonStyle.Secondary, false, "📋") : button(userId, "Trocar a lista", encodeEmeraldView(search("shift")), ButtonStyle.Secondary, false, "🔀"),
      ),
    );
  } else if (view.screen === "search") {
    const current = view;
    const { tab, field, filter } = current;
    const fields = (["name", "color", "type1", "type2", "order", "mode"] as const).filter((name) => (tab === "search" || name === "order" || name === "mode") && (name !== "mode" || national));
    const values = Object.fromEntries(FIELDS.map((name) => [name, OPTIONS[name][filter[name]]!.title])) as Record<Field, string>;
    const option = OPTIONS[field][filter[field]]!;
    screen = { ...skin, mode: "search", tab, field, values, description: notFound ? EMERALD_DEX_SEARCH.notFound : option.description || EMERALD_DEX_SEARCH.fields[field], options: { titles: OPTIONS[field].map(({ title }) => title), cursor: filter[field] } };
    const state = encodeEmeraldView(current).join(":");
    actions.push(
      row(select(userId, "field:" + state, "O que escolher", fields.map((name) => ({ label: FIELD_LABELS[name], value: String(FIELDS.indexOf(name)), description: EMERALD_DEX_SEARCH.fields[name].replace("\n", " "), default: name === field })))),
      row(select(userId, "option:" + state, FIELD_LABELS[field], OPTIONS[field].map(({ title }, index) => ({ label: title, value: String(index), default: index === filter[field] })))),
      row(
        tab === "search"
          ? button(userId, "Fazer a busca", encodeEmeraldView({ screen: "list", filter: { ...filter, results: true }, cursor: 0 }), ButtonStyle.Success, false, "🔍")
          : button(userId, "Trocar a lista", encodeEmeraldView({ screen: "list", filter: { ...filter, results: false }, cursor: 0 }), ButtonStyle.Success, false, "🔀"),
        button(userId, "Voltar à lista", encodeEmeraldView({ screen: "list", filter: current.back, cursor: current.backCursor }), ButtonStyle.Secondary, false, "📋"),
      ),
    );
  } else {
    const { dex, filter } = view;
    const info = species(dex);
    const caught = flags.caught.has(dex);
    const page = (name: keyof typeof PAGES, target = dex) => encodeEmeraldView({ screen: name, dex: target, filter });
    const [campaign, trainer] = await Promise.all([container.campaigns?.get(userId), container.trainers?.find(userId)]);
    const gender = trainer?.gender === "female" ? "female" : "male";
    if (view.screen === "area") screen = { ...skin, ...areaOf(container, campaign?.state, gender, dex) };
    else if (view.screen === "cry") screen = { ...skin, mode: "cry", mon: mon(dex, filter) };
    else if (view.screen === "size" && caught) screen = { ...skin, mode: "size", mon: mon(dex, filter), player: { name: ownerName.toLocaleUpperCase("pt-BR"), pic: "assets/battle/emerald/trainers/front/" + heroOf(gender === "female") + ".png" + lookSuffix(gender === "female", campaign?.state.look) } };
    else screen = { ...skin, mode: "entry", mon: { ...mon(dex, filter), category: dexCategory(info ? container.text.genus(info) : "", caught), height: formatHeight(info?.heightDm, caught), weight: formatWeight(info?.weightHg, caught), ...(info && caught ? { flavor: container.text.speciesFlavor(info, "hoenn", editionOf(campaign?.state ?? { region: "hoenn" })) ?? "" } : {}) } };

    if (view.screen === "entry") {
      const seen = rows.filter((entry) => entry.seen).map((entry) => entry.dex);
      const at = seen.indexOf(dex);
      const go = (index: number) => (at >= 0 && seen[index] !== undefined ? page("entry", seen[index]) : ["noop"]);
      actions.push(
        row(
          button(userId, "◀ Anterior", go(at - 1), ButtonStyle.Secondary, at <= 0),
          button(userId, "Próximo ▶", go(at + 1), ButtonStyle.Secondary, at < 0 || at >= seen.length - 1),
          button(userId, "Lista", encodeEmeraldView({ screen: "list", filter, cursor: Math.max(0, rows.findIndex((entry) => entry.dex === dex)) }), ButtonStyle.Secondary, false, "📋"),
        ),
      );
      footer = await ownedLine(container, userId, dex);
    } else if (view.screen === "cry") actions.push(row(button(userId, "Ouvir o grito", ["cry", dex], ButtonStyle.Success, false, "🔊")));
    const shown = view.screen;
    const tab = (name: keyof typeof PAGES, label: string, emoji: string, off = false) => button(userId, label, page(name), shown === name ? ButtonStyle.Primary : ButtonStyle.Secondary, shown === name || off, emoji);
    actions.push(row(tab("entry", "Ficha", "📄"), tab("area", "Área", "🗺️"), tab("cry", "Grito", "🔊"), tab("size", "Tamanho", "📊", !caught)));
  }

  const image = attachment(await renderEmeraldDexScreen(screen), "pokedex.png");
  const counts = "-# Vistos: **" + hoenn.seen + "** · Capturados: **" + hoenn.owned + "** de " + HOENN_DEX_COUNT + (national ? " · Nacional: **" + national.seen + "** vistos, **" + national.owned + "** de " + NATIONAL_DEX_COUNT : "");
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### 📕 Pokédex de " + ownerName, counts)).addMediaGalleryComponents(gallery({ url: image.url, description: "Pokédex" }));
  if (footer) card.addTextDisplayComponents(text(footer));
  uniqueIds(actions);
  for (const action of actions) card.addActionRowComponents(action);
  return v2(card, [image.file]);
}

/** De uma parte da lista para a outra: a tela mostra o do cursor, cinco para cima e cinco para baixo. */
const LIST_STEP = 10;

function areaOf(container: Container, state: CampaignState | undefined, gender: "male" | "female", dex: number): Extract<EmeraldDexScreen, { mode: "area" }> {
  const areas = emeraldSpeciesAreas(dex, {
    flags: state?.flags ?? [],
    roamer: state?.roamer ? { species: state.roamer.pokemon.species, active: state.roamer.active, map: state.roamer.map } : undefined,
    maps: withEdition(loadWorld("hoenn"), editionOf(state ?? { region: "hoenn" })).maps as unknown as AreaContext["maps"],
    dexOf: speciesDex(container),
  });
  const player = state && hoennMapScreen(state, gender, "wall").player;
  return { mode: "area", ...areas, ...(player ? { player: { ...player, gender } } : {}) };
}
