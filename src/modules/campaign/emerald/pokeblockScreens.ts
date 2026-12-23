import { ButtonStyle } from "discord.js";
import type { OwnedPokemon } from "../../../db/repositories/PokemonRepository.js";
import { gameOf } from "../../../db/saves.js";
import { pokeblockGain } from "../../../domain/battle/engine.js";
import type { Pokeblock } from "../../../domain/battle/types.js";
import { conditionOf, feedPokeblock, MAX_SHEEN, type Condition } from "../../../domain/pokemon/condition.js";
import { NATURE_NAMES } from "../../../domain/stats.js";
import { pokeblockName } from "../../battle/battleText.js";
import { renderPokeblockCase, renderUsePokeblock } from "../../hoenn-render/pokeblock.js";
import { activeRoomOf } from "../../minigames/MinigameService.js";
import { pokemonName } from "../../pokemon/presentPokemon.js";
import { spindaPic } from "../../sprites/spinda.js";
import { componentEmoji } from "../../ui/v2.js";
import { pagedSelect, row, selectMenu } from "../../ui/picker.js";
import { resumeScript } from "../engine.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import { berryBag, berryRows, ownedBerries } from "./berryScreens.js";
import { FLAVOR_NAMES, FLAVORS, movePokeblock, pokeblockFeel, pokeblockLevel } from "./pokeblockData.js";
import { feedContestLady } from "./contestLady.js";
import { fillFeeder } from "./safari.js";
import { press, screenId, type EmeraldScreen, type EmeraldView } from "./screen.js";

/** ChooseBerryForMachine: o bolso de Berries aberto para o Berry Blender (sem voltar: no jogo o B não fecha a mochila aqui). */
export const blenderScreen: EmeraldScreen<"blender"> = {
  async view(session, pause) {
    const owned = await ownedBerries(session);
    const cursor = Math.max(0, owned.findIndex((berry) => berry.item === pause.item));
    const chosen = owned[cursor];
    return {
      text: "🌀 Ligando o Berry Blender. Escolha uma Berry da mochila para pôr nele.",
      image: { png: await berryBag(session, owned, cursor), name: "berries.png", description: "O bolso de Berries" },
      rows: chosen ? [...berryRows(session, owned, cursor), row(press(session, "Usar " + chosen.name, ["ok", chosen.item], ButtonStyle.Success))] : [row(press(session, "Voltar", ["no"]))],
    };
  },
  async act(session, pause, [verb, item], [picked]) {
    if (verb === "sel" || verb === "go") {
      pause.item = verb === "sel" ? picked! : item!;
      return;
    }
    const berry = (await ownedBerries(session)).find((owned) => verb === "ok" && owned.item === item)?.item;
    if (verb === "ok" && !berry) return { notice: "Essa Berry não está mais na mochila." };
    if (berry && activeRoomOf(session.userId)) return { notice: "Você já está em outra sala de minijogo." };
    const { npcs } = pause;
    await resumeScript(session.host);
    return berry ? { blender: { berry, npcs } } : undefined;
  },
};

type CasePause = Extract<ScriptPause, { kind: "pokeblocks" }>;

/** sConditionNames, na ordem em que o jogo conta o que melhorou (a volta do gráfico). */
const CONDITION_NAMES = [["cool", "O ESTILO"], ["tough", "A FORÇA"], ["smart", "A INTELIGÊNCIA"], ["cute", "A FOFURA"], ["beauty", "A BELEZA"]] as const satisfies readonly (readonly [Condition, string])[];

const colorName = (block: Pokeblock) => {
  const name = pokeblockName(block.color).replace(/^Pokéblock /, "");
  return name[0]!.toUpperCase() + name.slice(1);
};
const flavorsOf = (block: Pokeblock) => FLAVORS.flatMap((flavor, index) => (block[flavor] > 0 ? [FLAVOR_NAMES[index] + " " + block[flavor]] : [])).join(" · ") || "Sem sabor";

/** Quem pode comer: a equipe sem os ovos (GetPartyIdFromSelectionId). */
const eaters = async (session: Session): Promise<OwnedPokemon[]> => (await session.container.pokemon.party(session.userId)).filter((owned) => !owned.data.isEgg);

export function frontPic(session: Session, owned: OwnedPokemon): string {
  const { sprites } = session.container;
  const { data } = owned;
  const pokemon = sprites.getPokemon(data.species);
  const form = pokemon && (sprites.findForm(pokemon, data.form) ?? sprites.findForm(pokemon));
  const resolved = pokemon && form && sprites.resolve({ pokemon, form }, { facing: "front", shiny: data.shiny, gender: data.gender, animated: false, versionGroup: gameOf(session.userId) });
  return resolved ? spindaPic(resolved.path, data, "front") : "";
}

