import { ButtonStyle, type ButtonBuilder } from "discord.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import type { OwnedPokemon } from "../../../db/repositories/PokemonRepository.js";
import { composeEmeraldPokenavScreen, POKENAV_SEARCH_OPTIONS, POKENAV_TEXT, RIBBONS, ribbonGrid, type EmeraldPokenavScreen, type PokenavCondition, type RibbonId } from "../../hoenn-render/pokenav.js";
import { HOENN_MAP_HEIGHT, HOENN_MAP_WIDTH, hoennPlaceNames, hoennPlayerCell, hoennRegion, hoennSection, hoennSectionName, type HoennMapWorld } from "../../hoenn-render/region.js";
import { encodePng } from "../../battle-render/image.js";
import { pageButtons, pagedSelect, row, selectMenu, type PickOption, type Row } from "../../ui/picker.js";
import { regionMapPlayer } from "../../region-map-render/campaignMap.js";
import { trainerCatalog } from "../../battle/npcBattle.js";
import { resumeScript } from "../engine.js";
import { mapsecOf } from "../questLog.js";
import { pcBoxName, pcMon, pcStorage, type Session } from "../service.js";
import type { ScriptHost } from "../script.js";
import { gameStat } from "./tv.js";
import { callEntry, canLeave, canOpen, checkTexts, entryName, goBack, menuOptions, openOption, phoneBook, rematchNearby, wantsBattle, type PhoneEntry, type PokenavPause, type PokenavView } from "./pokenav.js";
import { press, screenId, type EmeraldScreen } from "./screen.js";

type ViewAt<At extends PokenavView["at"]> = Extract<PokenavView, { at: At }>;

interface Page {
  screen: EmeraldPokenavScreen;
  text?: string;
  rows: Row[];
}

const NO_CONDITION: Record<PokenavCondition | "sheen", number> = { cool: 0, beauty: 0, cute: 0, smart: 0, tough: 0, sheen: 0 };
const conditionOf = (data: PokemonInstance) => ({ ...NO_CONDITION, ...(data as { condition?: Partial<typeof NO_CONDITION> }).condition });
const ribbonsOf = (data: PokemonInstance): RibbonId[] => ((data as { ribbons?: string[] }).ribbons ?? []).filter((id): id is RibbonId => id in RIBBONS);

interface Listed {
  owned: OwnedPokemon;
  /** O nome da caixa; sem isto, ele está na equipe. */
  box?: string;
}

/** A equipe e depois as caixas, sem os ovos (BuildPartyMonSearchResults e BuildBoxMonSearchResults). */
async function everyMon({ container, userId, state }: Session): Promise<Listed[]> {
  const { party, layout } = await pcStorage(container, userId, state);
  const boxed = layout.slots.flatMap((owned, index) => (owned ? [{ owned, box: pcBoxName(state, Math.floor(index / 30)) }] : []));
  return [...party.map((owned) => ({ owned })), ...boxed].filter(({ owned }) => !owned.data.isEgg);
}

/** InsertMonListItem: do maior para o menor, e no empate quem veio antes fica na frente. */
const ranked = (mons: Listed[], score: (data: PokemonInstance) => number) => mons.toSorted((a, b) => score(b.owned.data) - score(a.owned.data));

/** ConvertConditionsToListRanks: valores iguais dividem a colocação. */
const rankOf = (mons: Listed[], index: number, by: PokenavCondition) => mons.findIndex(({ owned }) => conditionOf(owned.data)[by] === conditionOf(mons[index]!.owned.data)[by]) + 1;

function pokenavMon({ container }: Session, owned: OwnedPokemon) {
  const { name, level, gender, pic } = pcMon(container, owned);
  return { name, level, gender: gender === "male" || gender === "female" ? gender : undefined, pic: pic ?? "" };
}

const conditionScreen = (session: Session, owned: OwnedPokemon) => {
  const { sheen, ...condition } = conditionOf(owned.data);
  return { ...pokenavMon(session, owned), condition, sheen };
};

const clampIndex = (index: number, total: number) => Math.max(0, Math.min(total - 1, index));

/** O select da lista, com as páginas, e a linha de botões embaixo. */
function listRows(session: Session, placeholder: string, options: PickOption[], index: number, buttons: ButtonBuilder[]): Row[] {
  if (!options.length) return [row(...buttons)];
  const { menu, ...paged } = pagedSelect(screenId(session, "pick"), placeholder, options, index);
  const pages = pageButtons(paged, (start) => screenId(session, "index", start));
  return [row(menu), ...(pages.length ? [row(...pages)] : []), row(...buttons)];
}

