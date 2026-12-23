import { behaviorName, type Destination, type Walker } from "../engine.js";
import { dynamicWarp, getVar, hasFlag, pauseScript, pushScriptText, setFlag, setObjectAt, snapshot, step, type MapEntry, type ScriptHost } from "../script.js";
import type { CampaignState, SecretBase } from "../state.js";
import { cellElevation, liveCell, mapLabel, type WorldMap } from "../world.js";
import { mixSecretBases, registeredBases, registrationValidity, registryExit, toggleRegistry } from "./baseRegistry.js";
import { HIGH_TV, LOW_TV, noteBattle } from "./decorEffects.js";
import type { EmeraldPart } from "./parts.js";
import { baseBehavior, baseLayer, baseTile, baseTileName, decorationOf, openEntrances, secretBaseMap, type Decoration } from "./secretBaseData.js";

/** src/secret_base.c: achar o lugar, entrar, morar e se mudar. As decorações (decoration.c) aparecem ao entrar. */

export const DECOR_MAX_SECRET_BASE = 16;
const NUM_DECORATION_FLAGS = 14;
/** sCurSecretBaseId */
const CURRENT_ID = "SLIDEDEX_SECRET_BASE";

/** GetSecretBaseTypeInFrontOfPlayer_ */
const SPOTS: Record<string, [type: number, label: string, emoji: string]> = {
  MB_SECRET_BASE_SPOT_RED_CAVE: [1, "Reentrância na parede", "🕳️"],
  MB_SECRET_BASE_SPOT_BROWN_CAVE: [2, "Reentrância na parede", "🕳️"],
  MB_SECRET_BASE_SPOT_BLUE_CAVE: [3, "Reentrância na parede", "🕳️"],
  MB_SECRET_BASE_SPOT_YELLOW_CAVE: [4, "Reentrância na parede", "🕳️"],
  MB_SECRET_BASE_SPOT_TREE_LEFT: [5, "Árvore grande", "🌳"],
  MB_SECRET_BASE_SPOT_TREE_RIGHT: [5, "Árvore grande", "🌳"],
  MB_SECRET_BASE_SPOT_SHRUB: [6, "Moita", "🌿"],
};
const USE_SCRIPTS = ["Cave", "Cave", "Cave", "Cave", "Tree", "Shrub"].map((kind) => "SecretBase_EventScript_" + kind + "UseSecretPower");

/** sSecretBaseOwnerGfxIds: cinco homens e cinco mulheres. */
const OWNER_GFX = ["YOUNGSTER", "BUG_CATCHER", "RICH_BOY", "CAMPER", "MAN_3", "LASS", "GIRL_3", "WOMAN_2", "PICNICKER", "WOMAN_5"].map((name) => "OBJ_EVENT_GFX_" + name);

const emptyBase = (received = 0): SecretBase => ({ id: "", trainerId: 0, name: "", female: false, entered: 0, received, decorations: [] });

export const inSecretBase = (state: Pick<CampaignState, "map">): boolean => secretBaseMap(state.map) !== undefined;
/** secretBases[0]: a do jogador (id vazio quando ele não tem). */
export const playerBase = (state: CampaignState): SecretBase => ((state.secretBases ??= [emptyBase()])[0] ??= emptyBase());
/** VAR_CURRENT_SECRET_BASE */
export const currentBaseIndex = (state: CampaignState): number => Number(getVar(state, "VAR_CURRENT_SECRET_BASE")) || 0;
export const currentBase = (state: CampaignState): SecretBase => state.secretBases?.[currentBaseIndex(state)] ?? playerBase(state);

/** SECRET_BASE_ID_TO_GROUP: a base RED_CAVE1_2 fica no mapa RED_CAVE1. */
const mapOfBase = (id: string) => "MAP_" + id.replace(/_\d+$/, "");

/** GetSecretBaseOwnerType: o jeito do dono (0 a 9), pelo ID e pelo sexo. */
export const ownerType = (base: SecretBase): number => ((base.trainerId & 0xff) % 5) + (base.female ? 5 : 0);

/** constants/battle_frontier.h SPECIAL_BATTLE_SECRET_BASE */
const isSecretBaseBattle = (value: number | string) => value === "SPECIAL_BATTLE_SECRET_BASE" || Number(value) === 1;