async function caseView(session: Session, pause: CasePause): Promise<EmeraldView> {
  const blocks = session.state.pokeblocks ?? [];
  const cursor = Math.max(0, Math.min(pause.cursor ?? 0, blocks.length));
  const chosen = blocks[cursor];
  const swapping = pause.swap !== undefined && blocks[pause.swap] ? pause.swap : undefined;
  const image = await renderPokeblockCase({
    blocks: blocks.map((block) => ({ name: colorName(block), level: pokeblockLevel(block) })),
    cursor,
    swap: swapping,
    flavorNames: FLAVOR_NAMES,
    info: chosen && { flavors: FLAVORS.map((flavor) => chosen[flavor] > 0), feel: pokeblockFeel(chosen) },
    ...(pause.toss && chosen ? { message: "Jogar fora este " + pokeblockName(chosen.color) + "?", yesno: true } : {}),
  });
  const view = (text: string, rows: EmeraldView["rows"]): EmeraldView => ({ text, image: { png: image, name: "pokeblock-case.png", description: "O Pokéblock Case" }, rows });
  if (pause.toss && chosen) return view("Jogar fora este **" + pokeblockName(chosen.color) + "**?", [row(press(session, "Jogar fora", ["toss-yes"], ButtonStyle.Danger), press(session, "Não", ["back"]))]);
  const options = blocks.map((block, index) => ({ label: colorName(block) + " · Nv. " + pokeblockLevel(block), value: String(index), description: flavorsOf(block) + " · Textura " + pokeblockFeel(block) }));
  const select = () => {
    const places = swapping === undefined ? options : [...options, { label: "No fim da lista", value: String(options.length), description: "Depois de todos os outros" }];
    const { menu, page, pages } = pagedSelect(screenId(session, "sel"), swapping === undefined ? "Escolha o Pokéblock" : "Pôr na frente de qual?", places, swapping === undefined ? cursor : Math.min(cursor, places.length - 1));
    const turn = (label: string, to: number) => press(session, label, ["go", to * 25], ButtonStyle.Secondary, to < 0 || to >= pages);
    return [row(menu), ...(pages > 1 ? [row(turn("◀ Página", page - 1), turn("Página ▶", page + 1))] : [])];
  };
  if (swapping !== undefined) return view("Mudando **" + colorName(blocks[swapping]!) + "** de lugar: na frente de qual ele fica?", [...select(), row(press(session, "Deixar onde está", ["back"]))]);
  const close = press(session, "Guardar o estojo", ["no"]);
  if (!chosen) return view(blocks.length ? "O que fazer com os Pokéblocks?" : "O Pokéblock Case está vazio. Faça Pokéblocks com Berries no Berry Blender.", [...(blocks.length ? select() : []), row(close)]);
  const text = "**" + pokeblockName(chosen.color) + "** · Nv. " + pokeblockLevel(chosen) + "\n" + flavorsOf(chosen) + " · Textura " + pokeblockFeel(chosen);
  const actions =
    pause.where === "field"
      ? [press(session, "Usar", ["use"], ButtonStyle.Success), press(session, "Mudar de lugar", ["swap"], ButtonStyle.Secondary, blocks.length < 2), press(session, "Jogar fora", ["toss"], ButtonStyle.Danger), close]
      : [press(session, pause.where === "feeder" ? "Pôr no comedouro" : "Dar este", ["ok", cursor], ButtonStyle.Success), close];
  return view(text, [...select(), row(...actions)]);
}