const monOption = ({ container }: Session, { owned, box }: Listed, index: number): PickOption => {
  const { name, level } = pcMon(container, owned);
  return { label: name + " Nv. " + level, value: String(index), description: box ?? POKENAV_TEXT.inParty };
};

const back = (session: Session, disabled = false) => press(session, "Voltar", ["back"], ButtonStyle.Secondary, disabled);

async function menuPage(session: Session, pause: PokenavPause, view: ViewAt<"menu">): Promise<Page> {
  const { state, host } = session;
  const options = menuOptions(state, view.menu);
  const buttons = options.map((option) => press(session, POKENAV_TEXT.option[option], ["open", option], ButtonStyle.Primary, !canOpen(pause, option)));
  const leave = view.menu === "main" ? press(session, "Desligar", ["off"], ButtonStyle.Danger, !canLeave(pause)) : back(session);
  return {
    screen: { mode: "menu", menu: view.menu, options, cursor: view.cursor, rematchNearby: view.menu === "main" && rematchNearby(host), ...(view.noRibbons ? { noRibbons: true } : {}) },
    ...(pause.tutorial === "call" ? { text: "💡 Abra o **Match Call** e ligue para o Sr. Stone." } : {}),
    rows: buttons.length > 4 ? [row(...buttons), row(leave)] : [row(...buttons, leave)],
  };
}

const playerCell = ({ host, state }: Session) => hoennPlayerCell(host.world.maps as unknown as HoennMapWorld, regionMapPlayer(state));

async function mapPage(session: Session, view: ViewAt<"map">): Promise<Page> {
  const { host, state } = session;
  const player = playerCell(session);
  const cursor = player && { x: view.x ?? player.x, y: view.y ?? player.y };
  const zoom = Boolean(state.pokenavZoom);
  const arrow = (label: string, x: number, y: number) => press(session, label, ["move", x, y], ButtonStyle.Secondary, !cursor || cursor.x + x < 0 || cursor.x + x >= HOENN_MAP_WIDTH || cursor.y + y < 0 || cursor.y + y >= HOENN_MAP_HEIGHT);
  const towns = hoennRegion().groups.towns.flatMap((id) => {
    const town = hoennSection(id);
    return town ? [{ label: town.name, value: town.x + "," + town.y }] : [];
  });
  const names = cursor ? hoennPlaceNames(cursor.x, cursor.y, state.flags) : [];
  return {
    screen: { mode: "map", zoom, gender: host.female ? "female" : "male", flags: state.flags, ...(cursor ? { cursor, player } : { away: mapsecOf(host.world, state.map) }) },
    ...(names.length ? { text: "📍 **" + names.join(" · ") + "**" } : {}),
    rows: [
      row(arrow("⬅️", -1, 0), arrow("⬆️", 0, -1), arrow("⬇️", 0, 1), arrow("➡️", 1, 0)),
      ...(cursor ? [row(selectMenu(screenId(session, "cell"), "Ir para uma cidade…", towns, cursor.x + "," + cursor.y))] : []),
      row(press(session, zoom ? "Mapa inteiro" : "Zoom", ["zoom"], ButtonStyle.Primary, !cursor), back(session)),
    ],
  };
}

async function conditionPage(session: Session, view: ViewAt<"condition">): Promise<Page> {
  const party = (await session.container.game.party(session.userId)).filter((owned) => !owned.data.isEgg);
  const index = clampIndex(view.index, party.length);
  return {
    screen: { mode: "condition", mon: conditionScreen(session, party[index]!), party: { size: party.length, index } },
    rows: listRows(session, "Escolha um Pokémon…", party.map((owned, at) => monOption(session, { owned }, at)), index, [back(session)]),
  };
}

async function searchPage(session: Session, view: ViewAt<"search">): Promise<Page> {
  const mons = ranked(await everyMon(session), (data) => conditionOf(data)[view.by]);
  const index = clampIndex(view.index, mons.length);
  const chosen = mons[index]!;
  const rank = rankOf(mons, index, view.by);
  const { box } = chosen;
  return {
    screen: view.open
      ? { mode: "condition", mon: conditionScreen(session, chosen.owned), found: { by: view.by, rank, box } }
      : { mode: "search-results", by: view.by, mons: mons.map(({ owned }) => pokenavMon(session, owned)), cursor: index, rank },
    rows: listRows(session, "Escolha um Pokémon…", mons.map((mon, at) => monOption(session, mon, at)), index, [...(view.open ? [] : [press(session, "Ver a condição", ["see"], ButtonStyle.Primary)]), back(session)]),
  };
}