function spotInFront({ state, world }: Pick<ScriptHost, "state" | "world">) {
  const map = world.maps[state.map]!;
  const at = step(state.player, state.player.facing);
  const bg = map.bgs.find((entry) => entry.type === "secret_base" && entry.x === at.x && entry.y === at.y);
  const cell = liveCell(map, state.session.tiles, at.x, at.y);
  return { key: at.x + "," + at.y, base: bg?.secretBase, behavior: cell === undefined ? undefined : behaviorName(world, cell) };
}

/** SetCurSecretBaseIdFromPosition e TrySetCurSecretBaseIndex */
function setCurrentFromFront(host: Pick<ScriptHost, "state" | "world">): void {
  const { state } = host;
  const id = spotInFront(host).base;
  if (!id) return;
  state.vars[CURRENT_ID] = id;
  const index = (state.secretBases ?? []).findIndex((base) => base?.id === id);
  if (index >= 0) state.vars.VAR_CURRENT_SECRET_BASE = index;
}

/** SetUpFieldMove_SecretPower: de frente para um lugar fechado, sem ter base; devolve o script do lugar. */
export function secretPowerScript(host: Pick<ScriptHost, "state" | "world">): string | undefined {
  const { state } = host;
  if (state.region !== "hoenn" || playerBase(state).id || state.player.facing !== "up") return undefined;
  const { base, behavior } = spotInFront(host);
  const spot = base ? SPOTS[behavior ?? ""] : undefined;
  return spot && USE_SCRIPTS[spot[0] - 1];
}

/** Secret Power pelo menu da equipe (SetCurrentSecretBase). */
export const aimSecretPower = setCurrentFromFront;

/** ToggleSecretBaseEntranceMetatile: o golpe abre a entrada. */
function openEntrance(host: ScriptHost): void {
  const { state } = host;
  const { key } = spotInFront(host);
  const open = openEntrances(state.map)[key];
  if (open) (state.session.tiles ??= {})[key] = { metatile: open, collision: 1 };
}

/** ClosePlayerSecretBaseEntrance */
function closePlayerEntrance({ state, world }: ScriptHost): void {
  const bg = world.maps[state.map]!.bgs.find((entry) => entry.type === "secret_base" && entry.secretBase === playerBase(state).id);
  if (bg && state.session.tiles) delete state.session.tiles[bg.x + "," + bg.y];
}

/** ClearSecretBase, guardando numSecretBasesReceived. */
function clearPlayerBase(state: CampaignState): void {
  const { received } = playerBase(state);
  state.secretBases![0] = emptyBase(received);
}

function countMove(state: CampaignState): void {
  state.vars.SLIDEDEX_STAT_MOVED_SECRET_BASE = (Number(state.vars.SLIDEDEX_STAT_MOVED_SECRET_BASE) || 0) + 1;
}

/** Task_WarpOutOfSecretBase: volta para a frente da entrada, olhando para baixo. */
async function warpOut(host: ScriptHost, entry: MapEntry): Promise<void> {
  host.state.player.facing = "down";
  await dynamicWarp(host, entry);
}

/** Task_EnterSecretBase: o warp 0 do mapa da base; a saída leva de volta para cá (SetDynamicWarp). */
async function enter(host: ScriptHost, entry: MapEntry): Promise<void> {
  const { state, world } = host;
  const base = currentBase(state);
  base.entered = Math.min(255, base.entered + 1);
  const map = mapOfBase(String(getVar(state, CURRENT_ID)));
  const door = world.maps[map]?.warps[0];
  if (!door) return;
  state.dynamicWarp = { map: state.map, x: state.player.x, y: state.player.y };
  await entry.enterMap(host, map, door.x, door.y, "up");
}

const impassable = (host: Pick<ScriptHost, "world">, decoration: Decoration, tile: number) =>
  baseBehavior(tile) === host.world.behaviors.MB_SECRET_BASE_IMPASSABLE || (decoration.permission !== "PASS_FLOOR" && baseLayer(tile) !== 0);

/** GetDecorationElevation: em cima do palco e do escorregador o jogador fica mais alto. */
const ELEVATIONS: Record<string, readonly number[]> = { DECOR_STAND: [4, 4, 4, 4, 0, 3, 3, 0], DECOR_SLIDE: [4, 4, 4, 4, 0, 4, 3, 0] };

/** Troca um bloco da base mantendo a altura do chão (MapGridSetMetatileIdAt). */
export function setBaseTile({ state, world }: Pick<ScriptHost, "state" | "world">, x: number, y: number, tile: number, collision: number, elevation?: number): void {
  const cell = liveCell(world.maps[state.map]!, state.session.tiles, x, y);
  if (cell === undefined) return;
  (state.session.tiles ??= {})[x + "," + y] = { metatile: baseTileName(tile), collision, elevation: elevation ?? cellElevation(cell) };
}