async function giveView(session: Session, pause: CasePause): Promise<EmeraldView> {
  const give = pause.give!;
  const party = await eaters(session);
  const index = Math.max(0, party.findIndex((owned) => owned.id === give.pokemonId));
  const owned = party[index];
  const block = session.state.pokeblocks?.[pause.cursor ?? 0];
  if (!owned || (!block && !give.ate)) return { text: "Não tem nenhum Pokémon para comer.", rows: [row(press(session, "Voltar", ["back"]))] };
  const { container } = session;
  const { data } = owned;
  const name = pokemonName(container, data);
  const condition = conditionOf(data);
  const up = give.ate && CONDITION_NAMES.filter(([key]) => condition[key] !== give.ate!.before[key]);
  const better = up?.map(([, label]) => label + " aumentou!") ?? [];
  if (up && !better.length) better.push("Nada mudou!");
  const message = up ? better[0] : give.full ? "Ele não quer comer mais…" : give.ask ? name + " recebe um POKéBLOCK?" : undefined;
  const png = await renderUsePokeblock({
    mon: { name, level: data.level, ...(data.gender === "genderless" ? {} : { gender: data.gender }), pic: frontPic(session, owned), condition, sheen: condition.sheen, nature: (NATURE_NAMES[data.nature] ?? data.nature).toUpperCase() },
    party: { size: party.length, index },
    up: up?.map(([key]) => key),
    message,
    yesno: give.ask,
  });
  const view = (text: string, rows: EmeraldView["rows"]): EmeraldView => ({ text, image: { png, name: "pokeblock.png", description: "A condição de " + name }, rows });
  if (give.ate) {
    const { gain, color } = give.ate;
    const ate = "**" + name + "** comeu o " + pokeblockName(color) + (gain > 0 ? " com gosto." : gain < 0 ? " de má vontade." : ".");
    return view([ate, ...better].join("\n"), [row(press(session, "Continuar", ["back"], ButtonStyle.Primary))]);
  }
  if (give.full) return view("**" + name + "** não quer comer mais…", [row(press(session, "Voltar", ["mon", owned.id], ButtonStyle.Primary))]);
  if (give.ask) return view("**" + name + "** recebe um " + pokeblockName(block!.color) + "?", [row(press(session, "Sim", ["feed", owned.id], ButtonStyle.Success), press(session, "Não", ["mon", owned.id]))]);
  const options = party.map((mon) => ({ label: pokemonName(container, mon.data) + " · Nv. " + mon.data.level, value: String(mon.id), description: "Natureza " + (NATURE_NAMES[mon.data.nature] ?? mon.data.nature), emoji: componentEmoji(container.emojis.pokemon(mon.data.species)) }));
  return view("Quem vai comer o **" + pokeblockName(block!.color) + "**?", [row(selectMenu(screenId(session, "mon"), "Escolha o Pokémon", options, String(owned.id))), row(press(session, "Dar a " + name, ["ask", owned.id], ButtonStyle.Success), press(session, "Voltar", ["back"]))]);
}

export const caseScreen: EmeraldScreen<"pokeblocks"> = {
  view: (session, pause) => (pause.give ? giveView(session, pause) : caseView(session, pause)),
  async act(session, pause, [verb, arg], [picked]) {
    const { state, container } = session;
    const blocks = (state.pokeblocks ??= []);
    const cursor = pause.cursor ?? 0;
    const block = blocks[cursor];
    switch (verb) {
      case "sel":
      case "go": {
        const index = Number(verb === "sel" ? picked : arg);
        if (!Number.isInteger(index) || index < 0 || index > blocks.length) return;
        if (verb === "sel" && pause.swap !== undefined) {
          pause.cursor = movePokeblock(state, pause.swap, index);
          delete pause.swap;
        } else pause.cursor = Math.min(index, blocks.length);
        return;
      }
      case "back":
        // depois de comer (ou de desistir) volta ao estojo; o Pokéblock comido já saiu dele
        delete pause.give;
        delete pause.toss;
        delete pause.swap;
        return;
      case "swap":
        if (block && pause.where === "field") pause.swap = cursor;
        return;
      case "toss":
        if (block && pause.where === "field") pause.toss = true;
        return;
      case "toss-yes":
        if (!pause.toss || !block) return;
        delete pause.toss;
        blocks.splice(cursor, 1);
        pause.cursor = Math.min(cursor, blocks.length);
        return { notice: "O " + pokeblockName(block.color) + " foi jogado fora." };
      case "use":
        if (!block || pause.where !== "field") return;
        if (!(await eaters(session)).length) return { notice: "Não tem nenhum Pokémon para comer." };
        pause.give = {};
        return;
      case "mon":
      case "ask":
        if (pause.give && !pause.give.ate) pause.give = { pokemonId: Number(picked ?? arg), ...(verb === "ask" ? { ask: true as const } : {}) };
        return;
      case "feed": {
        const owned = pause.give?.ask && (await eaters(session)).find((mon) => mon.id === Number(arg));
        if (!owned || !block) return;
        const before = conditionOf(owned.data);
        if (before.sheen >= MAX_SHEEN) {
          pause.give = { pokemonId: owned.id, full: true };
          return;
        }
        blocks.splice(cursor, 1);
        await container.pokemon.update(owned.id, { condition: feedPokeblock(owned.data, block) });
        pause.cursor = Math.min(cursor, blocks.length);
        pause.give = { pokemonId: owned.id, ate: { color: block.color, gain: pokeblockGain(owned.data.nature, block), before } };
        return;
      }
      case "ok":
      case "no": {
        if (verb === "ok" && (!block || pause.where === "field" || Number(arg) !== cursor)) return;
        // LIST_CANCEL: VAR_RESULT = 0xFFFF
        state.vars.VAR_RESULT = verb === "ok" ? cursor : 0xffff;
        if (verb === "ok") {
          state.strVars.STR_VAR_1 = pokeblockName(block!.color);
          if (pause.where === "feeder") fillFeeder(state, block!);
          else state.vars.VAR_0x8004 = feedContestLady(state, block!) ? 1 : 0;
          blocks.splice(cursor, 1);
        }
        await resumeScript(session.host);
        return;
      }
    }
  },
};
