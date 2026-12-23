import { randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import type { ScriptHost } from "../script.js";
import type { BerryTree, CampaignState } from "../state.js";
import type { WorldObject } from "../world.js";
import { berryOf, type Berry } from "./berryData.js";
import { DELTA_OF } from "./facing.js";

/** src/berry.c: as árvores de Berry de Hoenn, que crescem com o relógio do jogador. */

export const BERRY_TREE_GFX = "OBJ_EVENT_GFX_BERRY_TREE";
/** BERRY_STAGE_* */
export const STAGE = { none: 0, planted: 1, sprouted: 2, taller: 3, flowering: 4, berries: 5 } as const;
const NUM_WATER_STAGES = 4;

const minutesOf = (berry: Berry) => berry.hours * 60;
export const timesWatered = (tree: BerryTree) => [1, 2, 4, 8].filter((bit) => (tree.water ?? 0) & bit).length;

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

export const treesHere = (host: Pick<ScriptHost, "world" | "state">): WorldObject[] => host.world.maps[host.state.map]?.objects.filter((object) => object.gfx === BERRY_TREE_GFX) ?? [];

/** SetBerryTreesSeen: as árvores na tela do GBA em volta do jogador podem crescer. */
export function seeTrees(host: Pick<ScriptHost, "world" | "state">): void {
  const { player, berryTrees } = host.state;
  if (!berryTrees) return;
  for (const object of treesHere(host)) {
    if (Math.abs(object.x - player.x) <= 7 && Math.abs(object.y - player.y) <= 4) delete berryTrees[object.sight ?? ""]?.unseen;
  }
}

/** SetBerryTreeGraphics: o desenho da planta na fase dela; a terra vazia não tem desenho. */
export function berryTreeGfx(state: Pick<CampaignState, "berryTrees">, object: Pick<WorldObject, "sight">): string {
  const tree = state.berryTrees?.[object.sight ?? ""];
  return tree ? "BERRY_TREE_" + tree.berry.replace(/-berry$/, "").toUpperCase() + "/" + tree.stage : BERRY_TREE_GFX;
}

/** A folha com a paleta de cada fase ("BERRY_TREE_ORAN" -> assets/hoenn/berries/oran.png). */
export const treeSheet = (gfx: string): string => "assets/hoenn/berries/" + gfx.replace("BERRY_TREE_", "").toLowerCase() + ".png";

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

/** A árvore logo na frente do jogador e a fase dela. */
export function treeInFront(host: Pick<ScriptHost, "world" | "state">): { object?: WorldObject; stage: number } {
  const [dx, dy] = DELTA_OF[host.state.player.facing];
  const object = treesHere(host).find((entry) => entry.x === host.state.player.x + dx && entry.y === host.state.player.y + dy);
  return { ...(object ? { object } : {}), stage: host.state.berryTrees?.[object?.sight ?? ""]?.stage ?? STAGE.none };
}

/** TryToWaterBerryTree: a da frente está crescendo. */
export const waterableTree = (host: Pick<ScriptHost, "world" | "state">): WorldObject | undefined => {
  const { object, stage } = treeInFront(host);
  return stage > STAGE.none && stage < STAGE.berries ? object : undefined;
};
