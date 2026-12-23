import { ButtonStyle } from "discord.js";
import { itemNeedsMove } from "../../../domain/battle/items.js";
import { fieldItem, useItem } from "../../../domain/items/index.js";
import type { PokemonInstance } from "../../../domain/pokemon/types.js";
import { pyramidBagEntries, renderPyramidBag, type PyramidBagItem, type PyramidBagScreen } from "../../hoenn-render/pyramidBag.js";
import { itemMessage } from "../../items/itemFlow.js";
import { PARTY_DESCRIPTIONS, renderPartyScreen } from "../../party-render/index.js";
import { pokemonName } from "../../pokemon/presentPokemon.js";
import { hpOf, partyScreenMon } from "../../trainers/presentParty.js";
import { row, selectMenu, type Row } from "../../ui/picker.js";
import { componentEmoji } from "../../ui/v2.js";
import { resumeScript } from "../engine.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { frontierState } from "./frontier.js";
import { FRONTIER_LVL } from "./frontierParty.js";
import { addPyramidItem, compactPyramidBag, movePyramidItem, pyramidBag, removePyramidItem } from "./pyramidBag.js";
import { press, screenId, type EmeraldAnswer, type EmeraldView } from "./screen.js";

type BagPause = Extract<ScriptPause, { screen: "bag" }>;

const SACRED_ASH = "sacred-ash";

const teamOf = (session: Session): PokemonInstance[] => frontierState(session.state).team ?? [];
const nameOf = ({ container }: Session, mon: PokemonInstance) => pokemonName(container, mon);
const itemName = ({ container }: Session, item: string) => container.gameData.item(item)?.displayName ?? item;
const entriesOf = (session: Session): PyramidBagItem[] => pyramidBagEntries(session.container, pyramidBag(session.state));

async function bagImage(session: Session, screen: Omit<PyramidBagScreen, "level">, text: string, rows: Row[]): Promise<EmeraldView> {
  const { state } = session;
  const png = await renderPyramidBag({ ...screen, level: frontierState(state).lvl === FRONTIER_LVL.OPEN ? "open" : "50" });
  return { text, image: { png, name: "battle-bag.png", description: "A Battle Bag" }, rows };
}

function listView(session: Session, pause: BagPause): Promise<EmeraldView> {
  const items = entriesOf(session);
  const cursor = Math.min(pause.cursor, Math.max(0, items.length - 1));
  const item = items[cursor];
  const options = items.map((entry, index) => ({ label: entry.label + " ×" + entry.quantity, value: String(index), description: entry.description, emoji: componentEmoji(session.container.emojis.item(entry.name, "")) }));
  const pick = (placeholder: string, more: { label: string; value: string }[] = []) => row(selectMenu(screenId(session, "sel"), placeholder, [...options, ...more], pause.step === "move" ? undefined : String(cursor)));
  if (item && pause.step === "move") {
    return bagImage(session, { items, cursor: Math.min(cursor + 1, items.length), moving: cursor, info: "Mudar " + item.label + " para onde?" }, "Mudar **" + item.label + "** para onde?", [
      pick("Pôr na frente de qual?", [{ label: "No fim da bolsa", value: String(items.length) }]),
      row(press(session, "Deixar onde está", ["back"])),
    ]);
  }
  if (item && pause.step === "toss") {
    const amount = Math.max(1, Math.min(pause.amount ?? 1, item.quantity));
    const single = item.quantity === 1;
    const step = (by: number) => press(session, (by > 0 ? "+" : "−") + Math.abs(by), ["amount", amount + by], ButtonStyle.Secondary, amount + by < 1 || amount + by > item.quantity);
    const question = single ? "Tudo bem jogar fora 1 " + item.label + "?" : "Jogar fora quantos " + item.label + "?";
    return bagImage(session, { items, cursor, info: question, ...(single ? { yesno: true } : { toss: amount }) }, "**" + question + "**", [
      ...(single ? [] : [row(step(-10), step(-1), step(1), step(10))]),
      row(press(session, single ? "Jogar fora" : "Jogar fora " + amount, ["toss-yes", amount], ButtonStyle.Danger), press(session, "Não", ["back"])),
    ]);
  }
  const actions = [
    ...(pause.choose ? [] : [press(session, "Usar", ["use"], ButtonStyle.Success, !item), press(session, "Dar", ["give"], ButtonStyle.Primary, !item)]),
    press(session, "Jogar fora", ["toss"], ButtonStyle.Danger, !item),
    press(session, "Mudar de lugar", ["move"], ButtonStyle.Secondary, items.length < 2),
  ];
  return bagImage(session, { items, cursor: item ? cursor : 0, info: item?.description ?? "Voltar para o campo." }, item ? "**" + item.label + "** ×" + item.quantity + "\n" + item.description : "A Battle Bag está vazia.", [
    ...(items.length ? [pick("Escolha um item")] : []),
    row(...actions),
    row(...(pause.choose ? [] : [press(session, "Equipe", ["team"])]), press(session, "Fechar a bolsa", ["close"])),
  ]);
}

