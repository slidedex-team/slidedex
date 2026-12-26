import type { Rng } from "../../domain/pokemon/types.js";
import { mapEntry, resetStateAfterWarpOut, settle, sweetScentEncounter, type WildEncounter } from "./engine.js";
import { currentMap, flashFlag, formatText, hasFlag, isCutTree, isDark, isSmashRock, runSilently, SAFARI_FLAG, sceneObjects, snapshot, startScript, step, type ScriptHost } from "./script.js";
import { battleStartCounters, type CampaignState, type FieldMove } from "./state.js";
import { HOENN_FIELD_MOVE_BADGES, openTomb, tombHere } from "./emerald/moves.js";
import { waterableTree } from "./emerald/berryTrees.js";
import { inBattlePike, PIKE_WILD_ROOM, pikeEncounter } from "./emerald/pike.js";
import { inBattlePyramid, PYRAMID_FLOOR, pyramidEncounter } from "./emerald/pyramid.js";
import { openPyramidBag } from "./emerald/pyramidBag.js";
import { openPokenav } from "./emerald/pokenav.js";
import { countStat } from "./emerald/tv.js";
import { safariSteps } from "./emerald/safari.js";
import { aimSecretPower, secretPowerScript } from "./emerald/secretBase.js";
import { vsSeekerUsable } from "./vsSeeker.js";
import { isOutdoors, mapLabel, type HealLocation, type World } from "./world.js";
import { hoennFlyHealLocations } from "../region-map-render/hoenn.js";
import { regionOfMapsec } from "../region-map-render/index.js";

/** Uma opção do menu de itens e golpes de campo. */
export interface FieldAction {
  key: string;
  label: string;
  description: string;
  emoji: string;
}

/** Golpes de campo e a insígnia que libera cada um fora da batalha (FRLG). */
const FIELD_MOVE_BADGES: Partial<Record<FieldMove, string | null>> = {
  flash: "FLAG_BADGE01_GET",
  cut: "FLAG_BADGE02_GET",
  fly: "FLAG_BADGE03_GET",
  strength: "FLAG_BADGE04_GET",
  surf: "FLAG_BADGE05_GET",
  "rock-smash": "FLAG_BADGE06_GET",
  waterfall: "FLAG_BADGE07_GET",
  dig: null,
  teleport: null,
  "sweet-scent": null,
};

export const fieldMoveBadges = (state: Pick<CampaignState, "region">): Partial<Record<FieldMove, string | null>> => (state.region ? HOENN_FIELD_MOVE_BADGES : FIELD_MOVE_BADGES);

const MOVE_NAMES: Record<FieldMove, string> = { flash: "Flash", cut: "Cut", fly: "Fly", strength: "Strength", surf: "Surf", "rock-smash": "Rock Smash", waterfall: "Waterfall", dive: "Dive", "secret-power": "Secret Power", dig: "Dig", teleport: "Teleport", "sweet-scent": "Sweet Scent" };
/** A máquina de cada golpe de campo, para o ícone do menu; Teleport e Sweet Scent não têm. */
const MOVE_MACHINES: Partial<Record<FieldMove, string>> = { cut: "hm01", fly: "hm02", surf: "hm03", strength: "hm04", flash: "hm05", "rock-smash": "hm06", waterfall: "hm07", dive: "hm08", dig: "tm28", "secret-power": "tm43" };
const SHARE_HP_NAMES = { "soft-boiled": "Soft-Boiled", "milk-drink": "Milk Drink" } as const;
const SHARE_HP_KEY = /^f:(soft-boiled|milk-drink):(\d+):(\d+)$/;

/** Itemfinder (itemfinder.c): procura num retângulo de 15 × 11 blocos em volta do jogador. */
const ITEMFINDER_RANGE = { x: 7, y: 5 };

/** Flag do mapa da região que libera o pouso do Fly (FLAG_WORLD_MAP_*): a cidade, ou o Centro na rota. */
function flyFlag(location: HealLocation): string {
  const place = /^MAP_ROUTE\d+$/.test(location.map) ? (location.respawnMap ?? location.map) : location.map;
  return "FLAG_WORLD_MAP_" + place.replace(/^MAP_/, "");
}

type FlyHost = Pick<ScriptHost, "world" | "state" | "closed"> & Partial<Pick<ScriptHost, "female">>;

