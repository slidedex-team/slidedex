import type { ScriptRun } from "./state.js";
import { formatText, getVar, hasFlag, pauseScript, pushScriptText, scriptText, scriptValue, setFlag, setObjectAt, trainerFlag, type MapEntry, type Outcome, type ScriptHost } from "./script.js";
import { emeraldParts } from "./emerald/parts.js";
import { pushCall } from "./emerald/matchCall.js";
import { registeredFlag } from "./emerald/rematches.js";
import { countStat } from "./emerald/tv.js";
import { cryptoRng, randomCall } from "../../domain/pokemon/rng.js";
import { isOutdoors } from "./world.js";

/**
 * O que os scripts do Emerald têm e os do FireRed não. O interpretador (script.ts) pergunta aqui primeiro quando o save é
 * de Hoenn; undefined quer dizer que o comando é igual nos dois jogos e segue o caminho de sempre.
 */

/** Comandos que no Emerald só mudam a transição da tela (ou o nome) e fazem o mesmo que outro. */
const COMMAND_ALIASES: Record<string, string> = {
  warpsilent: "warp",
  warpdoor: "warp",
  warpteleport: "warp",
  warpwhitefade: "warp",
  warpmossdeepgym: "warp",
  setorcopyvar: "setvar",
  applywaitmovement: "applymovement",
  messageinstant: "message",
  braillemsgbox: "braillemessage",
};

/** special do Emerald que fazem o mesmo que um do FireRed com outro nome. */
const SPECIAL_ALIASES: Record<string, string> = {
  ScriptGetPartyMonSpecies: "GetPartyMonSpecies",
  GetLeadMonFriendshipScore: "GetLeadMonFriendship",
  GetPlayerBigGuyGirlString: "BufferBigGuyOrBigGirlString",
  BattleSetup_StartLegendaryBattle: "StartLegendaryBattle",
  StartRegiBattle: "StartLegendaryBattle",
  BattleSetup_StartLatiBattle: "StartLegendaryBattle",
  ScriptCheckFreePokemonStorageSpace: "IsThereRoomInAnyBoxForMorePokemon",
  Special_ShowDiploma: "ShowDiploma",
  GameClear: "EnterHallOfFame",
  HasEnoughBerryPowder: "Script_HasEnoughBerryPowder",
  TakeBerryPowder: "Script_TakeBerryPowder",
  GetDaycareCostAndPrepareString: "GetDaycareCost",
  MoveDeleterChooseMoveToForget: "SelectMoveDeleterMove",
  ShowEasyChatProfile: "ShowEasyChatMessage",
  // os nomes do pokeruby
  sub_80818A4: "DoOrbEffect",
  sub_80818FC: "FadeOutOrbEffect",
  sub_8081924: "Script_FadeOutMapMusic",
  ScrSpecial_StartGroudonKyogreBattle: "StartLegendaryBattle",
  ScrSpecial_StartRayquazaBattle: "StartLegendaryBattle",
  ScrSpecial_HealPlayerParty: "HealPlayerParty",
};

export const emeraldCommandName = (op: string): string => COMMAND_ALIASES[op] ?? op;
export const emeraldSpecialName = (name: string): string => SPECIAL_ALIASES[name] ?? name;

/** starter_choose.c sStarterMon. */
export const HOENN_STARTERS = ["SPECIES_TREECKO", "SPECIES_TORCHIC", "SPECIES_MUDKIP"] as const;

/** time_events.c UpdateShoalTideFlag: as horas de maré alta. */
const HIGH_TIDE = new Set([0, 1, 2, 9, 10, 11, 12, 13, 14, 21, 22, 23]);

/** gLocalTime: os dias desde que o jogo começou e a hora do relógio do quarto. */
const localTime = (host: ScriptHost) => host.localTime?.() ?? { days: 0, hours: 12, minutes: 0 };

/** setdivewarp, setholewarp: MAP, saída | MAP, x, y | MAP, saída, x, y (WARP_ID_NONE usa x e y). */
function warpTarget(host: ScriptHost, args: string[]): { map: string; x: number; y: number } {
  const [map = "", ...rest] = args;
  const numbers = rest.map((arg) => Number(scriptValue(host, arg)));
  const id = numbers.length === 2 ? undefined : numbers[0];
  const exit = id === undefined || Number.isNaN(id) || id < 0 || id === 255 ? undefined : host.world.maps[map]?.warps[id];
  const [x = 0, y = 0] = numbers.slice(-2);
  return exit ? { map, x: exit.x, y: exit.y } : { map, x, y };
}