/** A tela da equipe do desafio: escolher quem recebe o item, ou o que fazer com o que cada um segura. */
async function teamView(session: Session, pause: BagPause): Promise<EmeraldView> {
  const { container } = session;
  const team = teamOf(session);
  const cursor = Math.min(pause.mon ?? 0, team.length - 1);
  const mon = team[cursor]!;
  const name = nameOf(session, mon);
  const held = mon.heldItem ? itemName(session, mon.heldItem) : undefined;
  const item = entriesOf(session)[pause.cursor];
  const screen = (message: string) =>
    renderPartyScreen(
      { versionGroup: "emerald", party: team.map((entry) => ({ ...partyScreenMon(container, entry), ...(pause.held ? { description: entry.heldItem ? PARTY_DESCRIPTIONS.have : PARTY_DESCRIPTIONS.dontHave } : {}) })), cursor, message },
      { scale: 3 },
    );
  const pick = row(
    selectMenu(
      screenId(session, "mon"),
      "Escolha um Pokémon",
      team.map((entry, index) => {
        const { hp, maxHp } = hpOf(container, entry);
        return { label: nameOf(session, entry) + " · Nv. " + entry.level + " · " + hp + "/" + maxHp + " HP", value: String(index), description: entry.heldItem ? "Segura: " + itemName(session, entry.heldItem) : "Não segura nada", emoji: componentEmoji(container.emojis.pokemon(entry.species)) };
      }),
      String(cursor),
    ),
  );
  const view = async (text: string, message: string, rows: Row[]): Promise<EmeraldView> => ({ text, image: { png: await screen(message), name: "equipe.png", description: "A equipe do desafio" }, rows });
  const back = press(session, "Voltar", ["back"]);
  if (item && pause.step === "use") return view("Usar **" + item.label + "** em qual Pokémon?", "Usar em qual POKéMON?", [pick, row(press(session, "Usar em " + name, ["use-on", cursor], ButtonStyle.Success), back)]);
  if (item && pause.step === "slot") {
    return view("Restaurar o PP de qual golpe de **" + name + "**?", "Restaurar qual golpe?", [
      row(...mon.moves.map((slot, index) => press(session, (container.gameData.move(slot.move)?.displayName ?? slot.move) + " (" + slot.pp + " PP)", ["use-on", cursor, index]))),
      row(back),
    ]);
  }
  if (item && pause.step === "give") {
    const text = held ? "**" + name + "** já segura um **" + held + "**. Trocar pelo **" + item.label + "**?" : "Dar **" + item.label + "** a qual Pokémon?";
    return view(text, "Dar a qual POKéMON?", [pick, row(press(session, held ? "Trocar os itens" : "Dar a " + name, ["give-to", cursor], ButtonStyle.Success), back)]);
  }
  if (held && pause.step === "toss-held") return view("Jogar fora o **" + held + "** que " + name + " segura?", "Jogar fora este item?", [row(press(session, "Jogar fora", ["toss-held-yes", cursor], ButtonStyle.Danger), press(session, "Não", ["team"]))]);
  const actions = [
    press(session, held ? "Tirar o " + held : "Tirar o item", ["take", cursor], ButtonStyle.Primary, !held),
    ...(pause.held ? [press(session, "Jogar fora", ["toss-held"], ButtonStyle.Danger, !held)] : [press(session, "Pôr na frente", ["lead", cursor], ButtonStyle.Secondary, cursor === 0)]),
    press(session, pause.held ? "Voltar" : "Voltar à bolsa", [pause.held ? "close" : "back"]),
  ];
  return view("**" + name + "** " + (held ? "segura um **" + held + "**." : "não está segurando nada."), "Escolha um POKéMON.", [pick, row(...actions)]);
}

export const pyramidBagView = (session: Session, pause: BagPause): Promise<EmeraldView> => (pause.step && !["toss", "move"].includes(pause.step) && teamOf(session).length ? teamView(session, pause) : listView(session, pause));

/** ItemUseOutOfBattle_*: o item gasto sai da bolsa e a equipe do desafio fica com o efeito. */
function useOn(session: Session, pause: BagPause, item: string, index: number, moveIndex?: number): EmeraldAnswer {
  const { container, state } = session;
  const team = teamOf(session);
  // Task_SacredAshLoop: o efeito passa por todos
  const targets = item === SACRED_ASH ? team.map((_, at) => at) : [index];
  const lines: string[] = [];
  for (const at of targets) {
    const mon = team[at];
    if (!mon) continue;
    const result = useItem(container.gameData, mon, item, moveIndex === undefined ? {} : { moveIndex });
    if (result.reason === "needs-move") {
      pause.step = "slot";
      return {};
    }
    if (!result.ok) continue;
    team[at] = result.pokemon;
    lines.push(...result.messages.map((message) => itemMessage(container, nameOf(session, mon), message)));
  }
  if (!lines.length) return { notice: "Não teria nenhum efeito." };
  removePyramidItem(state, item, 1, pause.cursor);
  toList(session, pause);
  return { notice: lines.join("\n") };
}