/** Para onde o Fly leva: as cidades (e Centros de rota) já visitadas que existem no bot. */
export function flyDestinations(host: FlyHost): { id: string; label: string }[] {
  if (host.world.region === "hoenn") {
    return hoennFlyHealLocations(host.state.flags, host.female ?? false).flatMap((id) => {
      const location = host.world.healLocations.find((entry) => entry.id === id);
      if (!location || host.closed?.has(location.map)) return [];
      return [{ id, label: mapLabel(location.map) + (id === "HEAL_LOCATION_EVER_GRANDE_CITY_POKEMON_LEAGUE" ? " (Liga Pokémon)" : "") }];
    });
  }
  return host.world.healLocations
    .filter((location) => host.world.maps[location.map] && hasFlag(host.state, flyFlag(location)) && !host.closed?.has(location.map))
    .map((location) => ({ id: location.id, label: /^MAP_ROUTE\d+$/.test(location.map) ? mapLabel(location.map) + " (Centro Pokémon)" : mapLabel(location.map) }));
}

const mapsecOf = (world: World, map: string) => (world.maps[map] as { mapsec?: string } | undefined)?.mapsec;

/**
 * As cidades do mapa do Fly: o CB2_OpenFlyMap abre o mapa da região onde o jogador está (Kanto, Sevii 1-3, 4-5 ou 6-7) e o
 * REGIONMAP_TYPE_FLY não tem o botão de trocar de mapa (MAPPERM_HAS_SWITCH_BUTTON), então entre Kanto e as ilhas só de barco.
 */
export function flyMapDestinations(host: FlyHost): { id: string; label: string }[] {
  if (host.world.region === "hoenn") return flyDestinations(host);
  const region = regionOfMapsec(mapsecOf(host.world, host.state.map));
  return flyDestinations(host).filter(({ id }) => {
    const location = host.world.healLocations.find((entry) => entry.id === id);
    return location !== undefined && regionOfMapsec(mapsecOf(host.world, location.map)) === region;
  });
}

/** CutMoveRuinValleyCheck: na frente da porta do Dotted Hole (Ruin Valley, 24,25, olhando para cima), o Cut abre a porta. */
const DOTTED_HOLE_FLAG = "FLAG_USED_CUT_ON_RUIN_VALLEY_BRAILLE";
function cutsDottedHoleDoor(state: ScriptHost["state"]): boolean {
  return !hasFlag(state, DOTTED_HOLE_FLAG) && state.map === "MAP_SIX_ISLAND_RUIN_VALLEY" && state.player.x === 24 && state.player.y === 25 && state.player.facing === "up";
}

/** CheckObjectGraphicsInFrontOfPlayer: o objeto do mapa logo na frente do jogador, se for desse tipo. */
function objectInFront(host: Pick<ScriptHost, "world" | "state">, is: (gfx: string) => boolean) {
  const front = step(host.state.player, host.state.player.facing);
  return sceneObjects(host.world, host.state).find((object) => is(object.gfx) && object.x === front.x && object.y === front.y);
}

function hiddenItemsNear(host: Pick<ScriptHost, "world" | "state">): number[] {
  const { state } = host;
  const map = currentMap(host);
  const found: number[] = [];
  map.bgs.forEach((bg, index) => {
    if (bg.type !== "hidden_item" || (bg.flag && hasFlag(state, bg.flag))) return;
    if (Math.abs(bg.x - state.player.x) <= ITEMFINDER_RANGE.x && Math.abs(bg.y - state.player.y) <= ITEMFINDER_RANGE.y) found.push(index);
  });
  return found;
}

