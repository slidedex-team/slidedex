import { POKENAV_CONDITION_OPTIONS, POKENAV_SEARCH_OPTIONS, pokenavMainOptions, type PokenavCondition, type PokenavOption, type RibbonId } from "../../hoenn-render/pokenav.js";
import { mapsecOf } from "../questLog.js";
import { formatText, hasFlag, pauseScript, scriptText, type ScriptHost } from "../script.js";
import type { CampaignState, ScriptPause } from "../state.js";
import { isOutdoors } from "../world.js";
import { contactText, trainerCallText } from "./matchCall.js";
import { MATCH_CALL, type Contact, type Rematch } from "./matchCallData.js";
import type { EmeraldPart } from "./parts.js";
import { isRegistered, rematchOf, wantsRematch } from "./rematches.js";

/** O PokéNav (pokenav*.c): os menus, o mapa, as condições, o Match Call e as fitas. */

export type PokenavMenu = "main" | "condition" | "search";

/** Onde o jogador está no PokéNav. index é a posição na lista da tela. */
export type PokenavView =
  | { at: "menu"; menu: PokenavMenu; cursor: number; /** FITAS sem nenhum Pokémon com fita. */ noRibbons?: true }
  | { at: "map"; x?: number; y?: number }
  | { at: "condition"; index: number }
  | { at: "search"; by: PokenavCondition; index: number; /** O gráfico do Pokémon escolhido. */ open?: true }
  | { at: "calls"; index: number; mode?: "options" | "check" | "close-by"; /** A fala inteira, uma linha por página. */ call?: string }
  | { at: "ribbons"; index: number; open?: true; ribbon?: RibbonId };

export type PokenavPause = Extract<ScriptPause, { kind: "pokenav" }>;

export const menuOptions = (state: CampaignState, menu: PokenavMenu): readonly PokenavOption[] => (menu === "main" ? pokenavMainOptions(state.flags) : menu === "condition" ? POKENAV_CONDITION_OPTIONS : POKENAV_SEARCH_OPTIONS);

const mainMenu = (state: CampaignState, option: PokenavOption): Extract<PokenavView, { at: "menu" }> => ({ at: "menu", menu: "main", cursor: Math.max(0, menuOptions(state, "main").indexOf(option)) });

/** O PokéNav aberto pelo menu do jogo (CB2_InitPokeNav). */
export const openPokenav = (state: CampaignState): void => void (state.script = { stack: [], pause: { kind: "pokenav", view: mainMenu(state, "hoenn-map") } });

/** Uma linha do Match Call: um contato especial, um treinador da rota, ou um líder, que é os dois. */
export interface PhoneEntry {
  contact?: Contact;
  rematch?: Rematch;
  /** MAPSEC_* de onde ele está; sem isto, o lugar é desconhecido. */
  section?: string;
}

/** MatchCall_GetMapSec: o Wally muda de lugar com a história. */
function contactSection(state: CampaignState, { section, places }: Contact): string | undefined {
  return places ? places.find(({ flag }) => !flag || !hasFlag(state, flag))?.section : section;
}

/** LoopedTask_BuildMatchCallList: os contatos especiais e depois os treinadores registrados. */
export function phoneBook(host: Pick<ScriptHost, "state" | "world" | "female">): PhoneEntry[] {
  const { state } = host;
  const special = MATCH_CALL.specials.flatMap((contact): PhoneEntry[] => {
    if ((contact.gender && contact.gender !== (host.female ? "female" : "male")) || (contact.flag && !hasFlag(state, contact.flag))) return [];
    const section = contactSection(state, contact);
    const rematch = contact.rematch ? rematchOf(contact.rematch) : undefined;
    return [{ contact, ...(rematch ? { rematch } : {}), ...(section ? { section } : {}) }];
  });
  const covered = new Set(MATCH_CALL.specials.map(({ rematch }) => rematch));
  const trainers = MATCH_CALL.rematches.filter((rematch) => !covered.has(rematch.id) && isRegistered(state, rematch));
  return [...special, ...trainers.map((rematch) => ({ rematch, section: mapsecOf(host.world, rematch.map) }))];
}

/** BufferMatchCallNameAndDesc: a classe do treinador, ou o que o contato é, e o nome. */
export async function entryName(host: ScriptHost, { contact, rematch }: PhoneEntry): Promise<{ title: string; name: string }> {
  const say = (label: string) => formatText(host, scriptText(host, label));
  const trainer = rematch && (await host.trainerName?.(rematch.trainers[0]!));
  return { title: contact ? say(contact.desc) : (trainer?.className ?? ""), name: contact?.type === "rival" ? host.rivalName : contact?.name ? say(contact.name) : (trainer?.name ?? "") };
}

export const wantsBattle = (state: CampaignState, { rematch }: PhoneEntry): boolean => Boolean(rematch && wantsRematch(state, rematch.id));

