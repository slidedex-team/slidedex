import { getVar, hasFlag, pushScriptText, type ScriptHost } from "../script.js";
import { seatFacing } from "../cableClub.js";
import type { Destination, Walker } from "../engine.js";
import { mixSecretBases } from "./baseRegistry.js";
import type { EmeraldPart } from "./parts.js";
import { mixRecords } from "./tvMix.js";

/**
 * O Record Corner do Cable Club (record_mixing.c). No bot os registros são os dos outros treinadores do servidor: a
 * atendente liga sempre que há alguém com quem misturar, e sentar mistura na hora.
 */

const LINKUP_SUCCESS = 1;
const LINKUP_SOMEONE_NOT_READY = 2;
const LINK_GROUP_RECORD_CORNER = 12;
const USING_RECORD_CORNER = 4;
const SPOT = /^EventScript_RecordCenter_Spot(\d)$/;

async function linkup(host: ScriptHost): Promise<"next"> {
  host.state.vars.VAR_RESULT = (await host.serverRecords?.())?.length ? LINKUP_SUCCESS : LINKUP_SOMEONE_NOT_READY;
  return "next";
}

export const RECORD_CORNER_PART: EmeraldPart = {
  /** WarpForCableClubActivity: sem fio, o script termina na porta e o jogo leva para a sala. */
  async command({ host, state, run, entry }, op) {
    if (op !== "waitstate" || run.stack.at(-1)?.label !== "CableClub_EventScript_EnterWirelessLinkRoom" || Number(getVar(state, "VAR_0x8004")) !== LINK_GROUP_RECORD_CORNER) return undefined;
    state.vars.VAR_CABLE_CLUB_STATE = USING_RECORD_CORNER;
    state.dynamicWarp = { map: state.map, x: state.player.x, y: state.player.y };
    await entry.enterMap(host, "MAP_RECORD_CORNER", 8, 9, "up");
    return "end";
  },
  async special({ host, state, entry, collectText }, name) {
    switch (name) {
      case "TryRecordMixLinkup":
        return linkup(host);
      case "ValidateMixingGameLanguage":
        return "next";
      // o Direct Corner sem fio: quem lidera e quem entra no grupo é o servidor
      case "TryBecomeLinkLeader":
      case "TryJoinLinkGroup":
        return Number(getVar(state, "VAR_0x8004")) === LINK_GROUP_RECORD_CORNER ? linkup(host) : undefined;
      case "RecordMixingPlayerSpotTriggered": {
        state.player.facing = seatFacing(Number(getVar(state, "VAR_0x8005")));
        // quem já misturou nesta visita só levanta da cadeira
        if (Number(getVar(state, "VAR_TEMP_MIXED_RECORDS"))) return "next";
        state.vars.VAR_TEMP_MIXED_RECORDS = 1;
        const { texts } = host.world;
        if (collectText) pushScriptText(host, texts.gText_MixingRecords!);
        await mixRecords(host, true);
        const bases = hasFlag(state, "FLAG_RECEIVED_SECRET_POWER") ? await host.serverBases?.() : undefined;
        if (bases) mixSecretBases(state, bases);
        if (collectText) pushScriptText(host, texts.gText_RecordMixingComplete!);
        return "next";
      }
      default:
        return undefined;
    }
  },
};

/** As cadeiras da sala, enquanto o jogador não misturou. */
export function recordCornerDestinations({ world, state }: Walker): Destination[] {
  if (state.map !== "MAP_RECORD_CORNER" || Number(getVar(state, "VAR_TEMP_MIXED_RECORDS"))) return [];
  return world.maps[state.map]!.coords.flatMap(({ x, y, script }): Destination[] => {
    const spot = Number(SPOT.exec(script)?.[1] ?? NaN);
    if (Number.isNaN(spot)) return [];
    const label = "Sentar à " + (spot % 2 ? "direita" : "esquerda") + (spot < 2 ? ", em cima" : ", embaixo");
    return [{ key: "seat:" + spot, label, emoji: "🪑", goals: [{ x, y, facing: seatFacing(spot), arrival: { kind: "script", label: script } }], targets: [{ x, y }] }];
  });
}