/** O que dá para usar aqui agora: VS Seeker, Itemfinder, Escape Rope e os golpes de campo da equipe. */
export function fieldActions(host: ScriptHost): FieldAction[] {
  const { state, world } = host;
  const map = currentMap(host);
  const abilities = host.abilities;
  // CursorCB_FieldMove: na Union Room nenhum golpe de campo funciona (InUnionRoom)
  const unionRoom = state.map === "MAP_UNION_ROOM";
  const moves = unionRoom ? {} : (abilities?.moves ?? {});
  // BuildBattlePikeStartMenu e BuildBattlePyramidStartMenu: a mochila ficou com a atendente, e não há PokéNav
  const pyramid = inBattlePyramid(state.map);
  const challenge = pyramid || inBattlePike(state.map);
  const items = new Set(challenge ? [] : (abilities?.items ?? []));
  const result: FieldAction[] = [];
  if (pyramid) {
    result.push({ key: "f:battle-bag", label: "Battle Bag", description: "Os itens achados na Battle Pyramid", emoji: "🎒" });
    result.push({ key: "f:pyramid-rest", label: "Descansar", description: "Salva o desafio para continuar daqui depois", emoji: "💾" });
    result.push({ key: "f:pyramid-retire", label: "Desistir", description: "Abandona a missão na Battle Pyramid", emoji: "🏳️" });
  }
  const move = (name: FieldMove, description: string) => result.push({ key: "f:" + name, label: MOVE_NAMES[name] + " (" + moves[name] + ")", description, emoji: MOVE_MACHINES[name] ? "item:" + MOVE_MACHINES[name] : "💿" });
  // menu START da Safari Zone: RETIRE (SafariZoneRetirePrompt), com a janela das Safari Balls e dos passos
  const safari = hasFlag(state, SAFARI_FLAG);
  if (safari) result.push({ key: "f:safari-retire", label: "Sair da Safari Zone", description: "Safari Balls: " + Number(state.vars.SLIDEDEX_SAFARI_BALLS ?? 0) + " · Passos: " + Number(state.vars.SLIDEDEX_SAFARI_STEPS ?? 0) + "/" + safariSteps(state), emoji: "🏳️" });
  if (items.has("vs-seeker") && vsSeekerUsable(map)) result.push({ key: "f:vs-seeker", label: "Usar o VS Seeker", description: "Procura Treinadores na tela que querem revanche", emoji: "item:vs-seeker" });
  if (items.has("wailmer-pail") && waterableTree(host)) result.push({ key: "f:wailmer-pail", label: "Regar com o Wailmer Pail", description: "Rega a planta da frente", emoji: "item:wailmer-pail" });
  if (items.has("pokeblock-case")) result.push({ key: "f:pokeblock-case", label: "Abrir o Pokéblock Case", description: "Pokéblocks: " + (state.pokeblocks?.length ?? 0) + "/40", emoji: "item:pokeblock-case" });
  if (items.has("itemfinder")) result.push({ key: "f:itemfinder", label: "Usar o Itemfinder", description: "Procura itens escondidos aqui por perto", emoji: "item:dowsing-machine" });
  const escape = map.allowEscaping && state.escapeWarp && world.maps[state.escapeWarp.map];
  if (escape && items.has("escape-rope")) result.push({ key: "f:escape-rope", label: "Usar o Escape Rope", description: "Volta para a entrada: " + mapLabel(state.escapeWarp!.map), emoji: "item:escape-rope" });
  // BuildSafariZoneStartMenu: na Safari Zone o menu não tem o PokéNav
  if (state.region && !safari && !challenge && hasFlag(state, "FLAG_SYS_POKENAV_GET")) result.push({ key: "f:pokenav", label: "PokéNav", description: "Mapa de Hoenn, condição, Match Call e fitas", emoji: "📟" });
  const tomb = (name: FieldMove) => (moves[name] && state.region ? tombHere(state, name) : undefined);
  if (tomb("flash")) move("flash", "Ilumina a sala da tumba");
  else if (moves.flash && isDark(map, state)) move("flash", "Ilumina a caverna escura");
  // SetUpFieldMove_Strength: a pé e com a pedra grande logo na frente
  if (moves.strength && !hasFlag(state, "FLAG_SYS_USE_STRENGTH") && !state.surfing && objectInFront(host, (gfx) => gfx === "OBJ_EVENT_GFX_PUSHABLE_BOULDER")) move("strength", "Deixa empurrar as pedras grandes deste lugar");
  // SetUpFieldMove_Cut: a porta do Dotted Hole ou a árvore logo na frente; SetUpFieldMove_RockSmash: a pedra rachada logo na frente
  if (moves.cut && cutsDottedHoleDoor(state)) move("cut", "Usa o Cut na porta com os pontinhos em braile");
  else if (moves.cut && objectInFront(host, isCutTree)) move("cut", "Corta a árvore da frente");
  if (tomb("rock-smash")) move("rock-smash", "Quebra a parede da ruína");
  else if (moves["rock-smash"] && objectInFront(host, isSmashRock)) move("rock-smash", "Quebra a pedra rachada da frente");
  if (tomb("dig")) move("dig", "Cava a parede da câmara");
  else if (moves.dig && escape) move("dig", "Cava um túnel até a entrada: " + mapLabel(state.escapeWarp!.map));
  if (moves["secret-power"] && secretPowerScript(host)) move("secret-power", "Abre um lugar para a sua Secret Base");
  if (moves["sweet-scent"]) move("sweet-scent", "Atrai um Pokémon selvagem na hora");
  // SetUpFieldMove_SoftBoiled: quem dá tem mais de 1/5 do HP; Task_TryUseSoftboiledOnPartyMon: quem recebe está de pé e sem o HP cheio
  if (!unionRoom) {
    for (const share of abilities?.shareHp ?? []) {
      for (const target of share.targets) result.push({ key: "f:" + share.move + ":" + share.user.id + ":" + target.id, label: SHARE_HP_NAMES[share.move] + " (" + share.user.name + ") em " + target.name, description: "Passa HP de " + share.user.name + " para " + target.name, emoji: "💿" });
    }
  }
  // SetUpFieldMove_Teleport e SetUpFieldMove_Fly só olham o tipo do mapa (Overworld_MapTypeAllowsTeleportAndFly): surfando ou na
  // Safari Zone também, e o Overworld_ResetStateAfterFly/AfterTeleport tira o jogador da água e do modo Safari
  if (isOutdoors(map)) {
    const home = world.healLocations.find((location) => location.id === state.respawn);
    if (moves.teleport && home && world.maps[home.map]) move("teleport", "Volta para " + mapLabel(home.map));
    if (moves.fly && flyMapDestinations(host).length) move("fly", "Voa para uma cidade já visitada");
  }
  return result;
}

