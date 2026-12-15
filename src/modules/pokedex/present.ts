import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { DEX_ROWS, dexListTop, renderDexScreen, type DexMenuItem, type DexScreen } from "../pokedex-render/index.js";
import { attachment, COLORS, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { DEX_ORDERS, dexCategory, dexData, dexLimit, dexName, formatHeight, formatWeight, habitatPages, kantoCount, KANTO_DEX_COUNT, nationalCount, NATIONAL_DEX_COUNT, orderedRows, pokedexFlags, type DexFlags, type DexOrder, type DexRow } from "./dex.js";

export const DEX_PREFIX = "dex";

export type DexBack = { screen: "list"; order: DexOrder; cursor: number } | { screen: "habitat"; habitat: number; page: number; slot: number };
export type DexView = { screen: "menu"; cursor: number } | DexBack | { screen: "entry"; dex: number; from: DexBack | null } | { screen: "closed" };

type MenuAction = { kind: "order"; order: DexOrder } | { kind: "habitat"; habitat: number } | { kind: "close" };
interface MenuEntry extends DexMenuItem {
  action?: MenuAction;
}

const HABITAT_LABELS: Record<string, { menu: string; title: string }> = {
  grassland: { menu: "Campos", title: "POKéMON dos campos" },
  forest: { menu: "Florestas", title: "POKéMON das florestas" },
  "waters-edge": { menu: "Beira d'água", title: "POKéMON da beira d'água" },
  sea: { menu: "Mar", title: "POKéMON do mar" },
  cave: { menu: "Cavernas", title: "POKéMON das cavernas" },
  mountain: { menu: "Montanhas", title: "POKéMON das montanhas" },
  "rough-terrain": { menu: "Terreno acidentado", title: "POKéMON de terreno acidentado" },
  urban: { menu: "Cidades", title: "POKéMON das cidades" },
  rare: { menu: "Raros", title: "POKéMON raros" },
};

const ORDER_LABELS: Record<DexOrder, { menu: string; icon: string }> = {
  numerical: { menu: "ORDEM NUMÉRICA", icon: "numerical" },
  atoz: { menu: "ORDEM DE A A Z", icon: "abc" },
  type: { menu: "ORDEM POR TIPO", icon: "type" },
  lightest: { menu: "MAIS LEVES", icon: "lightest" },
  smallest: { menu: "MENORES", icon: "smallest" },
  national: { menu: "NUMÉRICA: NACIONAL", icon: "numerical" },
};

export const DEX_TEXT = {
  title: "ÍNDICE DA POKéDEX",
  list: "LISTA DE POKéMON",
  seen: "Vistos:",
  owned: "Pegos:",
  kanto: "KANTO",
  national: "NACIONAL",
  numericalKanto: "NUMÉRICA: KANTO",
  height: "ALT.",
  weight: "PESO",
  page: (page: number, pages: number) => "PÁG. " + page + "/" + pages,
  controls: {
    menu: "{UPDOWN}ESCOLHER {A}OK",
    list: "{UPDOWN}ESCOLHER {A}OK {B}VOLTAR",
    habitat: "{LEFTRIGHT}ESCOLHER/VIRAR PÁG. {A}VER {B}VOLTAR",
    entry: "{UPDOWN}ANTERIOR/PRÓXIMO {B}VOLTAR",
  },
} as const;

/** sListMenuItems_KantoDexModeSelect (ou NatDexModeSelect, com as duas ordens numéricas): cabeçalhos em vermelho, habitats sem nada visto apagados. */
export function dexMenu(flags: DexFlags): MenuEntry[] {
  const habitats = dexData().habitats.map((habitat, index): MenuEntry => {
    const label = HABITAT_LABELS[habitat.key]?.menu ?? habitat.key;
    return { label, icon: habitat.key, locked: habitatPages(index, flags).length === 0, action: { kind: "habitat", habitat: index } };
  });
  const order = (key: DexOrder): MenuEntry => ({ label: ORDER_LABELS[key].menu, icon: ORDER_LABELS[key].icon, action: { kind: "order", order: key } });
  return [
    { label: "LISTA DE POKéMON", header: true },
    ...(flags.national ? [{ ...order("numerical"), label: DEX_TEXT.numericalKanto }, order("national")] : [order("numerical")]),
    { label: "HABITATS DOS POKéMON", header: true },
    ...habitats,
    { label: "BUSCA", header: true },
    order("atoz"),
    order("type"),
    order("lightest"),
    order("smallest"),
    { label: "OUTROS", header: true },
    { label: "FECHAR POKéDEX", icon: "cancel", action: { kind: "close" } },
  ];
}

/** O próximo item que dá para escolher (ListMenu pula os cabeçalhos e não dá a volta). */
export function menuStep(items: MenuEntry[], cursor: number, step: number): number {
  let at = cursor + step;
  while (at >= 0 && at < items.length && items[at]!.header) at += step;
  return at >= 0 && at < items.length ? at : cursor;
}

export function encodeView(view: DexView): (string | number)[] {
  switch (view.screen) {
    case "menu":
      return ["m", view.cursor];
    case "list":
      return ["l", DEX_ORDERS.indexOf(view.order), view.cursor];
    case "habitat":
      return ["h", view.habitat, view.page, view.slot];
    case "entry":
      return ["e", view.dex, ...(view.from ? encodeView(view.from) : [])];
    case "closed":
      return ["x"];
  }
}

export function decodeView(raw: string[]): DexView {
  const args = raw.filter((arg) => !arg.startsWith("~"));
  const n = (i: number) => Math.trunc(Number(args[i])) || 0;
  switch (args[0]) {
    case "l":
      return { screen: "list", order: DEX_ORDERS[n(1)] ?? "numerical", cursor: Math.max(0, n(2)) };
    case "h":
      return { screen: "habitat", habitat: n(1), page: n(2), slot: n(3) };
    case "e": {
      const from = args.length > 2 ? decodeView(args.slice(2)) : null;
      return { screen: "entry", dex: n(1), from: from && (from.screen === "list" || from.screen === "habitat") ? from : null };
    }
    case "x":
      return { screen: "closed" };
    default:
      return { screen: "menu", cursor: Math.max(1, n(1)) };
  }
}

function button(userId: string, label: string, view: DexView | (string | number)[], style = ButtonStyle.Secondary, disabled = false, emoji?: string): ButtonBuilder {
  const args = Array.isArray(view) ? view : encodeView(view);
  const built = new ButtonBuilder().setCustomId(customId(DEX_PREFIX, userId, ...args)).setLabel(label).setStyle(style).setDisabled(disabled);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...items: (ButtonBuilder | StringSelectMenuBuilder)[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...items);
}

function select(userId: string, kind: string, placeholder: string, options: { label: string; value: string; description?: string; default?: boolean }[]): StringSelectMenuBuilder {
  return new StringSelectMenuBuilder()
    .setCustomId(customId(DEX_PREFIX, userId, "s", kind))
    .setPlaceholder(placeholder)
    .addOptions(options.slice(0, 25).map((option) => ({ ...option, label: option.label.slice(0, 100) })));
}

function picPath(container: Container, dex: number): string | undefined {
  const ref = container.sprites.find(String(dex));
  return ref ? container.sprites.resolve(ref, { facing: "front", shiny: false, gender: "male", animated: false, versionGroup: "firered-leafgreen" })?.path : undefined;
}

/** A sequência de Pokémon da página de origem: os vistos da lista ou os de todas as páginas do habitat. */
function sequence(container: Container, flags: DexFlags, from: DexBack | null): number[] {
  if (!from) return Array.from({ length: dexLimit(flags) }, (_, i) => i + 1).filter((dex) => flags.seen.has(dex));
  if (from.screen === "list") return orderedRows(from.order, flags, (dex) => container.gameData.species(dex)).filter((entry) => entry.seen).map((entry) => entry.dex);
  return habitatPages(from.habitat, flags).flatMap((page) => page.mons);
}

/** Volta para a lista ou o habitat com o cursor no Pokémon que estava aberto. */
function backTo(container: Container, flags: DexFlags, from: DexBack, dex: number): DexBack {
  if (from.screen === "list") {
    const rows = orderedRows(from.order, flags, (n) => container.gameData.species(n));
    const at = rows.findIndex((entry) => entry.dex === dex);
    return { ...from, cursor: at >= 0 ? at : from.cursor };
  }
  const page = habitatPages(from.habitat, flags).find((entry) => entry.mons.includes(dex));
  return page ? { ...from, page: page.index, slot: page.mons.indexOf(dex) } : from;
}

/** A Pokédex do jogador na tela do jogo, com setas e select em cada tela. */
export async function pokedexCard(container: Container, userId: string, ownerName: string, view: DexView): Promise<V2Payload> {
  const flags = await pokedexFlags(container, userId);
  const seen = kantoCount(flags.seen);
  const owned = kantoCount(flags.caught);
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const national = flags.national ? { seen: nationalCount(flags.seen), owned: nationalCount(flags.caught) } : undefined;
  const counts = "-# Vistos: **" + seen + "** · Capturados: **" + owned + "** de " + KANTO_DEX_COUNT + (national ? " · Nacional: **" + national.seen + "** vistos, **" + national.owned + "** de " + NATIONAL_DEX_COUNT : "");
  card.addTextDisplayComponents(text("### 📕 Pokédex de " + ownerName, counts));
  if (view.screen === "closed") {
    card.addTextDisplayComponents(text("Pokédex fechada."));
    return v2(card);
  }
  const species = (dex: number) => container.gameData.species(dex);
  const rowsOf: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  let screen: DexScreen;
  let footer: string | undefined;

  if (view.screen === "menu") {
    const items = dexMenu(flags);
    const cursor = Math.max(1, Math.min(items.length - 1, items[view.cursor]?.header ? menuStep(items, view.cursor, 1) : view.cursor));
    const chosen = items[cursor]!;
    screen = { mode: "menu", title: DEX_TEXT.title, controls: DEX_TEXT.controls.menu, items, cursor, seen, owned, labels: { seen: DEX_TEXT.seen, owned: DEX_TEXT.owned, kanto: DEX_TEXT.kanto, national: DEX_TEXT.national }, ...(national ? { national } : {}) };
    const open = openAction(container, flags, chosen.action);
    const options = items.flatMap((item, index) => (item.action && item.action.kind !== "close" && !item.locked && openAction(container, flags, item.action) ? [{ label: item.label, value: String(index), default: index === cursor }] : []));
    if (options.length) rowsOf.push(row(select(userId, "menu", "Escolha um modo ou habitat", options)));
    rowsOf.push(
      row(
        button(userId, "▲", { screen: "menu", cursor: menuStep(items, cursor, -1) }, ButtonStyle.Secondary, menuStep(items, cursor, -1) === cursor),
        button(userId, "▼", { screen: "menu", cursor: menuStep(items, cursor, 1) }, ButtonStyle.Secondary, menuStep(items, cursor, 1) === cursor),
        button(userId, chosen.action?.kind === "close" ? "Fechar" : "OK", chosen.action?.kind === "close" ? { screen: "closed" } : (open ?? ["noop"]), ButtonStyle.Primary, chosen.action?.kind !== "close" && !open, "🅰️"),
        button(userId, "Fechar", { screen: "closed" }, ButtonStyle.Secondary, false, "✖️"),
      ),
    );
  } else if (view.screen === "list") {
    const rows = orderedRows(view.order, flags, species);
    const cursor = Math.max(0, Math.min(rows.length - 1, view.cursor));
    const top = dexListTop(cursor, rows.length);
    const numeric = view.order === "numerical" || view.order === "national";
    const title = numeric ? DEX_TEXT.list : ORDER_LABELS[view.order].menu;
    screen = {
      mode: "list",
      title,
      controls: DEX_TEXT.controls.list,
      cursor,
      rows: rows.map((entry) => ({ dex: entry.dex, name: entry.seen ? dexName(species(entry.dex)) : "-----", caught: entry.caught, types: species(entry.dex)?.types ?? [] })),
    };
    const at = (n: number): DexView => ({ screen: "list", order: view.order, cursor: Math.max(0, Math.min(rows.length - 1, n)) });
    const visible = rows.slice(top, top + DEX_ROWS).filter((entry) => entry.seen);
    if (visible.length) rowsOf.push(row(select(userId, "row:" + DEX_ORDERS.indexOf(view.order), "Abrir um Pokémon desta página", visible.map((entry) => ({ label: "Nº " + String(entry.dex).padStart(3, "0") + " " + (species(entry.dex)?.displayName ?? ""), value: String(entry.dex), description: entry.caught ? "Capturado" : "Visto" })))));
    if (rows.length > DEX_ROWS) {
      const pages = [];
      // o select aceita 25 opções: na lista nacional cada opção pula mais de uma página
      const step = DEX_ROWS * Math.ceil(rows.length / (DEX_ROWS * 25));
      for (let start = 0; start < rows.length; start += step) pages.push(start);
      const label = (entry: DexRow) => (numeric ? String(entry.dex).padStart(3, "0") : (species(entry.dex)?.displayName ?? ""));
      rowsOf.push(row(select(userId, "page:" + DEX_ORDERS.indexOf(view.order), "Pular para…", pages.slice(0, 25).map((start) => ({ label: label(rows[start]!) + " a " + label(rows[Math.min(rows.length, start + step) - 1]!), value: String(start), default: cursor >= start && cursor < start + step })))));
    }
    const current = rows[cursor];
    rowsOf.push(
      row(
        button(userId, "⏫", at(cursor - DEX_ROWS), ButtonStyle.Secondary, cursor === 0),
        button(userId, "▲", at(cursor - 1), ButtonStyle.Secondary, cursor === 0),
        button(userId, "▼", at(cursor + 1), ButtonStyle.Secondary, cursor >= rows.length - 1),
        button(userId, "⏬", at(cursor + DEX_ROWS), ButtonStyle.Secondary, cursor >= rows.length - 1),
        button(userId, "OK", current ? { screen: "entry", dex: current.dex, from: { screen: "list", order: view.order, cursor } } : ["noop"], ButtonStyle.Primary, !current?.seen, "🅰️"),
      ),
    );
    rowsOf.push(row(button(userId, "Voltar", { screen: "menu", cursor: menuIndex(flags, { kind: "order", order: view.order }) }, ButtonStyle.Secondary, false, "↩️")));
  } else if (view.screen === "habitat") {
    const pages = habitatPages(view.habitat, flags);
    const pageAt = Math.max(0, pages.findIndex((page) => page.index === view.page));
    const page = pages[pageAt];
    const key = dexData().habitats[view.habitat]?.key ?? "";
    const slot = page ? Math.max(0, Math.min(page.mons.length - 1, view.slot)) : 0;
    screen = {
      mode: "habitat",
      title: HABITAT_LABELS[key]?.title ?? key,
      pageLabel: DEX_TEXT.page(pageAt + 1, Math.max(1, pages.length)),
      controls: DEX_TEXT.controls.habitat,
      cursor: slot,
      previous: pageAt > 0,
      next: pageAt < pages.length - 1,
      mons: (page?.mons ?? []).map((dex) => ({ dex, name: dexName(species(dex)), caught: flags.caught.has(dex), ...(picPath(container, dex) ? { pic: picPath(container, dex)! } : {}) })),
    };
    // DPAD esquerda/direita: anda na página e, na ponta, vira para a página do lado
    const left: DexView | undefined = slot > 0 ? { ...view, page: page!.index, slot: slot - 1 } : pageAt > 0 ? { ...view, page: pages[pageAt - 1]!.index, slot: pages[pageAt - 1]!.mons.length - 1 } : undefined;
    const right: DexView | undefined = page && slot < page.mons.length - 1 ? { ...view, page: page.index, slot: slot + 1 } : pageAt < pages.length - 1 ? { ...view, page: pages[pageAt + 1]!.index, slot: 0 } : undefined;
    if (page) rowsOf.push(row(select(userId, "mon:" + view.habitat + ":" + page.index, "Abrir um Pokémon desta página", page.mons.map((dex) => ({ label: "Nº " + String(dex).padStart(3, "0") + " " + (species(dex)?.displayName ?? ""), value: String(dex), description: flags.caught.has(dex) ? "Capturado" : "Visto" })))));
    if (pages.length > 1) rowsOf.push(row(select(userId, "hpage:" + view.habitat, "Virar para a página…", pages.slice(0, 25).map((entry, index) => ({ label: DEX_TEXT.page(index + 1, pages.length).replace("PÁG.", "Página") + ": " + entry.mons.map((dex) => species(dex)?.displayName ?? "").join(", "), value: String(entry.index), default: index === pageAt })))));
    rowsOf.push(
      row(
        button(userId, "◀", left ?? ["noop"], ButtonStyle.Secondary, !left),
        button(userId, "▶", right ?? ["noop"], ButtonStyle.Secondary, !right),
        button(userId, "Ver", page ? { screen: "entry", dex: page.mons[slot]!, from: { screen: "habitat", habitat: view.habitat, page: page.index, slot } } : ["noop"], ButtonStyle.Primary, !page, "🅰️"),
        button(userId, "Voltar", { screen: "menu", cursor: menuIndex(flags, { kind: "habitat", habitat: view.habitat }) }, ButtonStyle.Secondary, false, "↩️"),
      ),
    );
  } else {
    const dex = view.dex;
    const info = species(dex);
    const caught = flags.caught.has(dex);
    const pic = flags.seen.has(dex) ? picPath(container, dex) : undefined;
    screen = {
      mode: "entry",
      controls: DEX_TEXT.controls.entry,
      labels: { height: DEX_TEXT.height, weight: DEX_TEXT.weight },
      mon: {
        dex,
        name: dexName(info),
        caught,
        category: dexCategory(info ? container.text.genus(info) : "", caught),
        height: formatHeight(info?.heightDm, caught),
        weight: formatWeight(info?.weightHg, caught),
        ...(info && caught ? { flavor: container.text.speciesFlavor(info, "kanto") ?? "" } : {}),
        ...(pic ? { pic } : {}),
      },
    };
    const list = sequence(container, flags, view.from);
    const at = list.indexOf(dex);
    const go = (n: number): DexView => ({ screen: "entry", dex: list[n]!, from: view.from ? backTo(container, flags, view.from, list[n]!) : null });
    rowsOf.push(
      row(
        button(userId, "▲", at > 0 ? go(at - 1) : ["noop"], ButtonStyle.Secondary, at <= 0),
        button(userId, "▼", at >= 0 && at < list.length - 1 ? go(at + 1) : ["noop"], ButtonStyle.Secondary, at < 0 || at >= list.length - 1),
        button(userId, "Voltar", view.from ? backTo(container, flags, view.from, dex) : { screen: "list", order: dex > KANTO_DEX_COUNT ? "national" : "numerical", cursor: dex - 1 }, ButtonStyle.Secondary, false, "↩️"),
      ),
    );
    const mine = (await container.pokemon.page(userId, 0, 1000)).items.filter((entry) => entry.data.species === dex);
    const prefix = container.config?.discord?.prefix ?? ".";
    if (mine.length) footer = "-# Seus: " + mine.slice(0, 12).map((entry) => "#" + entry.index + " Nv. " + entry.data.level).join(" · ") + (mine.length > 12 ? " …" : "") + " · veja com `" + prefix + "info <número>`";
  }

  const image = attachment(await renderDexScreen(screen), "pokedex.png");
  card.addMediaGalleryComponents(gallery({ url: image.url, description: "Pokédex" }));
  if (footer) card.addTextDisplayComponents(text(footer));
  uniqueIds(rowsOf);
  for (const actionRow of rowsOf) card.addActionRowComponents(actionRow);
  return v2(card, [image.file]);
}

/** O Discord recusa dois componentes com o mesmo customId (▲ e ⏫ no topo, ◀ e ▶ desligados): o repetido ganha ":~n". */
function uniqueIds(rows: ActionRowBuilder<MessageActionRowComponentBuilder>[]): void {
  const used = new Set<string>();
  for (const actionRow of rows) {
    for (const component of actionRow.components) {
      if (!(component instanceof ButtonBuilder)) continue;
      const id = (component.toJSON() as { custom_id?: string }).custom_id;
      if (!id) continue;
      let unique = id;
      for (let n = 1; used.has(unique); n++) unique = id + ":~" + n;
      used.add(unique);
      if (unique !== id) component.setCustomId(unique);
    }
  }
}

/** O que o OK do índice abre (nada se a lista ou o habitat estiver vazio). */
function openAction(container: Container, flags: DexFlags, action: MenuAction | undefined): DexView | undefined {
  if (!action || action.kind === "close") return undefined;
  if (action.kind === "order") return orderedRows(action.order, flags, (dex) => container.gameData.species(dex)).length ? { screen: "list", order: action.order, cursor: 0 } : undefined;
  const page = habitatPages(action.habitat, flags)[0];
  return page ? { screen: "habitat", habitat: action.habitat, page: page.index, slot: 0 } : undefined;
}

function menuIndex(flags: DexFlags, action: MenuAction): number {
  const items = dexMenu(flags);
  const at = items.findIndex((item) => item.action?.kind === action.kind && (action.kind === "order" ? item.action.kind === "order" && item.action.order === action.order : action.kind === "habitat" && item.action?.kind === "habitat" && item.action.habitat === action.habitat));
  return at >= 0 ? at : 1;
}

/** O que cada select escolhe (o valor da opção e o tipo no customId). */
export async function dexSelection(container: Container, userId: string, kind: string, value: string): Promise<DexView> {
  const [name, a, b] = kind.split(":");
  const n = Math.trunc(Number(value)) || 0;
  const flags = await pokedexFlags(container, userId);
  switch (name) {
    case "menu":
      return openAction(container, flags, dexMenu(flags)[n]?.action) ?? { screen: "menu", cursor: n };
    case "row": {
      const order = DEX_ORDERS[Number(a)] ?? "numerical";
      return { screen: "entry", dex: n, from: backTo(container, flags, { screen: "list", order, cursor: 0 }, n) };
    }
    case "page":
      return { screen: "list", order: DEX_ORDERS[Number(a)] ?? "numerical", cursor: n };
    case "mon":
      return { screen: "entry", dex: n, from: backTo(container, flags, { screen: "habitat", habitat: Number(a), page: Number(b), slot: 0 }, n) };
    case "hpage":
      return { screen: "habitat", habitat: Number(a), page: n, slot: 0 };
    default:
      return { screen: "menu", cursor: 1 };
  }
}