async function ribbonsPage(session: Session, view: ViewAt<"ribbons">): Promise<Page> {
  const mons = ranked((await everyMon(session)).filter(({ owned }) => ribbonsOf(owned.data).length), (data) => ribbonsOf(data).length);
  const index = clampIndex(view.index, mons.length);
  const { owned } = mons[index]!;
  const ribbons = ribbonsOf(owned.data);
  const select = mons.map((mon, at) => ({ ...monOption(session, mon, at), description: POKENAV_TEXT.ribbons(ribbonsOf(mon.owned.data).length) }));
  if (!view.open) {
    return {
      screen: { mode: "ribbon-list", mons: mons.map((mon) => ({ ...pokenavMon(session, mon.owned), ribbons: ribbonsOf(mon.owned.data).length })), cursor: index },
      rows: listRows(session, "Escolha um Pokémon…", select, index, [press(session, "Ver as fitas", ["see"], ButtonStyle.Primary), back(session)]),
    };
  }
  const lines = (ribbon: RibbonId): readonly string[] => ("text" in RIBBONS[ribbon] ? (RIBBONS[ribbon] as { text: readonly string[] }).text : ["Fita de presente"]);
  const options = ribbonGrid(ribbons).map(({ ribbon }) => ({ label: lines(ribbon).join(" "), value: ribbon }));
  return {
    screen: { mode: "ribbons", mon: pokenavMon(session, owned), index, total: mons.length, ribbons, ...(view.ribbon ? { selected: { ribbon: view.ribbon } } : {}) },
    // as 25 comuns e as 7 de presente passam do que cabe num select só
    rows: [
      ...[options.slice(0, 25), options.slice(25)].flatMap((some, at) => (some.length ? [row(selectMenu(screenId(session, "ribbon", at), "Escolha uma fita…", some, view.ribbon))] : [])),
      row(press(session, "Anterior", ["index", index - 1], ButtonStyle.Secondary, index === 0), press(session, "Próximo", ["index", index + 1], ButtonStyle.Secondary, index >= mons.length - 1), back(session)),
    ],
  };
}

/** GetMatchCallTrainerPic: a foto da batalha, ou a do contato que não luta. */
async function entryPic({ female }: ScriptHost, { contact, rematch }: PhoneEntry): Promise<string | undefined> {
  const file = rematch ? (await trainerCatalog()).trainer("emerald", rematch.trainers[0]!)?.picFile : contact?.type === "rival" ? (female ? "brendan" : "may") : contact?.id.toLowerCase();
  return file ? "assets/battle/emerald/trainers/front/" + file + ".png" : undefined;
}

async function callsPage(session: Session, pause: PokenavPause, view: ViewAt<"calls">): Promise<Page> {
  const { host, state } = session;
  const book = phoneBook(host);
  const index = clampIndex(view.index, book.length);
  const chosen = book[index]!;
  const entries = await Promise.all(book.map(async (entry) => ({ ...(await entryName(host, entry)), rematch: wantsBattle(state, entry) })));
  const place = chosen.section && hoennSectionName(chosen.section);
  const check = checkTexts(host, chosen);
  const entry = entries[index]!;
  if (view.mode === "check" && check) {
    const near = (step: 1 | -1) => {
      for (let at = index + step; at >= 0 && at < book.length; at += step) if (checkTexts(host, book[at]!)) return at;
      return -1;
    };
    const [strategy = "", pokemon = "", first = "", second = ""] = check;
    const turn = (label: string, at: number) => press(session, label, ["index", at, label], ButtonStyle.Secondary, at < 0);
    return {
      screen: { mode: "match-call-check", entry, place, pic: await entryPic(host, chosen), strategy, pokemon, introduction: [first, second] },
      rows: [row(turn("Anterior", near(-1)), turn("Próximo", near(1)), back(session))],
    };
  }
  const talking = view.call !== undefined || view.mode === "close-by";
  const options = view.mode === "options" ? { list: check ? (["call", "check"] as const) : (["call"] as const), cursor: 0 } : undefined;
  const speech = view.call ?? (view.mode === "close-by" ? POKENAV_TEXT.closeBy.replace("\n", " ") : undefined);
  const select = entries.map(({ title, name, rematch }, at) => ({ label: (title + " " + name).trim(), value: String(at), description: (book[at]!.section && hoennSectionName(book[at]!.section!)) || POKENAV_TEXT.unknown, ...(rematch ? { emoji: { name: "⚔️" } } : {}) }));
  return {
    screen: { mode: "match-call", entries, cursor: index, place, battles: gameStat(state, "TRAINER_BATTLES"), options, call: view.call !== undefined ? { text: view.call.split("\n")[0]! } : view.mode === "close-by" ? "close-by" : undefined },
    ...(speech ? { text: "📞 **" + (entry.title + " " + entry.name).trim() + "**\n" + speech.split("\n").map((line) => "> " + line).join("\n") } : {}),
    rows: talking
      ? [row(press(session, "Encerrar a ligação", ["back"], ButtonStyle.Danger))]
      : listRows(session, "Escolha um contato…", select, index, [
          press(session, "Ligar", ["call"], ButtonStyle.Success),
          press(session, "Ver dados", ["check"], ButtonStyle.Primary, !check),
          back(session, !canLeave(pause) && !view.mode),
        ]),
  };
}