/** ShowDecorationOnMap: x, y é o canto de baixo à esquerda. Na parede do fundo entra o bloco com a parede atrás. */
export function showDecoration(host: Pick<ScriptHost, "state" | "world">, decoration: Decoration, x: number, y: number): void {
  const { state, world } = host;
  const map = world.maps[state.map]!;
  const [width, height] = decoration.shape;
  decoration.tiles?.forEach((tile, index) => {
    const at = { x: x + (index % width), y: y - height + 1 + Math.floor(index / width) };
    const under = liveCell(map, state.session.tiles, at.x, at.y);
    const wall = decoration.permission !== "NA_WALL" && under !== undefined && behaviorName(world, under) === "MB_SECRET_BASE_NORTH_WALL";
    setBaseTile(host, at.x, at.y, tile | (wall ? 1 : 0), impassable(host, decoration, tile) ? 1 : 0, ELEVATIONS[decoration.id]?.[index]);
  });
}

function showDecorations(host: ScriptHost): void {
  for (const placed of currentBase(host.state).decorations) {
    const decoration = placed && decorationOf(placed.id);
    if (decoration && decoration.permission !== "SPRITE") showDecoration(host, decoration, placed.x, placed.y);
  }
}

/** Depois de colocar ou guardar, o jogo recarrega o mapa (WarpToInitialPosition e SecretBase_EventScript_InitDecorations). */
export function refreshDecorations(host: ScriptHost): void {
  const { state } = host;
  if (inSecretBase(state)) {
    state.session.tiles = {};
    showDecorations(host);
  }
  for (let n = 1; n <= NUM_DECORATION_FLAGS; n++) setFlag(state, "FLAG_DECORATION_" + n);
  state.vars.VAR_0x8004 = 0;
  placeSprites(host);
}

/** CheckLeftFriendsSecretBase: fora da base de outro treinador, as variáveis da visita voltam a zero. */
function leaveFriendsBase(state: CampaignState): void {
  if (!Number(getVar(state, "VAR_SECRET_BASE_IS_NOT_LOCAL"))) return;
  for (const name of ["STEP_COUNTER", "LAST_ITEM_USED", "LOW_TV_FLAGS", "HIGH_TV_FLAGS", "IS_NOT_LOCAL"]) state.vars["VAR_SECRET_BASE_" + name] = 0;
}

/** O que muda no mapa ao carregar: as entradas ocupadas abertas (SetOccupiedSecretBaseEntranceMetatiles) e a base decorada (InitSecretBaseAppearance). */
export async function loadSecretBases(host: ScriptHost, map: WorldMap): Promise<void> {
  const { state } = host;
  const spot = secretBaseMap(map.id);
  if (!spot) {
    leaveFriendsBase(state);
    const open = openEntrances(map.id);
    // ReceiveSecretBasesData: as bases dos outros só chegam para quem já tem o Secret Power
    const friends = Object.keys(open).length && hasFlag(state, "FLAG_RECEIVED_SECRET_POWER") ? await host.serverBases?.() : undefined;
    if (friends) mixSecretBases(state, friends);
    for (const bg of map.bgs) {
      const key = bg.x + "," + bg.y;
      if (bg.type === "secret_base" && open[key] && state.secretBases?.some((base) => base?.id === bg.secretBase)) (state.session.tiles ??= {})[key] = { metatile: open[key]!, collision: 1 };
    }
    return;
  }
  showDecorations(host);
  const [x, y] = spot.pc;
  if (currentBaseIndex(state)) setBaseTile(host, x, y, baseTile("RegisterPC"), 1);
  // antes de aceitar a base nova, o computador ainda não está lá
  else if (Number(getVar(state, "VAR_SECRET_BASE_INITIALIZED")) === 1) setBaseTile(host, x, y, baseTile("Ground"), 1);
}

