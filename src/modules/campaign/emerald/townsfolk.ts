import { pokeblockGain } from "../../../domain/battle/engine.js";
import { pokeblockName } from "../../battle/battleText.js";
import { getVar, hasFlag, pushScriptText, scriptText, scriptValue, type ScriptHost } from "../script.js";
import { formatInches, monSize } from "../sizeRecord.js";
import type { CampaignState } from "../state.js";
import { trainerCardStars } from "../../trainer-card-render/stars.js";
import type { EmeraldPart } from "./parts.js";

/** Os serviços pequenos das cidades de Hoenn: recordes de tamanho, chaves do Abandoned Ship, elevador, avaliações. */

const read = (state: CampaignState, name: string): number => Number(getVar(state, name)) || 0;

/** pokemon_size_record.c: DEFAULT_MAX_SIZE, o recorde do Marco antes de o jogador bater. */
const DEFAULT_SIZE = 0x8000;
const SIZE_RECORDS: Record<string, { dex: number; record: string; compare?: true }> = {
  GetSeedotSizeRecordInfo: { dex: 273, record: "VAR_SEEDOT_SIZE_RECORD" },
  GetLotadSizeRecordInfo: { dex: 270, record: "VAR_LOTAD_SIZE_RECORD" },
  CompareSeedotSize: { dex: 273, record: "VAR_SEEDOT_SIZE_RECORD", compare: true },
  CompareLotadSize: { dex: 270, record: "VAR_LOTAD_SIZE_RECORD", compare: true },
};
/** COMPARE_SIZE_* */
const SIZE = { CANCELED: 0, WRONG_SPECIES: 1, SMALLER: 2, LARGER: 3, TIED: 4 } as const;

const ROOM_KEY = /^FoundAbandonedShipRoom(\d)Key$/;
const CONDITION = /^CheckLeadMon(Cool|Beauty|Cute|Smart|Tough)$/;
/** O valor que o Fan Club de Slateport pede para dar o Scarf. */
const FAN_CLUB_CONDITION = 200;

/** sFavoritePokeblocksTable, na ordem dos sabores. */
const NO_FLAVOR = { spicy: 0, dry: 0, sweet: 0, bitter: 0, sour: 0, feel: 20 };
const FAVORITES = [
  { ...NO_FLAVOR, color: "red", spicy: 20 },
  { ...NO_FLAVOR, color: "blue", dry: 20 },
  { ...NO_FLAVOR, color: "pink", sweet: 20 },
  { ...NO_FLAVOR, color: "green", bitter: 20 },
  { ...NO_FLAVOR, color: "yellow", sour: 20 },
] as const;

const FRONTIER_SYMBOLS = ["TOWER", "DOME", "PALACE", "ARENA", "FACTORY", "PIKE", "PYRAMID"].flatMap((name) => ["FLAG_SYS_" + name + "_SILVER", "FLAG_SYS_" + name + "_GOLD"]);

/** CountPlayerMuseumPaintings e HasAllFrontierSymbols: as duas estrelas do cartão que saem do save. */
export const emeraldStars = (state: CampaignState): { museumPaintings: number; frontierGoldSymbols: boolean } => ({
  museumPaintings: Object.keys(state.contestWinners?.museum ?? {}).length,
  frontierGoldSymbols: FRONTIER_SYMBOLS.every((flag) => hasFlag(state, flag)),
});

/** CountPlayerTrainerStars: as estrelas do cartão de treinador do Emerald. */
export const trainerStars = async ({ state, pokedex }: Pick<ScriptHost, "state" | "pokedex">): Promise<number> =>
  trainerCardStars({ versionGroup: "emerald", hallOfFame: hasFlag(state, "FLAG_SYS_GAME_CLEAR"), pokedexComplete: Boolean((await pokedex()).hoenn), ...emeraldStars(state) });

/** birch_pc.c GetPokedexRatingText: uma frase a cada 10; o Jirachi e o Deoxys não contam para completar. */
export function pokedexRating(count: number, caught: ReadonlySet<number>): string {
  const extras = Number(caught.has(385)) + Number(caught.has(386));
  const complete = count === 202 || (count === 201 && extras < 2) || (count === 200 && extras === 0);
  if (complete) return "gBirchDexRatingText_DexCompleted";
  return "gBirchDexRatingText_LessThan" + (count > 202 ? 10 : Math.min(200, (Math.floor(count / 10) + 1) * 10));
}