/** Usa a opção do menu de campo. Devolve o encontro (Sweet Scent) ou pede a lista de cidades (Fly). */
export async function useFieldAction(host: ScriptHost, key: string, rng: Rng): Promise<{ encounter?: WildEncounter; fly?: boolean; notice?: string }> {
  const { state, world } = host;
  const action = fieldActions(host).find((entry) => entry.key === key);
  if (!action) return { notice: "Não dá para usar isso aqui agora." };
  const share = SHARE_HP_KEY.exec(key);
  if (share) {
    const shared = await host.shareHp?.(Number(share[2]), Number(share[3]));
    if (!shared) return { notice: "Não dá para usar isso aqui agora." };
    // Task_DisplayHPRestoredMessage: gText_PkmnHPRestoredByVar2
    state.frames.push(snapshot(host, shared.name + " recuperou " + shared.amount + " de HP."));
    return {};
  }
  const name = key.slice(2) as FieldMove | "itemfinder" | "escape-rope" | "vs-seeker" | "pokenav" | "safari-retire" | "wailmer-pail" | "pokeblock-case" | "battle-bag" | "pyramid-rest" | "pyramid-retire";
  const user = host.abilities?.moves[name as FieldMove];
  const used = (move: FieldMove) => state.frames.push(snapshot(host, (user ?? host.playerName) + " usou " + MOVE_NAMES[move] + "!"));
  const tomb = state.region && user ? tombHere(state, name as FieldMove) : undefined;
  if (tomb) {
    used(tomb.move);
    openTomb(host, tomb);
    return {};
  }
  switch (name) {
    case "pokenav":
      openPokenav(state);
      return {};
    case "battle-bag":
      openPyramidBag(state);
      return {};
    case "pyramid-rest":
      await startScript(host, "SlideDex_EventScript_RestInPyramid", mapEntry);
      return {};
    case "pyramid-retire":
      await startScript(host, "SlideDex_EventScript_RetirePyramid", mapEntry);
      return {};
    case "safari-retire":
      await startScript(host, "SafariZone_EventScript_RetirePrompt", mapEntry);
      return {};
    case "wailmer-pail":
      state.vars.VAR_LAST_TALKED = waterableTree(host)!.id;
      await startScript(host, "BerryTree_EventScript_ItemUseWailmerPail", mapEntry);
      return {};
    case "pokeblock-case":
      state.script = { stack: [], pause: { kind: "pokeblocks", where: "field" } };
      return {};
    case "itemfinder": {
      countStat(state, "USED_ITEMFINDER");
      const near = hiddenItemsNear(host);
      const under = near.find((index) => {
        const bg = currentMap(host).bgs[index]!;
        return bg.x === state.player.x && bg.y === state.player.y;
      });
      if (!near.length) {
        state.frames.push(snapshot(host, "… … … … Nada! Sem resposta."));
        return {};
      }
      const revealed = (state.session.revealed ??= []);
      for (const index of near) if (!revealed.includes(index)) revealed.push(index);
      state.frames.push(snapshot(host, under !== undefined ? "Oh! O Itemfinder está tremendo muito!" : "Oh! O Itemfinder está respondendo! Tem " + (near.length > 1 ? near.length + " itens enterrados" : "um item enterrado") + " por aqui!"));
      return {};
    }
    case "escape-rope":
    case "dig": {
      const target = state.escapeWarp!;
      if (name === "escape-rope") {
        if (!(await host.removeItem("ITEM_ESCAPE_ROPE", 1))) return { notice: "Você não tem Escape Rope." };
        state.frames.push(snapshot(host, host.playerName + " usou o Escape Rope!"));
      } else used("dig");
      resetStateAfterWarpOut(state);
      await mapEntry.enterMap(host, target.map, target.x, target.y, "down");
      await settle(host);
      return {};
    }
    case "flash":
      used("flash");
      state.flags.push(flashFlag(state));
      state.frames.push(snapshot(host, "A caverna ficou iluminada!"));
      return {};
    case "cut": {
      countStat(state, "USED_CUT");
      const tree = cutsDottedHoleDoor(state) ? undefined : objectInFront(host, isCutTree);
      if (tree) {
        // FieldCallback_CutTree: gSpecialVar_LastTalked é a árvore; o EventScript_FldEffCut (lockall e o efeito) segue no EventScript_CutTreeDown
        used("cut");
        state.vars.VAR_LAST_TALKED = tree.id;
        await startScript(host, "EventScript_CutTreeDown", mapEntry);
        return {};
      }
      // CutMoveOpenDottedHoleDoor: a porta do Dotted Hole abre (o barulho, sem texto)
      (state.session.tiles ??= {})["24,24"] = { metatile: "METATILE_SeviiIslands67_DottedHoleDoor_Open", collision: 0 };
      state.flags.push(DOTTED_HOLE_FLAG);
      used("cut");
      return {};
    }
    case "rock-smash": {
      // FieldCallback_UseRockSmash: o EventScript_FldEffRockSmash (lockall e o efeito) segue no EventScript_UseRockSmash, que
      // quebra a pedra da frente e pode trazer um Pokémon
      state.vars.VAR_LAST_TALKED = objectInFront(host, isSmashRock)!.id;
      used("rock-smash");
      await startScript(host, "EventScript_UseRockSmash", mapEntry);
      return {};
    }
    case "strength":
      used("strength");
      state.flags.push("FLAG_SYS_USE_STRENGTH");
      state.frames.push(snapshot(host, formatText(host, world.texts.Text_MonUsedStrengthCanMoveBoulders ?? "Agora dá para empurrar as pedras grandes!")));
      return {};
    case "sweet-scent": {
      used("sweet-scent");
      if (state.map === PIKE_WILD_ROOM) return { encounter: pikeEncounter(host, rng)! };
      if (state.map === PYRAMID_FLOOR) return { encounter: pyramidEncounter(host, rng)! };
      const wild = sweetScentEncounter(currentMap(host), state, rng, host.outbreak);
      const species = wild?.roamer ? state.roamer?.pokemon.species : wild ? host.speciesDex(wild.species) : undefined;
      if (!wild || !species) {
        state.frames.push(snapshot(host, "Parece que não há nada aqui…"));
        return {};
      }
      battleStartCounters(state);
      return { encounter: { species, level: wild.level, ...(wild.roamer ? { roamer: true } : {}), ...(wild.letter !== undefined ? { letter: wild.letter } : {}), ...(wild.moves ? { moves: wild.moves } : {}) } };
    }
    case "secret-power": {
      used("secret-power");
      const script = secretPowerScript(host)!;
      aimSecretPower(host);
      await startScript(host, script, mapEntry);
      return {};
    }
    case "teleport": {
      const home = world.healLocations.find((location) => location.id === state.respawn)!;
      used("teleport");
      resetStateAfterWarpOut(state);
      // Overworld_ResetStateAfterTeleport: o Sr. Briney volta para onde o barco está
      if (state.region) await runSilently(host, "EventScript_ResetMrBriney", mapEntry);
      await mapEntry.enterMap(host, home.map, home.x, home.y, "down");
      await settle(host);
      return {};
    }
    case "fly":
      return { fly: true };
    default:
      return {};
  }
}

/** Fly: pousa na frente do Centro Pokémon da cidade escolhida. */
export async function flyTo(host: ScriptHost, id: string): Promise<string | undefined> {
  const location = host.world.healLocations.find((entry) => entry.id === id);
  if (!location || !flyMapDestinations(host).some((entry) => entry.id === id)) return "Não dá para voar para lá.";
  if (!host.abilities?.moves.fly || !isOutdoors(currentMap(host))) return "Não dá para usar o Fly aqui.";
  host.state.frames.push(snapshot(host, host.abilities.moves.fly + " usou Fly!"));
  resetStateAfterWarpOut(host.state);
  await mapEntry.enterMap(host, location.map, location.x, location.y, "down");
  await settle(host);
  return undefined;
}