/** InitSecretBaseDecorationSprites: os bonecos e as almofadas usam as 14 pessoas escondidas do mapa (FLAG_DECORATION_*). */
function placeSprites(host: ScriptHost): void {
  const { state, world } = host;
  const map = world.maps[state.map]!;
  const placed = inSecretBase(state) ? currentBase(state).decorations : (state.roomDecorations ?? []);
  let next = Number(getVar(state, "VAR_0x8004")) || 0;
  for (const spot of placed) {
    const decoration = spot && decorationOf(spot.id);
    if (!spot || !decoration?.gfx || next >= NUM_DECORATION_FLAGS) continue;
    const flag = "FLAG_DECORATION_" + (next + 1);
    const object = map.objects.find((entry) => entry.flag === flag);
    const cell = liveCell(map, state.session.tiles, spot.x, spot.y);
    const under = cell === undefined ? undefined : behaviorName(world, cell);
    if (!object || (under !== "MB_HOLDS_SMALL_DECORATION" && under !== "MB_HOLDS_LARGE_DECORATION")) continue;
    state.vars[object.gfx.replace("OBJ_EVENT_GFX_VAR_", "VAR_OBJ_GFX_ID_")] = decoration.gfx;
    setFlag(state, flag, false);
    setObjectAt(host, object.id, spot.x, spot.y);
    next++;
  }
  state.vars.VAR_0x8004 = next;
}

/** MultichoiceList_BasePC* e MultichoiceList_RegisterMenu (script_menu.h). */
const PC_MENUS: Record<string, string[]> = {
  MULTI_BASE_PC_NO_REGISTRY: ["Decoração", "Desmontar", "Sair"],
  MULTI_BASE_PC_WITH_REGISTRY: ["Decoração", "Desmontar", "Registro", "Sair"],
  MULTI_REGISTER_MENU: ["Registrar", "Registro", "Informações", "Cancelar"],
};