export const TOWNSFOLK_PART: EmeraldPart = {
  async command({ host, state }, op, args) {
    if (op !== "dofieldeffectsparkle") return undefined;
    // o brilho mostra onde a chave está: o lugar entra no menu, como com o Itemfinder
    const [x, y] = [Number(scriptValue(host, args[0])), Number(scriptValue(host, args[1]))];
    const index = host.world.maps[state.map]?.bgs.findIndex((bg) => bg.type === "hidden_item" && bg.x === x && bg.y === y && !(bg.flag && hasFlag(state, bg.flag))) ?? -1;
    if (index >= 0 && !state.session.revealed?.includes(index)) (state.session.revealed ??= []).push(index);
    return "next";
  },
  async special({ host, state, collectText }, name, result) {
    const lead = async () => (await host.party()).find((member) => !member.egg);
    const chosen = async () => (await host.party())[read(state, "VAR_0x8004")];
    const key = ROOM_KEY.exec(name)?.[1];
    if (key) {
      result(hasFlag(state, "FLAG_HIDDEN_ITEM_ABANDONED_SHIP_RM_" + key + "_KEY") ? 1 : 0);
      return "next";
    }
    const condition = CONDITION.exec(name)?.[1]?.toLowerCase() as "cool" | undefined;
    if (condition) {
      result(((await lead())?.condition?.[condition] ?? 0) >= FAN_CLUB_CONDITION ? 1 : 0);
      return "next";
    }
    const size = SIZE_RECORDS[name];
    if (size) {
      const height = host.speciesHeight?.(size.dex) ?? 0;
      const record = Number(state.vars[size.record] ?? DEFAULT_SIZE);
      state.strVars.STR_VAR_3 = formatInches(monSize(height, record));
      if (!size.compare) {
        state.strVars.STR_VAR_1 = host.speciesName(size.dex);
        state.strVars.STR_VAR_2 = record === DEFAULT_SIZE ? "Marco" : host.playerName;
        return "next";
      }
      const slot = read(state, "VAR_RESULT");
      const member = slot < 6 ? (await host.party())[slot] : undefined;
      if (slot >= 6) state.vars.VAR_RESULT = SIZE.CANCELED;
      else if (!member || member.egg || member.dex !== size.dex) state.vars.VAR_RESULT = SIZE.WRONG_SPECIES;
      else {
        const shown = monSize(height, member.sizeHash ?? 0);
        const best = monSize(height, record);
        state.strVars.STR_VAR_2 = formatInches(shown);
        state.vars.VAR_RESULT = shown === best ? SIZE.TIED : shown < best ? SIZE.SMALLER : SIZE.LARGER;
        if (shown > best) state.vars[size.record] = member.sizeHash ?? 0;
      }
      return "next";
    }
    switch (name) {
      case "IsLastMonThatKnowsSurf": {
        const member = await chosen();
        const others = (await host.party()).filter((other) => other.id !== member?.id);
        const last = member?.moves?.[read(state, "VAR_0x8005")] === "surf" && !others.some((other) => other.moves?.includes("surf")) && !(await host.storageKnows?.("surf"));
        state.vars.VAR_RESULT = last ? 1 : 0;
        return "next";
      }
      case "ShowDeptStoreElevatorFloorSelect":
        state.session.boxes = { ...state.session.boxes, floor: floorName(read(state, "VAR_0x8005")) };
        return "next";
      case "CloseDeptStoreElevatorWindow":
        delete state.session.boxes?.floor;
        return "next";
      case "GetPokeblockNameByMonNature": {
        const nature = (await host.partyPokemon?.())?.find((owned) => !owned.data.isEgg)?.data.nature;
        const favorite = nature && FAVORITES.find((block) => pokeblockGain(nature, block) > 0);
        if (favorite) state.strVars.STR_VAR_1 = pokeblockName(favorite.color);
        result(favorite ? 1 : 0);
        return "next";
      }
      case "ShowPokedexRatingMessage":
        if (collectText) pushScriptText(host, scriptText(host, pokedexRating(read(state, "VAR_0x8004"), (await host.caughtSpecies?.()) ?? new Set())));
        return "next";
      case "CountPartyAliveNonEggMons":
        result((await host.party()).filter((member) => !member.egg && !member.fainted).length);
        return "next";
      case "CountPlayerTrainerStars":
        result(await trainerStars(host));
        return "next";
      case "BufferTMHMMoveName": {
        const move = host.machineMove?.(String(getVar(state, "VAR_0x8004")));
        if (move) state.strVars.STR_VAR_2 = move;
        result(move ? 1 : 0);
        return "next";
      }
      case "ShowLinkBattleRecords":
        if (collectText) for (const page of linkRecordPages(host)) pushScriptText(host, page);
        return "next";
      case "CheckDaycareMonReceivedMail":
      case "IsPokerusInParty":
      case "ShouldDistributeEonTicket":
        result(0);
        return "next";
      default:
        return undefined;
    }
  },
};

/** sDeptStoreFloorNames, por DEPT_STORE_FLOORNUM_*. */
function floorName(floor: number): string {
  return floor < 4 ? "B" + (4 - floor) + "F" : floor === 15 ? "Terraço" : floor - 3 + "º andar";
}

/** PrintLinkBattleRecord: o total e os cinco adversários mais enfrentados. */
function linkRecordPages(host: ScriptHost): string[] {
  const records = host.state.linkRecords ?? [];
  const sum = (key: "wins" | "losses" | "draws") => records.reduce((all, record) => all + record[key], 0);
  const line = (record: { wins: number; losses: number; draws: number }) => "V " + record.wins + "  D " + record.losses + "  E " + record.draws;
  return ["Resultados das batalhas de " + host.playerName + "\\nTotal: " + line({ wins: sum("wins"), losses: sum("losses"), draws: sum("draws") }), ...records.map((record) => record.name + "\\n" + line(record))];
}