function toList(session: Session, pause: BagPause): void {
  compactPyramidBag(session.state);
  delete pause.step;
  delete pause.amount;
  pause.cursor = Math.max(0, Math.min(pause.cursor, entriesOf(session).length - 1));
}

export async function pyramidBagAct(session: Session, pause: BagPause, [verb, first, second]: string[], [picked]: string[]): Promise<EmeraldAnswer | void> {
  const { container, state } = session;
  const slots = pyramidBag(state);
  const slot = slots[pause.cursor];
  const team = teamOf(session);
  const field = !pause.choose && !pause.held;
  const index = Number(picked ?? first);
  const mon = team[index];
  const full = { notice: "A bolsa está cheia. Não deu para tirar o item do Pokémon." };
  switch (verb) {
    case "sel":
      if (!Number.isInteger(index) || index < 0 || index > slots.length) return;
      if (pause.step === "move") {
        pause.cursor = movePyramidItem(state, pause.cursor, index);
        delete pause.step;
      } else if (slots[index]) pause.cursor = index;
      return;
    case "back":
      if (pause.step === "slot") pause.step = "use";
      else toList(session, pause);
      return;
    case "team":
      if (!pause.choose) pause.step = "team";
      return;
    case "mon":
      if (mon) pause.mon = index;
      return;
    case "move":
      if (slot && !pause.held) pause.step = "move";
      return;
    case "toss":
      if (!slot || pause.held) return;
      pause.step = "toss";
      pause.amount = 1;
      return;
    case "amount":
      if (pause.step === "toss" && slot) pause.amount = Math.max(1, Math.min(index, slot.quantity));
      return;
    case "toss-yes": {
      if (pause.step !== "toss" || !slot || !removePyramidItem(state, slot.item, index, pause.cursor)) return;
      toList(session, pause);
      return { notice: "Você jogou fora " + index + " " + itemName(session, slot.item) + "." };
    }
    case "use":
      if (!slot || !field) return;
      // BagAction_UseOnField: Dad's advice
      if (!fieldItem(slot.item, "emerald")) return { notice: "Conselho do PAPAI… " + session.playerName + ", tudo tem sua hora e lugar!" };
      if (slot.item === SACRED_ASH) return useOn(session, pause, slot.item, 0);
      pause.step = "use";
      pause.mon ??= 0;
      return;
    case "use-on":
      if (!slot || !field || !mon) return;
      pause.mon = index;
      return useOn(session, pause, slot.item, index, second === undefined ? undefined : Number(second));
    case "give":
      if (!slot || !field) return;
      pause.step = "give";
      pause.mon ??= 0;
      return;
    case "give-to": {
      if (pause.step !== "give" || !slot || !mon) return;
      const before = mon.heldItem;
      const { item } = slot;
      removePyramidItem(state, item, 1, pause.cursor);
      if (before && !addPyramidItem(state, before, 1)) {
        addPyramidItem(state, item, 1);
        return full;
      }
      mon.heldItem = item;
      toList(session, pause);
      const name = nameOf(session, mon);
      return { notice: before ? "O " + itemName(session, before) + " foi tirado e trocado pelo " + itemName(session, item) + "." : name + " recebeu o " + itemName(session, item) + " para segurar." };
    }
    case "take": {
      if (pause.step !== "team" || !mon?.heldItem) return;
      const item = mon.heldItem;
      if (!addPyramidItem(state, item, 1)) return full;
      mon.heldItem = null;
      return { notice: "Você recebeu o " + itemName(session, item) + " de " + nameOf(session, mon) + "." };
    }
    case "toss-held":
      if (pause.held) pause.step = "toss-held";
      return;
    case "toss-held-yes": {
      if (pause.step !== "toss-held" || !mon?.heldItem) return;
      const item = mon.heldItem;
      mon.heldItem = null;
      pause.step = "team";
      return { notice: "O " + itemName(session, item) + " foi jogado fora." };
    }
    case "lead":
      if (pause.step !== "team" || !field || !mon) return;
      [team[0], team[index]] = [mon, team[0]!];
      pause.mon = 0;
      return { notice: nameOf(session, mon) + " agora vai na frente." };
    case "close":
      if (field) state.script = undefined;
      else await resumeScript(session.host);
      return;
  }
}
