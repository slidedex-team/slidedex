import { behaviorName } from "../engine.js";
import { getVar, step, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import { liveCell } from "../world.js";
import type { EmeraldPart } from "./parts.js";
import { currentBaseIndex, inSecretBase, setBaseTile } from "./secretBase.js";
import { baseTile, baseTileId } from "./secretBaseData.js";

/** O que as decorações da Secret Base fazem quando o jogador pisa nelas ou as examina (SecretBasePerStepCallback e fldeff_misc.c). */

/** SECRET_BASE_USED_* (constants/tv.h): o que a TV conta depois sobre a visita à base de outro treinador. */
export const LOW_TV = { CHAIR: 1 << 0, BALLOON: 1 << 1, TENT: 1 << 2, PLANT: 1 << 3, GOLD_SHIELD: 1 << 4, SILVER_SHIELD: 1 << 5, GLASS_ORNAMENT: 1 << 6, TV: 1 << 7, MUD_BALL: 1 << 8, BAG: 1 << 9, CUSHION: 1 << 10, BATTLED_WON: 1 << 11, BATTLED_LOST: 1 << 12, DECLINED_BATTLE: 1 << 13, POSTER: 1 << 14, NOTE_MAT: 1 << 15 };
export const HIGH_TV = { BATTLED_DRAW: 1 << 0, SPIN_MAT: 1 << 1, SAND_ORNAMENT: 1 << 2, DESK: 1 << 3, BRICK: 1 << 4, SOLID_BOARD: 1 << 5, FENCE: 1 << 6, GLITTER_MAT: 1 << 7, TIRE: 1 << 8, STAND: 1 << 9, BREAKABLE_DOOR: 1 << 10, DOLL: 1 << 11, SLIDE: 1 << 12, DECLINED_SLIDE: 1 << 13, JUMP_MAT: 1 << 14 };

function tvFlags(state: CampaignState, half: "LOW" | "HIGH", change: (flags: number) => number): void {
  if (currentBaseIndex(state)) state.vars["VAR_SECRET_BASE_" + half + "_TV_FLAGS"] = change(Number(getVar(state, "VAR_SECRET_BASE_" + half + "_TV_FLAGS")) || 0);
}
export const noteLow = (state: CampaignState, flag: number): void => tvFlags(state, "LOW", (flags) => flags | flag);
/** RemoveBagItem: o que se usa da mochila numa Secret Base vira assunto da TV. */
export function noteBagItem(state: CampaignState, item: string): void {
  if (!state.map.startsWith("MAP_SECRET_BASE_")) return;
  noteLow(state, LOW_TV.BAG);
  state.vars.VAR_SECRET_BASE_LAST_ITEM_USED = "ITEM_" + item.toUpperCase().replace(/-/g, "_");
}
export const noteHigh = (state: CampaignState, flag: number): void => tvFlags(state, "HIGH", (flags) => flags | flag);

/** WonSecretBaseBattle, LostSecretBaseBattle, DrewSecretBaseBattle e DeclinedSecretBaseBattle: vale o último resultado. */
export function noteBattle(state: CampaignState, low: number, high = 0): void {
  tvFlags(state, "LOW", (flags) => (flags & ~(LOW_TV.BATTLED_WON | LOW_TV.BATTLED_LOST | LOW_TV.DECLINED_BATTLE)) | low);
  tvFlags(state, "HIGH", (flags) => (flags & ~HIGH_TV.BATTLED_DRAW) | high);
}

const tileAt = (state: CampaignState, at: { x: number; y: number }) => baseTileId(state.session.tiles?.[at.x + "," + at.y]?.metatile);
const named = (...labels: string[]) => new Set(labels.map(baseTile));

const BOARD = named("SolidBoard_Top", "SolidBoard_Bottom");
const CHAIRS = named("SmallChair", "PokemonChair", "HeavyChair", "PrettyChair", "ComfortChair", "RaggedChair", "BrickChair", "CampChair", "HardChair");
const TENT_DOORS = named("RedTent_DoorTop", "RedTent_Door", "BlueTent_DoorTop", "BlueTent_Door");
const STAND_CORNERS = named("Stand_CornerRight", "Stand_CornerLeft");

/** SecretBasePerStepCallback: um passo dentro da base. */
export function secretBaseStep(host: Pick<ScriptHost, "state" | "world">, at: { x: number; y: number }): void {
  const { state, world } = host;
  if (!inSecretBase(state)) return;
  state.vars.VAR_SECRET_BASE_STEP_COUNTER = (Number(getVar(state, "VAR_SECRET_BASE_STEP_COUNTER")) || 0) + 1;
  const tile = tileAt(state, at);
  if (tile === undefined) return;
  if (BOARD.has(tile)) return noteHigh(state, HIGH_TV.SOLID_BOARD);
  if (CHAIRS.has(tile)) return noteLow(state, LOW_TV.CHAIR);
  if (TENT_DOORS.has(tile)) return noteLow(state, LOW_TV.TENT);
  if (STAND_CORNERS.has(tile)) return noteHigh(state, HIGH_TV.STAND);
  if (tile === baseTile("Slide_StairLanding")) return tvFlags(state, "HIGH", (flags) => (flags ^ HIGH_TV.SLIDE) | HIGH_TV.DECLINED_SLIDE);
  if (tile === baseTile("Slide_SlideTop")) return tvFlags(state, "HIGH", (flags) => (flags | HIGH_TV.SLIDE) ^ HIGH_TV.DECLINED_SLIDE);
  const cell = liveCell(world.maps[state.map]!, state.session.tiles, at.x, at.y);
  switch (cell === undefined ? undefined : behaviorName(world, cell)) {
    case "MB_SECRET_BASE_GLITTER_MAT":
      return noteHigh(state, HIGH_TV.GLITTER_MAT);
    case "MB_SECRET_BASE_BALLOON":
      // Task_PopSecretBaseBalloon: três quadros e o balão (ou a bola de lama) acaba
      setBaseTile(host, at.x, at.y, tile + 3, 0);
      return noteLow(state, tile === baseTile("MudBall") ? LOW_TV.MUD_BALL : LOW_TV.BALLOON);
    case "MB_SECRET_BASE_BREAKABLE_DOOR":
      noteHigh(state, HIGH_TV.BREAKABLE_DOOR);
      if (state.player.facing !== "up" && state.player.facing !== "down") return;
      setBaseTile(host, at.x, at.y, baseTile("BreakableDoor_BottomOpen"), 0);
      return setBaseTile(host, at.x, at.y - 1, baseTile("BreakableDoor_TopOpen"), 0);
    case "MB_SECRET_BASE_SOUND_MAT":
      return noteLow(state, LOW_TV.NOTE_MAT);
    case "MB_SECRET_BASE_JUMP_MAT":
      return noteHigh(state, HIGH_TV.JUMP_MAT);
    case "MB_SECRET_BASE_SPIN_MAT":
      return noteHigh(state, HIGH_TV.SPIN_MAT);
  }
}

const inFront = (state: CampaignState) => step(state.player, state.player.facing);

/** FLDEFF_SAND_PILLAR: o enfeite de areia desmancha; o topo na parede do fundo volta a ser parede. */
function crumbleSand(host: ScriptHost): void {
  const { x, y } = inFront(host.state);
  const wall = tileAt(host.state, { x, y: y - 1 }) === baseTile("SandOrnament_TopWall");
  setBaseTile(host, x, y - 1, baseTile(wall ? "Wall_TopMid" : "SandOrnament_BrokenTop"), wall ? 1 : 0);
  setBaseTile(host, x, y, baseTile("SandOrnament_BrokenBase"), 1);
}

/** InteractWithShieldOrTVDecoration: VAR_RESULT 0 é um escudo, 1 a 3 as TVs de brinquedo. */
function examineShieldOrTv(state: CampaignState): void {
  const tile = tileAt(state, inFront(state));
  const tv = [baseTile("TV"), baseTile("RoundTV"), baseTile("CuteTV")].indexOf(tile ?? -1);
  state.vars.VAR_RESULT = tv + 1;
  if (tv >= 0) return noteLow(state, LOW_TV.TV);
  const gold = tile === baseTile("GoldShield_Base1");
  state.strVars.STR_VAR_1 = gold ? "100" : "50";
  state.strVars.STR_VAR_2 = gold ? "ouro" : "prata";
  noteLow(state, gold ? LOW_TV.GOLD_SHIELD : LOW_TV.SILVER_SHIELD);
}

export const DECOR_EFFECTS_PART: EmeraldPart = {
  async command({ host }, op, args) {
    if (op !== "dofieldeffect" || args[0] !== "FLDEFF_SAND_PILLAR") return undefined;
    crumbleSand(host);
    return "next";
  },
  async special({ state }, name) {
    switch (name) {
      case "InteractWithShieldOrTVDecoration":
        examineShieldOrTv(state);
        return "next";
      case "CheckInteractedWithFriendsSandOrnament":
        noteHigh(state, HIGH_TV.SAND_ORNAMENT);
        return "next";
      case "CheckInteractedWithFriendsDollDecor":
        noteHigh(state, HIGH_TV.DOLL);
        return "next";
      case "CheckInteractedWithFriendsCushionDecor":
        noteLow(state, LOW_TV.CUSHION);
        return "next";
      default:
        return undefined;
    }
  },
};
