import { ButtonStyle } from "discord.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { renderFactoryScreen, type FactoryMon, type FactoryScreen } from "../../hoenn-render/factory.js";
import { PAGE_BUTTONS, summaryMon } from "../../pokemon/summary.js";
import { renderSummaryScreen } from "../../summary-render/index.js";
import type { Row } from "../../ui/picker.js";
import { row, selectMenu } from "../../ui/picker.js";
import { componentEmoji } from "../../ui/v2.js";
import { resumeScript } from "../engine.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { facilityMons } from "./battleTents.js";
import { FACTORY_PARTY_SIZE, sameSpecies, toggleRental } from "./factory.js";
import { frontierState, rentalTeam, rentTeam, swapRental } from "./frontier.js";
import { press, screenId, type EmeraldAnswer, type EmeraldView } from "./screen.js";

type RentPause = Extract<ScriptPause, { screen: "rent" }>;
type SwapPause = Extract<ScriptPause, { screen: "swap" }>;

const upper = (text: string) => text.toUpperCase().replaceAll("POKÉMON", "POKéMON");

function factoryMon({ container }: Session, data: PokemonInstance): FactoryMon {
  const species = container.gameData.species(data.species)!;
  return { species: data.species, gender: data.gender, shiny: data.shiny, personality: data.personality ?? 0, name: upper(species.displayName), category: upper(container.text.genus(species) ?? "") };
}

const nameOf = ({ container }: Session, data: PokemonInstance) => container.gameData.species(data.species)?.displayName ?? "?";

async function drawn(session: Session, screen: FactoryScreen, text: string, rows: Row[]): Promise<EmeraldView> {
  const png = await renderFactoryScreen(screen, { sprites: session.container.sprites });
  return { text, image: { png, name: "factory.png", description: "A tela da Battle Factory" }, rows };
}

function pick(session: Session, mons: readonly PokemonInstance[], cursor: number, note: (index: number) => string | undefined): Row {
  const { container } = session;
  return row(
    selectMenu(
      screenId(session, "sel"),
      "Escolha um Pokémon",
      mons.map((mon, index) => ({ label: nameOf(session, mon), value: String(index), description: note(index), emoji: componentEmoji(container.emojis.pokemon(mon.species)) })),
      String(cursor),
    ),
  );
}

/** ShowPokemonSummaryScreen (SUMMARY_MODE_LOCK_MOVES), com as páginas e os golpes. */
async function summaryView(session: Session, data: PokemonInstance, { page, move }: NonNullable<RentPause["summary"]>): Promise<EmeraldView> {
  const { container, trainer } = session;
  const owner = { name: session.playerName, gender: trainer.gender === "female" ? ("female" as const) : ("male" as const), otId: container.game.otId(trainer) };
  const mon = summaryMon(container, { id: 0, index: 0, ownerId: session.userId, partySlot: null, data } as never, "emerald", owner);
  const png = await renderSummaryScreen({ versionGroup: "emerald", page, moveCursor: move ?? 0, mon }, { scale: 3, sprites: container.sprites });
  const pages = PAGE_BUTTONS.emerald;
  const current = pages.find((entry) => entry.page === page || entry.detail === page)!;
  const moves = current.detail ? data.moves.map((slot, index) => press(session, container.gameData.move(slot.move)?.displayName ?? slot.move, ["page", current.detail!, index], page === current.detail && index === move ? ButtonStyle.Primary : ButtonStyle.Secondary)) : [];
  return {
    text: "Resumo de **" + nameOf(session, data) + "**",
    image: { png, name: "resumo.png", description: "Resumo de " + nameOf(session, data) },
    rows: [
      row(...pages.map((entry) => press(session, entry.label, ["page", entry.page], entry === current ? ButtonStyle.Primary : ButtonStyle.Secondary, entry.page === page)), press(session, "Voltar", ["back"])),
      ...(moves.length ? [row(...moves)] : []),
    ],
  };
}

