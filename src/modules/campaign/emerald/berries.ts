import { ITEM_NAMES_BY_ID } from "../../../domain/battle/ai/scripts.generated.js";
import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { mapEntry } from "../engine.js";
import { getVar, hasFlag, pauseScript, runSilently, scriptValue, type ScriptHost } from "../script.js";
import type { BerryTree, CampaignState } from "../state.js";
import type { WorldObject } from "../world.js";
import { berries, berryConstant, berryItem, berryOf, type Berry } from "./berryData.js";
import { DELTA_OF } from "./facing.js";
import type { EmeraldPart } from "./parts.js";

/** src/berry.c: as árvores de Berry de Hoenn, que crescem com o relógio do jogador. */

export const BERRY_TREE_GFX = "OBJ_EVENT_GFX_BERRY_TREE";
/** BERRY_STAGE_* */
export const STAGE = { none: 0, planted: 1, sprouted: 2, taller: 3, flowering: 4, berries: 5 } as const;
const NUM_WATER_STAGES = 4;

const minutesOf = (berry: Berry) => berry.hours * 60;
const timesWatered = (tree: BerryTree) => [1, 2, 4, 8].filter((bit) => (tree.water ?? 0) & bit).length;

/** CalcBerryYieldInternal: quanto mais fases regadas, mais perto do máximo da Berry. */
export function berryYield(berry: Berry, watered: number, rng: Rng): number {
  if (!watered) return berry.min;
  const low = (berry.max - berry.min) * (watered - 1);
  const high = (berry.max - berry.min) * watered;
  const roll = low + (randomCall(rng) % (high - low + 1));
  return berry.min + Math.floor(roll / NUM_WATER_STAGES) + (roll % NUM_WATER_STAGES >= NUM_WATER_STAGES / 2 ? 1 : 0);
}

/** PlantBerryTree: `seen` é falso nas do começo do jogo, que ficam paradas até o jogador ver (stopGrowth). */
export function plantTree(state: CampaignState, id: string, item: string, stage: number, seen: boolean, rng: Rng): void {
  const berry = berryOf(item);
  const trees = (state.berryTrees ??= {});
  if (!berry || !stage) {
    delete trees[id];
    return;
  }
  trees[id] = { berry: item, stage, minutes: minutesOf(berry) * (stage === STAGE.berries ? 4 : 1), ...(stage === STAGE.berries ? { yield: berryYield(berry, 0, rng) } : {}), ...(seen ? {} : { unseen: true as const }) };
}

/** BerryTreeTimeUpdate */
export function growTrees(state: CampaignState, minutes: number, rng: Rng): void {
  const trees = state.berryTrees ?? {};
  for (const [id, tree] of Object.entries(trees)) {
    const berry = berryOf(tree.berry);
    if (!berry || tree.unseen) continue;
    const stage = minutesOf(berry);
    if (minutes >= stage * 71) {
      delete trees[id];
      continue;
    }
    let left = minutes;
    while (left > 0) {
      if (tree.minutes > left) {
        tree.minutes -= left;
        break;
      }
      left -= tree.minutes;
      tree.minutes = stage;
      if (tree.stage === STAGE.berries) {
        // caiu do pé e brotou de novo; na décima vez a árvore some
        tree.regrown = (tree.regrown ?? 0) + 1;
        if (tree.regrown === 10) {
          delete trees[id];
          break;
        }
        delete tree.water;
        delete tree.yield;
        tree.stage = STAGE.sprouted;
        continue;
      }
      if (tree.stage === STAGE.flowering) tree.yield = berryYield(berry, timesWatered(tree), rng);
      tree.stage++;
      if (tree.stage === STAGE.berries) tree.minutes *= 4;
    }
  }
}

const treesHere = (host: Pick<ScriptHost, "world" | "state">): WorldObject[] => host.world.maps[host.state.map]?.objects.filter((object) => object.gfx === BERRY_TREE_GFX) ?? [];

/** SetBerryTreesSeen: as árvores na tela do GBA em volta do jogador podem crescer. */
export function seeTrees(host: Pick<ScriptHost, "world" | "state">): void {
  const { player, berryTrees } = host.state;
  if (!berryTrees) return;
  for (const object of treesHere(host)) {
    if (Math.abs(object.x - player.x) <= 7 && Math.abs(object.y - player.y) <= 4) delete berryTrees[object.sight ?? ""]?.unseen;
  }
}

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

/** SetBerryTreeGraphics: o desenho da planta na fase dela; a terra vazia não tem desenho. */
export function berryTreeGfx(state: Pick<CampaignState, "berryTrees">, object: Pick<WorldObject, "sight">): string {
  const tree = state.berryTrees?.[object.sight ?? ""];
  return tree ? "BERRY_TREE_" + tree.berry.replace(/-berry$/, "").toUpperCase() + "/" + tree.stage : BERRY_TREE_GFX;
}

/** O primeiro quadro de cada fase (sAnim_BerryTreeStage0 a 4) na folha de 9 da Berry. */
export const TREE_FRAMES = [0, 0, 1, 3, 5, 7] as const;

/** Como a planta aparece no menu do mapa. */
export function berryTreeLabel(state: Pick<CampaignState, "berryTrees">, object: Pick<WorldObject, "sight">): [label: string, emoji: string] {
  const tree = state.berryTrees?.[object.sight ?? ""];
  if (!tree) return ["Terra fofa", "🟤"];
  const name = tree.berry.replace(/(^|-)(\w)/g, (_, dash: string, letter: string) => (dash ? " " : "") + letter.toUpperCase());
  const label = ["", name + " plantada", "Broto de " + name, "Pé de " + name, "Flores de " + name, name + " no pé"][tree.stage]!;
  return [label, tree.stage === STAGE.berries ? "item:" + tree.berry : tree.stage === STAGE.flowering ? "🌼" : "🌱"];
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

/** A árvore logo na frente do jogador. */
export function treeInFront(host: Pick<ScriptHost, "world" | "state">): WorldObject | undefined {
  const [dx, dy] = DELTA_OF[host.state.player.facing];
  return treesHere(host).find((object) => object.x === host.state.player.x + dx && object.y === host.state.player.y + dy);
}

/** TryToWaterBerryTree: a da frente está crescendo. */
export const waterableTree = (host: Pick<ScriptHost, "world" | "state">): WorldObject | undefined => {
  const object = treeInFront(host);
  const stage = host.state.berryTrees?.[object?.sight ?? ""]?.stage ?? STAGE.none;
  return stage > STAGE.none && stage < STAGE.berries ? object : undefined;
};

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
      const item = /ITEM_\w+_BERRY/.exec(args[1] ?? "")?.[0];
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