function pageOf(session: Session, pause: PokenavPause): Promise<Page> {
  const { view } = pause;
  switch (view.at) {
    case "menu":
      return menuPage(session, pause, view);
    case "map":
      return mapPage(session, view);
    case "condition":
      return conditionPage(session, view);
    case "search":
      return searchPage(session, view);
    case "ribbons":
      return ribbonsPage(session, view);
    case "calls":
      return callsPage(session, pause, view);
  }
}

export const pokenavScreen: EmeraldScreen<"pokenav"> = {
  async view(session, pause) {
    const page = await pageOf(session, pause);
    const png = await composeEmeraldPokenavScreen(page.screen).then((image) => encodePng(image, 3)).catch((error: unknown) => {
      session.container.logger?.warn("Falha ao desenhar o PokéNav", error);
      return undefined;
    });
    return { ...(page.text ? { text: page.text } : {}), ...(png ? { image: { png, name: "pokenav.png", description: "PokéNav" } } : {}), rows: page.rows };
  },
  async act(session, pause, [verb, first, second], [picked]) {
    const { host, state } = session;
    const { view } = pause;
    const index = Number(verb === "pick" ? picked : first);
    switch (verb) {
      case "off":
        if (view.at === "menu" && canLeave(pause)) await resumeScript(host);
        return;
      case "back":
        return goBack(state, pause);
      case "open": {
        const option = menuOptions(state, "main").concat(menuOptions(state, "condition"), POKENAV_SEARCH_OPTIONS).find((name) => name === first);
        const hasRibbons = option === "ribbons" && (await everyMon(session)).some(({ owned }) => ribbonsOf(owned.data).length);
        if (option) openOption(state, pause, option, hasRibbons);
        return;
      }
      case "zoom":
        if (state.pokenavZoom) delete state.pokenavZoom;
        else state.pokenavZoom = true;
        return;
      case "move":
      case "cell": {
        const at = view.at === "map" ? playerCell(session) : undefined;
        if (view.at !== "map" || !at) return;
        const [x, y] = verb === "cell" ? (picked ?? "").split(",").map(Number) : [(view.x ?? at.x) + Number(first), (view.y ?? at.y) + Number(second)];
        if (Number.isInteger(x) && Number.isInteger(y)) pause.view = { at: "map", x: clampIndex(x!, HOENN_MAP_WIDTH), y: clampIndex(y!, HOENN_MAP_HEIGHT) };
        return;
      }
      case "pick":
      case "index":
        if (view.at === "menu" || view.at === "map" || !Number.isInteger(index) || index < 0) return;
        if (view.at === "ribbons") pause.view = { at: "ribbons", index, ...(view.open ? { open: true } : {}) };
        else if (view.at === "calls") pause.view = { at: "calls", index, ...(view.mode === "check" ? { mode: "check" } : verb === "pick" ? { mode: "options" } : {}) };
        else pause.view = { ...view, index };
        return;
      case "see":
        if (view.at === "search" || view.at === "ribbons") pause.view = { ...view, open: true };
        return;
      case "ribbon":
        if (view.at === "ribbons" && picked && picked in RIBBONS) pause.view = { ...view, ribbon: picked as RibbonId };
        return;
      case "call":
        return callEntry(host, pause);
      case "check":
        if (view.at === "calls") pause.view = { at: "calls", index: view.index, mode: "check" };
        return;
    }
  },
};