export async function emeraldCommand(host: ScriptHost, run: ScriptRun, op: string, args: string[], collectText: boolean, entry: MapEntry): Promise<Outcome | undefined> {
  const { state } = host;
  for (const part of emeraldParts()) {
    const outcome = await part.command?.({ host, state, run, collectText, entry }, op, args);
    if (outcome) return outcome;
  }
  switch (op) {
    case "setobjectxy":
      setObjectAt(host, args[0]!, Number(scriptValue(host, args[1])), Number(scriptValue(host, args[2])));
      return "next";
    case "setdivewarp":
      state.diveWarp = warpTarget(host, args);
      return "next";
    case "setdynamicwarp":
      state.dynamicWarp = warpTarget(host, args);
      return "next";
    case "setescapewarp":
      state.escapeWarp = warpTarget(host, args);
      return "next";
    case "setholewarp":
      state.holeWarp = warpTarget(host, args);
      return "next";
    case "warphole":
      // ScrCmd_warphole com MAP_UNDEFINED: cai no buraco que o setholewarp do andar marcou
      if (args[0] !== "MAP_UNDEFINED" || !state.holeWarp) return undefined;
      await entry.enterMap(host, state.holeWarp.map, state.player.x, state.player.y, state.player.facing);
      return "end";
    case "setweather":
      // SetSavedWeather: vale até sair do mapa (o cabeçalho do próximo mapa traz o dele)
      state.session.weather = args[0]!;
      return "next";
    case "incrementgamestat":
      countStat(state, args[0]!.replace(/^GAME_STAT_/, ""));
      return "next";
    case "dofieldeffect":
      // FldEff_UseCutOnTree e FldEff_UseRockSmash, falando com a árvore ou com a pedra
      if (args[0] === "FLDEFF_USE_CUT_ON_TREE") countStat(state, "USED_CUT");
      if (args[0] === "FLDEFF_USE_ROCK_SMASH") countStat(state, "USED_ROCK_SMASH");
      return undefined;
    case "bufferstring":
      state.strVars[args[0]!] = scriptText(host, args[1]!);
      return "next";
    case "bufferitemnameplural": {
      // CopyItemNameHandlePlural: só a Poké Ball e as Berries têm plural
      const item = String(scriptValue(host, args[1]));
      const name = host.itemName(item);
      const many = Number(scriptValue(host, args[2])) >= 2;
      state.strVars[args[0]!] = !many ? name : item === "ITEM_POKE_BALL" ? name + "s" : name.replace(/ Berry$/, " Berries");
      return "next";
    }
    case "buffertrainername":
      state.strVars[args[0]!] = (await host.trainerName?.(String(scriptValue(host, args[1]))))?.name ?? "";
      return "next";
    case "buffertrainerclassname":
      state.strVars[args[0]!] = (await host.trainerName?.(String(scriptValue(host, args[1]))))?.className ?? "";
      return "next";
    case "yesnobox":
      return pauseScript(host, run, { kind: "yesno", multichoice: false });
    case "pokenavcall":
      if (collectText) pushCall(host, formatText(host, scriptText(host, args[0]!)));
      return "next";
    case "register_matchcall": {
      // SetMatchCallRegisteredFlag e Std_RegisteredInMatchCall: "{classe} {nome} foi registrado no PokéNav"
      const trainer = String(scriptValue(host, args[0]));
      setFlag(state, registeredFlag(trainer));
      const who = await host.trainerName?.(trainer);
      state.strVars.STR_VAR_1 = who?.className ?? "";
      state.strVars.STR_VAR_2 = who?.name ?? "";
      const text = scriptText(host, "gText_RegisteredTrainerinPokeNav");
      if (collectText) pushScriptText(host, text);
      return "next";
    }
    default:
      return undefined;
  }
}