function actSummary(pause: RentPause | SwapPause, [verb, page, move]: string[]): boolean {
  if (verb === "page" && PAGE_BUTTONS.emerald.some((entry) => entry.page === page || entry.detail === page)) pause.summary = { page: page as NonNullable<RentPause["summary"]>["page"], ...(move === undefined ? {} : { move: Number(move) }) };
  else if (verb === "back") delete pause.summary;
  else return false;
  return true;
}

const SELECT_INFO = ["Escolha o 1º POKéMON.", "Escolha o 2º POKéMON.", "Escolha o 3º POKéMON."];

export async function rentView(session: Session, pause: RentPause): Promise<EmeraldView> {
  const mons = rentalTeam(session.host, frontierState(session.state).rentals ?? []);
  const { cursor, chosen } = pause;
  const current = mons[cursor]!;
  if (pause.summary) return summaryView(session, current, pause.summary);
  const drawable = mons.map((mon) => factoryMon(session, mon));
  const base = { title: "ALUGUEL", mons: drawable.map((mon, index) => ({ mon, selected: chosen.includes(index) })), cursor };
  const names = chosen.map((position) => nameOf(session, mons[position]!));
  if (chosen.length === FACTORY_PARTY_SIZE)
    return drawn(session, { ...base, info: "Estes três POKéMON?", shown: chosen.map((position) => drawable[position]!), menu: { options: ["SIM", "NÃO"], cursor: 0 } }, "Vai alugar **" + names.join("**, **") + "**?", [
      row(press(session, "Sim", ["yes"], ButtonStyle.Success), press(session, "Não", ["no"])),
    ]);
  const rented = chosen.includes(cursor);
  const info = pause.same ? "Não pode ter POKéMON iguais." : SELECT_INFO[chosen.length]!;
  const menu = pause.open && !pause.same ? { menu: { options: ["RESUMO", rented ? "DEVOLVER" : "ALUGAR", "OUTROS"], cursor: 1 } } : {};
  return drawn(session, { ...base, info, ...(pause.open ? { shown: [drawable[cursor]!] } : {}), ...menu }, chosen.length ? "Escolhidos: **" + names.join("**, **") + "**" : "Escolha os três Pokémon que vai alugar.", [
    pick(session, mons, cursor, (index) => (chosen.includes(index) ? chosen.indexOf(index) + 1 + "º escolhido" : undefined)),
    row(
      press(session, (rented ? "Devolver " : "Alugar ") + nameOf(session, current), ["rent"], rented ? ButtonStyle.Danger : ButtonStyle.Success),
      press(session, "Resumo", ["page", "info"], ButtonStyle.Primary),
    ),
  ]);
}

export async function rentAct(session: Session, pause: RentPause, args: string[], [picked]: string[]): Promise<EmeraldAnswer | void> {
  const [verb] = args;
  if (actSummary(pause, args)) return;
  const rentals = frontierState(session.state).rentals ?? [];
  delete pause.same;
  if (verb === "sel" && rentals[Number(picked)]) {
    pause.cursor = Number(picked);
    pause.open = true;
  } else if (verb === "rent" && pause.chosen.length < FACTORY_PARTY_SIZE) {
    if (!pause.chosen.includes(pause.cursor) && sameSpecies(facilityMons(session.state), rentals, pause.chosen, pause.cursor)) {
      Object.assign(pause, { open: true, same: true });
      return;
    }
    pause.chosen = toggleRental(pause.chosen, pause.cursor);
    delete pause.open;
  } else if (verb === "no") pause.chosen = pause.chosen.slice(0, FACTORY_PARTY_SIZE - 1);
  else if (verb === "yes" && pause.chosen.length === FACTORY_PARTY_SIZE) {
    rentTeam(session.host, pause.chosen);
    await resumeScript(session.host);
  }
}

