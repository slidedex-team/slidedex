import { ITEM_NAMES_BY_ID } from "../../../domain/battle/ai/scripts.generated.js";
import { cryptoRng } from "../../../domain/pokemon/rng.js";
import { mapEntry } from "../engine.js";
import { getVar, hasFlag, pauseScript, runSilently, scriptValue, startScript, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { berries, berryConstant, berryItem, berryOf } from "./berryData.js";
import { growTrees, plantTree, seeTrees, STAGE, timesWatered, treeInFront, treesHere } from "./berryTrees.js";
import type { EmeraldPart } from "./parts.js";

/** src/berry.c e data/scripts/berry_tree.inc: o que os scripts fazem com as árvores e quem dá Berries. */

/** UpdatePerMinute (clock.c): os minutos desde a última vez, com o relógio já acertado. Um save sem as árvores as ganha aqui. */
export async function updateTrees(host: ScriptHost): Promise<void> {
  const { state } = host;
  if (!state.berryTrees) await runSilently(host, "EventScript_ResetAllBerries", mapEntry);
  state.berryTrees ??= {};
  const time = host.localTime?.();
  if (time && hasFlag(state, "FLAG_SYS_CLOCK_SET")) {
    const now = time.days * 1440 + time.hours * 60 + time.minutes;
    const passed = now - (state.berryClock ?? now);
    if (passed > 0) growTrees(state, passed, host.rng ?? cryptoRng);
    if (passed >= 0) state.berryClock = now;
  }
  seeTrees(host);
}

/** gSelectedObjectEvent: a árvore com que o jogador falou. */
function treeId(host: ScriptHost): string {
  const talked = String(getVar(host.state, "VAR_LAST_TALKED"));
  return treesHere(host).find((object) => object.id === talked)?.sight ?? "";
}

/** GetBerryCountString: uma Berry ou várias. */
const countName = (host: ScriptHost, item: string, count: number) => {
  const name = host.itemName(berryConstant(item));
  return count < 2 ? name : name.replace(/ Berry$/, " Berries");
};

/** ItemUseOutOfBattle_Berry: usar uma Berry virado para a terra fofa (IsPlayerFacingEmptyBerryTreePatch) a planta; false se não está. */
export async function plantFromBag(host: ScriptHost, item: string): Promise<boolean> {
  const { object, stage } = treeInFront(host);
  if (!object || stage !== STAGE.none || !(await host.removeItem(berryConstant(item), 1))) return false;
  chooseBerry(host.state, item);
  host.state.vars.VAR_LAST_TALKED = object.id;
  await startScript(host, "BerryTree_EventScript_ItemUsePlantBerry", mapEntry);
  return true;
}

/** Os itens que o script guarda como número (FIRST_BERRY_INDEX + sorteio do Berry Master e das floristas). */
function itemConstant(host: ScriptHost, token: string): string {
  const value = scriptValue(host, token);
  const name = typeof value === "number" && value > 0 ? ITEM_NAMES_BY_ID[value] : undefined;
  return name ? "ITEM_" + name.toUpperCase().replace(/-/g, "_") : token;
}

const ITEM_COMMANDS = new Set(["giveitem", "additem", "removeitem", "checkitem", "checkitemspace"]);

/** include/constants/items.h: as Berries que cada pessoa sorteia, contadas a partir da Cheri. */
const BERRY_RANGES: Record<string, number> = {
  FIRST_BERRY_INDEX: 133,
  NUM_BERRY_MASTER_BERRIES: 10,
  NUM_BERRY_MASTER_BERRIES_SKIPPED: 20,
  NUM_BERRY_MASTER_WIFE_BERRIES: 10,
  NUM_KIRI_BERRIES: 10,
  NUM_KIRI_BERRIES_SKIPPED: 20,
  NUM_ROUTE_114_MAN_BERRIES: 5,
  NUM_ROUTE_114_MAN_BERRIES_SKIPPED: 15,
};

/** sBerryMasterWifePhrases, em inglês e como a frase fica em português. */
const WIFE_PHRASES: readonly (readonly string[])[] = [
  ["GREAT BATTLE", "ÓTIMA BATALHA", "GRANDE BATALHA", "BATALHA ÓTIMA"],
  ["CHALLENGE CONTEST", "DESAFIO CONTEST", "DESAFIAR CONTEST", "DESAFIO CONCURSO", "DESAFIAR CONCURSO"],
  ["OVERWHELMING LATIAS", "AVASSALADORA LATIAS", "LATIAS AVASSALADORA"],
  ["COOL LATIOS", "LEGAL LATIOS", "LATIOS LEGAL"],
  ["SUPER HUSTLE"],
];

/** DidPlayerInputABerryMasterWifePhrase: 0 ou o número da frase. */
export const wifePhrase = (words: readonly string[]): number => WIFE_PHRASES.findIndex((phrases) => phrases.includes(words.map((word) => word.trim().toUpperCase()).join(" "))) + 1;

export const berryPart: EmeraldPart = {
  async command({ host, state }, op, args) {
    if (op === "setberrytree") {
      const item = /ITEM_(?!TO_BERRY)\w+_BERRY/.exec(args[1] ?? "")?.[0];
      plantTree(state, args[0]!, item ? berryItem(item) : "", Number(scriptValue(host, args[2])) || 0, false, host.rng ?? cryptoRng);
      return "next";
    }
    // o resto do que muda com o dia é de quem cuida do relógio
    if (op === "dotimebasedevents") await updateTrees(host);
    if (ITEM_COMMANDS.has(op) && args[0]) args[0] = itemConstant(host, args[0]);
    if (op === "random" || op === "addvar") args.forEach((arg, index) => (args[index] = String(BERRY_RANGES[arg] ?? arg)));
    return undefined;
  },
  async special({ host, state, run }, name, result) {
    const id = () => treeId(host);
    const tree = () => state.berryTrees?.[id()];
    const count = () => {
      const now = tree();
      state.strVars.STR_VAR_1 = now ? countName(host, now.berry, now.yield ?? 0) : "";
    };
    const read = () => {
      const now = tree();
      if (now) delete now.unseen;
      state.vars.VAR_0x8004 = now?.stage ?? STAGE.none;
      state.vars.VAR_0x8005 = now ? timesWatered(now) : 0;
      state.vars.VAR_0x8006 = now?.yield ?? 0;
      count();
    };
    switch (name) {
      case "ObjectEventInteractionGetBerryTreeData":
        read();
        return "next";
      case "ObjectEventInteractionGetBerryName":
        state.strVars.STR_VAR_1 = tree() ? host.itemName(berryConstant(tree()!.berry)) : "";
        return "next";
      case "ObjectEventInteractionGetBerryCountString":
        count();
        return "next";
      case "Bag_ChooseBerry":
        return pauseScript(host, run, { kind: "berry", purpose: "plant" });
      case "ObjectEventInteractionPlantBerryTree":
        plantTree(state, id(), berryItem(String(getVar(state, "VAR_ITEM_ID"))), STAGE.planted, true, host.rng ?? cryptoRng);
        read();
        return "next";
      case "ObjectEventInteractionWaterBerryTree": {
        const now = tree();
        if (now && now.stage < STAGE.berries) now.water = (now.water ?? 0) | (1 << (now.stage - 1));
        return "next";
      }
      case "DoWateringBerryTreeAnim":
        if (state.frames.length) state.frames.at(-1)!.avatar = "watering";
        return "next";
      case "ObjectEventInteractionPickBerryTree": {
        const now = tree();
        state.vars.VAR_0x8004 = now && (await host.addItem(berryConstant(now.berry), now.yield ?? 0)) ? 1 : 0;
        return "next";
      }
      case "ObjectEventInteractionRemoveBerryTree":
        delete state.berryTrees?.[id()];
        return "next";
      case "IncrementDailyPlantedBerries":
        state.vars.VAR_DAILY_PLANTED_BERRIES = Number(getVar(state, "VAR_DAILY_PLANTED_BERRIES")) + 1;
        return "next";
      case "IncrementDailyPickedBerries":
        state.vars.VAR_DAILY_PICKED_BERRIES = Number(getVar(state, "VAR_DAILY_PICKED_BERRIES")) + Number(getVar(state, "VAR_0x8006"));
        return "next";
      case "IsEnigmaBerryValid":
        // a Enigma Berry só vem do e-Reader (SetEnigmaBerry), que não existe aqui
        result(0);
        return "next";
      case "DoesPartyHaveEnigmaBerry": {
        const holder = (await host.party()).find((member) => member.heldItem === "enigma-berry");
        if (holder) state.strVars.STR_VAR_1 = host.itemName("ITEM_ENIGMA_BERRY");
        result(holder ? 1 : 0);
        return "next";
      }
      case "ShowEasyChatScreen":
        return Number(getVar(state, "VAR_0x8004")) === Number(scriptValue(host, "EASY_CHAT_TYPE_GOOD_SAYING")) ? pauseScript(host, run, { kind: "saying" }) : undefined;
      default:
        return undefined;
    }
  },
};

/** A Berry escolhida no Bag_ChooseBerry (ou nada: ITEM_NONE). */
export function chooseBerry(state: CampaignState, item: string | undefined): void {
  state.vars.VAR_ITEM_ID = item && berries().some((berry) => berry.item === item) ? berryConstant(item) : 0;
}