export const SECRET_BASE_PART: EmeraldPart = {
  async command({ host, state, run, entry }, op, args) {
    if (op === "multichoice" && PC_MENUS[args[2] ?? ""]) return pauseScript(host, run, { kind: "choice", options: PC_MENUS[args[2]!]!, x: Number(args[0]) || 0, y: Number(args[1]) || 0 });
    if (op === "dofieldeffect" && /^FLDEFF_USE_SECRET_POWER_/.test(args[0] ?? "")) {
      openEntrance(host);
      return "next";
    }
    // o special EnterSecretBase só marca a ida (CreateTask): o warp vem no waitstate, depois dos setvar do script
    if (op === "waitstate" && run.secretBase) {
      delete run.secretBase;
      await enter(host, entry);
      return "next";
    }
    return undefined;
  },
  async special({ host, state, run, entry }, name) {
    const { world } = host;
    switch (name) {
      case "GetSecretBaseTypeInFrontOfPlayer":
        // GetInteractedBackgroundEventScript: SetCurSecretBaseId antes de o SecretBase_EventScript_CheckEntrance começar
        setCurrentFromFront(host);
        state.vars.VAR_0x8007 = SPOTS[spotInFront(host).behavior?.replace(/_OPEN$/, "") ?? ""]?.[0] ?? 0;
        return "next";
      case "CheckPlayerHasSecretBase":
        state.vars.VAR_RESULT = playerBase(state).id ? 1 : 0;
        return "next";
      case "SetPlayerSecretBase":
        Object.assign(playerBase(state), { id: String(getVar(state, CURRENT_ID)), trainerId: host.trainerId ?? 0, name: host.playerName, female: host.female });
        state.vars.VAR_CURRENT_SECRET_BASE = 0;
        state.vars.VAR_SECRET_BASE_MAP = state.map;
        return "next";
      case "GetSecretBaseNearbyMapName":
        state.strVars.STR_VAR_1 = mapLabel(String(getVar(state, "VAR_SECRET_BASE_MAP")));
        return "next";
      case "EnterSecretBase":
        run.secretBase = true;
        return "next";
      case "IsCurSecretBaseOwnedByAnotherPlayer":
        // WarpIntoSecretBase: a base da porta em que o jogador entrou
        setCurrentFromFront(host);
        state.vars.VAR_RESULT = playerBase(state).id !== getVar(state, CURRENT_ID) ? 1 : 0;
        return "next";
      case "EnterNewlyCreatedSecretBase": {
        const spot = secretBaseMap(state.map);
        if (!spot) return "next";
        await entry.enterMap(host, state.map, spot.start[0], spot.start[1], "up");
        if (state.session.tiles) delete state.session.tiles[spot.pc.join(",")];
        return "next";
      }
      case "ShowSecretBaseDecorationMenu":
        return pauseScript(host, run, { kind: "decor", at: "menu" });
      case "MoveOutOfSecretBase":
        countMove(state);
        clearPlayerBase(state);
        await warpOut(host, entry);
        return "next";
      case "ClearAndLeaveSecretBase":
        clearPlayerBase(state);
        await warpOut(host, entry);
        return "next";
      case "MoveOutOfSecretBaseFromOutside":
        closePlayerEntrance(host);
        countMove(state);
        clearPlayerBase(state);
        return "next";
      case "SetSecretBaseOwnerGfxId":
        state.vars.VAR_OBJ_GFX_ID_F = OWNER_GFX[ownerType(currentBase(state))]!;
        return "next";
      case "InitSecretBaseVars":
        for (const counter of ["STEP_COUNTER", "LAST_ITEM_USED", "LOW_TV_FLAGS", "HIGH_TV_FLAGS"]) state.vars["VAR_SECRET_BASE_" + counter] = 0;
        state.vars.VAR_SECRET_BASE_IS_NOT_LOCAL = currentBaseIndex(state) ? 1 : 0;
        return "next";
      case "InitSecretBaseDecorationSprites":
        placeSprites(host);
        return "next";
      case "CopyCurSecretBaseOwnerName_StrVar1":
        state.strVars.STR_VAR_1 = currentBase(state).name;
        return "next";
      case "DoSecretBasePCTurnOffEffect":
        return "next";
      case "GetSecretBaseOwnerAndState":
        if (!hasFlag(state, "FLAG_DAILY_SECRET_BASE")) {
          for (const base of state.secretBases ?? []) if (base) delete base.battled;
          setFlag(state, "FLAG_DAILY_SECRET_BASE");
        }
        state.vars.VAR_0x8004 = ownerType(currentBase(state));
        state.vars.VAR_RESULT = currentBase(state).battled ? 1 : 0;
        return "next";
      case "SetBattledOwnerFromResult":
        if (Number(getVar(state, "VAR_RESULT"))) currentBase(state).battled = true;
        else delete currentBase(state).battled;
        return "next";
      case "PrepSecretBaseBattleFlags":
        return "next";
      case "DoSpecialTrainerBattle":
        if (!isSecretBaseBattle(getVar(state, "VAR_0x8004"))) return undefined;
        return pauseScript(host, run, { kind: "battle", trainer: "TRAINER_SECRET_BASE", early: false, tower: true, secretBase: true });
      case "WonSecretBaseBattle":
        noteBattle(state, LOW_TV.BATTLED_WON);
        return "next";
      case "LostSecretBaseBattle":
        noteBattle(state, LOW_TV.BATTLED_LOST);
        return "next";
      case "DrewSecretBaseBattle":
        noteBattle(state, 0, HIGH_TV.BATTLED_DRAW);
        return "next";
      case "DeclinedSecretBaseBattle":
        noteBattle(state, LOW_TV.DECLINED_BATTLE);
        return "next";
      case "GetCurSecretBaseRegistrationValidity":
        state.vars.VAR_RESULT = registrationValidity(state);
        return "next";
      case "ToggleCurSecretBaseRegistry":
        toggleRegistry(state);
        return "next";
      case "ShowSecretBaseRegistryMenu":
        if (registeredBases(state).length) return pauseScript(host, run, { kind: "registry" });
        pushScriptText(host, world.texts.gText_NoRegistry ?? "");
        run.stack = registryExit(state);
        return "next";
      default:
        return undefined;
    }
  },
};

/** Os lugares de Secret Base do mapa: examinar o fechado (GetInteractedBackgroundEventScript) e entrar no aberto (TryDoorWarp), sempre olhando para cima. */
export function secretBaseDestinations({ world, state }: Walker): Destination[] {
  const map = world.maps[state.map]!;
  return map.bgs.flatMap((bg): Destination[] => {
    if (bg.type !== "secret_base") return [];
    const base = state.secretBases?.find((entry) => entry?.id === bg.secretBase);
    const cell = liveCell(map, state.session.tiles, bg.x, bg.y);
    const spot = SPOTS[(cell === undefined ? "" : (behaviorName(world, cell) ?? "")).replace(/_OPEN$/, "")];
    if (!spot) return [];
    const own = base && base === state.secretBases?.[0];
    const label = !base ? spot[1] : own ? "Entrar na sua Secret Base" : "Entrar na Secret Base de " + base.name;
    const script = base ? "SecretBase_EventScript_Enter" : "SecretBase_EventScript_CheckEntrance";
    return [{ key: "sb:" + bg.x + "," + bg.y, label, emoji: base ? "🏠" : spot[2], goals: [{ x: bg.x, y: bg.y + 1, facing: "up", arrival: { kind: "script", label: script } }], x: bg.x, targets: [{ x: bg.x, y: bg.y }] }];
  });
}