export async function swapView(session: Session, pause: SwapPause): Promise<EmeraldView> {
  const mons = rentalTeam(session.host, frontierState(session.state).rentals ?? []);
  const taking = pause.give !== undefined;
  const side = taking ? mons.slice(FACTORY_PARTY_SIZE) : mons.slice(0, FACTORY_PARTY_SIZE);
  const current = side[pause.cursor]!;
  if (pause.summary) return summaryView(session, current, pause.summary);
  const drawable = side.map((mon) => factoryMon(session, mon));
  const base = { title: "TROCA", mons: drawable.map((mon) => ({ mon, selected: true })), cursor: pause.cursor };
  const actions = { ...(taking ? { swap: "OUTRO {PKMN}" } : {}), cancel: "CANCELAR" };
  const yesNo = { options: ["SIM", "NÃO"], cursor: 0 };
  const cancel = press(session, "Cancelar", ["quit"]);
  if (pause.quit)
    return drawn(session, { ...base, info: "Desistir da troca?", menu: yesNo }, "Quer desistir da troca?", [row(press(session, "Sim", ["leave"], ButtonStyle.Danger), press(session, "Não", ["stay"]))]);
  const select = pick(session, side, pause.cursor, () => undefined);
  const shown = pause.open ? { shown: [drawable[pause.cursor]!] } : {};
  if (!taking)
    return drawn(session, { ...base, info: "Escolha quem vai trocar.", ...shown, ...(pause.open ? { menu: { options: ["RESUMO", "TROCAR", "OUTRO"], cursor: 1 } } : { actions }) }, "Escolha qual dos seus Pokémon vai trocar.", [
      select,
      row(press(session, "Trocar " + nameOf(session, current), ["give"], ButtonStyle.Success), press(session, "Resumo", ["page", "info"], ButtonStyle.Primary), cancel),
    ]);
  const own = nameOf(session, mons[pause.give!]!);
  if (pause.open && !pause.same)
    return drawn(session, { ...base, info: "Aceitar este POKéMON?", ...shown, menu: yesNo }, "Trocar **" + own + "** por **" + nameOf(session, current) + "**?", [row(press(session, "Sim", ["take"], ButtonStyle.Success), press(session, "Não", ["stay"]))]);
  return drawn(session, { ...base, info: pause.same ? "Já tem um igual na equipe." : "Escolha quem vai aceitar.", ...shown, actions }, "Escolha o Pokémon do último adversário que vai entrar no lugar de **" + own + "**.", [
    select,
    row(press(session, "Trocar outro Pokémon", ["own"]), cancel),
  ]);
}

export async function swapAct(session: Session, pause: SwapPause, args: string[], [picked]: string[]): Promise<EmeraldAnswer | void> {
  const [verb] = args;
  if (pause.give === undefined && actSummary(pause, args)) return;
  const { rentals = [] } = frontierState(session.state);
  const { vars } = session.state;
  delete pause.same;
  if (verb === "sel" && Number(picked) >= 0 && Number(picked) < FACTORY_PARTY_SIZE) {
    pause.cursor = Number(picked);
    pause.open = true;
    // Swap_AlreadyHasSameSpecies: contra os que ficam na equipe
    if (pause.give !== undefined && sameSpecies(facilityMons(session.state), rentals, [0, 1, 2].filter((own) => own !== pause.give), FACTORY_PARTY_SIZE + pause.cursor)) pause.same = true;
  } else if (verb === "give" && pause.give === undefined) Object.assign(pause, { give: pause.cursor, cursor: 0, open: false });
  else if (verb === "own") {
    delete pause.give;
    Object.assign(pause, { cursor: 0, open: false });
  } else if (verb === "quit") Object.assign(pause, { quit: true, open: false });
  else if (verb === "stay") Object.assign(pause, { quit: false, open: false });
  else if (verb === "leave" && pause.quit) {
    vars.VAR_RESULT = 1;
    await resumeScript(session.host);
  } else if (verb === "take" && pause.give !== undefined && pause.open && !sameSpecies(facilityMons(session.state), rentals, [0, 1, 2].filter((own) => own !== pause.give), FACTORY_PARTY_SIZE + pause.cursor)) {
    swapRental(session.host, pause.give, pause.cursor);
    vars.VAR_RESULT = 0;
    await resumeScript(session.host);
  }
}