/** GetMatchCallFlavorText: a página VER DADOS, ou nada para quem não tem uma. */
export function checkTexts(host: Pick<ScriptHost, "state" | "world">, { contact, rematch }: PhoneEntry): string[] | undefined {
  const pages = MATCH_CALL.check[rematch?.id ?? contact?.id ?? ""];
  const page = pages?.findLast(({ flag }) => !flag || hasFlag(host.state, flag));
  return page?.texts.map((label) => host.world.texts[label] ?? "");
}

/** AreAnyTrainerRematchesNearby: a luz azul do menu. */
export function rematchNearby({ state, world }: Pick<ScriptHost, "state" | "world">): boolean {
  const here = mapsecOf(world, state.map);
  return MATCH_CALL.rematches.some((entry) => wantsRematch(state, entry.id) && isRegistered(state, entry) && mapsecOf(world, entry.map) === here);
}

/** ShouldDoNearbyMessage: quem está na mesma rota e não quer revanche pede para o jogador ir falar com ele. */
function isCloseBy({ state, world }: ScriptHost, { contact, rematch, section }: PhoneEntry): boolean {
  if (section !== mapsecOf(world, state.map)) return false;
  if (contact) return contact.id === "WATTSON" && hasFlag(state, "FLAG_BADGE05_GET") && !hasFlag(state, "FLAG_WATTSON_REMATCH_AVAILABLE");
  return !wantsRematch(state, rematch!.id);
}

/** GetMatchCallMessageText */
async function makeCall(host: ScriptHost, entry: PhoneEntry): Promise<string> {
  if (!isOutdoors(host.world.maps[host.state.map]!)) return formatText(host, scriptText(host, "gText_CallCantBeMadeHere"));
  return entry.contact ? contactText(host, entry.contact) : trainerCallText(host, entry.rematch!.id);
}

/** O tutorial de Rustboro: só o Match Call abre (call) e, feita a ligação, também dá para desligar (exit). */
export const canOpen = (pause: PokenavPause, option: PokenavOption): boolean => !pause.tutorial || option === "match-call";
export const canLeave = (pause: PokenavPause): boolean => pause.tutorial !== "call";

/** Abre a opção de um menu. */
export function openOption(state: CampaignState, pause: PokenavPause, option: PokenavOption, hasRibbons: boolean): void {
  const { view } = pause;
  if (view.at !== "menu" || !menuOptions(state, view.menu).includes(option) || !canOpen(pause, option)) return;
  switch (option) {
    case "hoenn-map":
      pause.view = { at: "map" };
      return;
    case "condition":
    case "search":
      pause.view = { at: "menu", menu: option, cursor: 0 };
      return;
    case "party":
      pause.view = { at: "condition", index: 0 };
      return;
    case "match-call":
      pause.view = { at: "calls", index: 0 };
      return;
    case "ribbons":
      pause.view = hasRibbons ? { at: "ribbons", index: 0 } : { ...mainMenu(state, "ribbons"), noRibbons: true };
      return;
    default:
      pause.view = { at: "search", by: option, index: 0 };
  }
}

/** O B: a tela de antes, com o cursor na opção que abriu esta. */
export function goBack(state: CampaignState, pause: PokenavPause): void {
  const { view } = pause;
  switch (view.at) {
    case "menu":
      if (view.menu !== "main") pause.view = view.menu === "search" ? { at: "menu", menu: "condition", cursor: 1 } : mainMenu(state, "condition");
      return;
    case "map":
      pause.view = mainMenu(state, "hoenn-map");
      return;
    case "condition":
      pause.view = { at: "menu", menu: "condition", cursor: 0 };
      return;
    case "search":
      pause.view = view.open ? { at: "search", by: view.by, index: view.index } : { at: "menu", menu: "search", cursor: POKENAV_SEARCH_OPTIONS.indexOf(view.by) };
      return;
    case "ribbons":
      pause.view = view.ribbon ? { at: "ribbons", index: view.index, open: true } : view.open ? { at: "ribbons", index: view.index } : mainMenu(state, "ribbons");
      return;
    case "calls":
      if (view.mode || view.call !== undefined) pause.view = { at: "calls", index: view.index };
      else if (canLeave(pause)) pause.view = mainMenu(state, "match-call");
  }
}

/** LIGAR: a fala do contato, ou o aviso de que ele está ao lado. */
export async function callEntry(host: ScriptHost, pause: PokenavPause): Promise<void> {
  const { view } = pause;
  const entry = view.at === "calls" ? phoneBook(host)[view.index] : undefined;
  if (view.at !== "calls" || !entry) return;
  if (pause.tutorial) pause.tutorial = "exit";
  pause.view = isCloseBy(host, entry) ? { at: "calls", index: view.index, mode: "close-by" } : { at: "calls", index: view.index, call: await makeCall(host, entry) };
}

export const POKENAV_PART: EmeraldPart = {
  async special({ host, state, run, collectText }, name) {
    if (name !== "OpenPokenavForTutorial") return undefined;
    return collectText ? pauseScript(host, run, { kind: "pokenav", tutorial: "call", view: mainMenu(state, "hoenn-map") }) : "next";
  },
};