export async function emeraldSpecial(host: ScriptHost, run: ScriptRun, name: string, result: (value: number) => void, collectText: boolean, entry: MapEntry): Promise<Outcome | undefined> {
  const { state } = host;
  for (const part of emeraldParts()) {
    const outcome = await part.special?.({ host, state, run, collectText, entry }, name, result);
    if (outcome) return outcome;
  }
  const var8004 = () => Number(getVar(state, "VAR_0x8004")) || 0;
  switch (name) {
    case "ChooseStarter":
      // starter_choose.c: a mala do Birch com as três Poké Balls; não dá para sair sem escolher (CB2_GiveStarter segue)
      return pauseScript(host, run, { kind: "starter" });
    case "StartWallClock":
      // a hora já foi escolhida no cadastro: o relógio do quarto abre nela e só pergunta se está certa
      return pauseScript(host, run, { kind: "clock", set: true, confirm: true });
    case "Special_ViewWallClock":
      return pauseScript(host, run, { kind: "clock", set: false });
    case "GetRivalSonDaughterString":
      state.strVars.STR_VAR_1 = host.female ? "filho" : "filha";
      return "next";
    case "StorePlayerCoordsInVars":
      state.vars.VAR_0x8004 = state.player.x;
      state.vars.VAR_0x8005 = state.player.y;
      return "next";
    case "PlayerHasBerries":
      result(Object.entries((await host.bagItems?.()) ?? {}).some(([item, quantity]) => item.endsWith("-berry") && quantity > 0) ? 1 : 0);
      return "next";
    case "IsStarterInParty": {
      const starter = host.speciesDex(HOENN_STARTERS[Number(getVar(state, "VAR_STARTER_MON"))] ?? HOENN_STARTERS[0]);
      result((await host.party()).some((member) => !member.egg && member.dex === starter) ? 1 : 0);
      return "next";
    }
    case "IsGrassTypeInParty":
      state.vars.VAR_RESULT = (await host.party()).some((member) => !member.egg && host.speciesTypes?.(member.dex).includes("grass")) ? 1 : 0;
      return "next";
    case "CheckRelicanthWailord": {
      // braille_puzzles.c: o Wailord na frente e o Relicanth por último
      const party = await host.party();
      const is = (member: (typeof party)[number] | undefined, species: string) => Boolean(member && !member.egg && member.dex === host.speciesDex(species));
      result(is(party[0], "SPECIES_WAILORD") && is(party.at(-1), "SPECIES_RELICANTH") ? 1 : 0);
      return "next";
    }
    case "ScriptGetPokedexInfo": {
      // birch_pc.c: VAR_0x8004 = 0 conta Hoenn, senão a nacional
      const dex = await host.pokedex();
      const regional = var8004() === 0;
      state.vars.VAR_0x8005 = regional ? dex.seen : (dex.nationalSeen ?? dex.seen);
      state.vars.VAR_0x8006 = regional ? dex.caught : (dex.nationalCaught ?? dex.caught);
      result(hasFlag(state, "FLAG_SYS_NATIONAL_DEX") ? 1 : 0);
      return "next";
    }
    case "HasAllHoennMons":
      result((await host.pokedex()).hoenn ? 1 : 0);
      return "next";
    case "TryUpdateRusturfTunnelState": {
      const opened = hasFlag(state, "FLAG_RUSTURF_TUNNEL_OPENED") || state.map !== "MAP_RUSTURF_TUNNEL";
      const rock = opened ? 0 : hasFlag(state, "FLAG_HIDE_RUSTURF_TUNNEL_ROCK_1") ? 4 : hasFlag(state, "FLAG_HIDE_RUSTURF_TUNNEL_ROCK_2") ? 5 : 0;
      if (rock) state.vars.VAR_RUSTURF_TUNNEL_STATE = rock;
      result(rock ? 1 : 0);
      return "next";
    }
    case "GetPlayerTrainerIdOnesDigit":
      result((host.trainerId ?? 0) % 10);
      return "next";
    case "GetDaysUntilPacifidlogTMAvailable":
      result(Math.max(0, 7 - (localTime(host).days - Number(getVar(state, "VAR_PACIFIDLOG_TM_RECEIVED_DAY")))));
      return "next";
    case "SetPacifidlogTMReceivedDay":
      state.vars.VAR_PACIFIDLOG_TM_RECEIVED_DAY = localTime(host).days;
      result(localTime(host).days);
      return "next";
    case "GetWeekCount":
      result(Math.min(9999, Math.floor(localTime(host).days / 7)));
      return "next";
    case "UpdateShoalTideFlag": {
      // só entrando de fora: de uma sala para a outra da Shoal Cave a maré não muda
      const from = state.lastWarpMap ? host.world.maps[state.lastWarpMap] : undefined;
      if (from && isOutdoors(from)) setFlag(state, "FLAG_SYS_SHOAL_TIDE", HIGH_TIDE.has(localTime(host).hours));
      return "next";
    }
    case "SetRoute119Weather":
    case "SetRoute123Weather": {
      const from = state.lastWarpMap ? host.world.maps[state.lastWarpMap] : undefined;
      if (!from || !isOutdoors(from)) state.session.weather = name === "SetRoute119Weather" ? "WEATHER_ROUTE119_CYCLE" : "WEATHER_ROUTE123_CYCLE";
      return "next";
    }
    case "SetSSTidalFlag":
      setFlag(state, "FLAG_SYS_CRUISE_MODE");
      state.vars.VAR_CRUISE_STEP_COUNT = 0;
      return "next";
    case "ResetSSTidalFlag":
      setFlag(state, "FLAG_SYS_CRUISE_MODE", false);
      return "next";
    case "ResetHealLocationFromDewford":
      if (state.respawn === "HEAL_LOCATION_DEWFORD_TOWN") state.respawn = "HEAL_LOCATION_PETALBURG_CITY";
      return "next";
    case "FoundBlackGlasses":
      result(hasFlag(state, "FLAG_HIDDEN_ITEM_ROUTE_116_BLACK_GLASSES") ? 1 : 0);
      return "next";
    case "SetTrickHouseNuggetFlag":
    case "ResetTrickHouseNuggetFlag":
      setFlag(state, "FLAG_HIDDEN_ITEM_TRICK_HOUSE_NUGGET", name === "SetTrickHouseNuggetFlag");
      return "next";
    case "SetMirageTowerVisibility": {
      // mirage_tower.c: metade das vezes, até o evento da torre acabar
      const visible = !Number(getVar(state, "VAR_MIRAGE_TOWER_STATE")) && (randomCall(host.rng ?? cryptoRng) % 2 === 1 || hasFlag(state, "FLAG_FORCE_MIRAGE_TOWER_VISIBLE"));
      setFlag(state, "FLAG_MIRAGE_TOWER_VISIBLE", visible);
      return "next";
    }
    case "IsTrainerRegistered":
      result(hasFlag(state, registeredFlag(String(getVar(state, "VAR_0x8004")))) ? 1 : 0);
      return "next";
    case "GetTrainerFlag":
      result(hasFlag(state, trainerFlag(String(getVar(state, "TRAINER_BATTLE_OPPONENT_A")))) ? 1 : 0);
      return "next";
    case "InitBirchState":
      state.vars.VAR_BIRCH_STATE = 0;
      return "next";
    case "GetMomOrDadStringForTVMessage": {
      // tv.c: na casa do jogador é sempre a mãe; nas outras sorteia uma vez (VAR_TEMP_3) e fica
      const home = host.female ? "MAP_LITTLEROOT_TOWN_MAYS_HOUSE_1F" : "MAP_LITTLEROOT_TOWN_BRENDANS_HOUSE_1F";
      if (state.map === home) state.vars.VAR_TEMP_3 = 1;
      else if (!Number(getVar(state, "VAR_TEMP_3"))) state.vars.VAR_TEMP_3 = randomCall(host.rng ?? cryptoRng) % 2 ? 1 : 2;
      const which = Number(getVar(state, "VAR_TEMP_3"));
      state.strVars.STR_VAR_1 = which === 1 || (which > 2 && which % 2 === 0) ? "a MÃE" : "o PAI";
      return "next";
    }
    default:
      return undefined;
  }
}

/** CB2_GiveStarter: o inicial no nível 5 e, logo em seguida, a primeira batalha (o Zigzagoon nível 2 que corre atrás do Birch). */
export async function giveStarter(host: ScriptHost, choice: number): Promise<{ species: number; level: number }> {
  const { state } = host;
  const index = HOENN_STARTERS[choice] ? choice : 0;
  state.vars.VAR_STARTER_MON = index;
  const id = await host.giveMon(host.speciesDex(HOENN_STARTERS[index]!)!, 5);
  if (id !== undefined) state.lastGiven = id;
  return { species: host.speciesDex("SPECIES_ZIGZAGOON")!, level: 2 };
}
