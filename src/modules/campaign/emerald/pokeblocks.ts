import { BLENDER_TABLES, blenderRpm } from "../../minigames/berryBlender.js";
import { pokeblockName } from "../../battle/battleText.js";
import { getVar, hasFlag, pauseScript, pushScriptText, SAFARI_FLAG, setFlag } from "../script.js";
import type { EmeraldPart } from "./parts.js";
import { freePokeblockSlot } from "./pokeblockData.js";
import { feederInFront, safariSteps } from "./safari.js";

/** pokeblock.c e berry_blender.c: o que os scripts fazem com o POKéBLOCK CASE e com o Berry Blender. */
export const pokeblockPart: EmeraldPart = {
  async special({ host, state, run, collectText }, name, result) {
    switch (name) {
      case "GetFirstFreePokeblockSlot":
        // o s8 -1 na variável de 16 bits: 65535 com o estojo cheio
        result(freePokeblockSlot(state) & 0xffff);
        return "next";
      case "DoBerryBlending": {
        const opponents = Number(getVar(state, "VAR_0x8004"));
        const npcs = opponents === 1 && !hasFlag(state, "FLAG_HIDE_LILYCOVE_CONTEST_HALL_BLEND_MASTER") ? (["master"] as const) : BLENDER_TABLES[opponents];
        return npcs ? pauseScript(host, run, { kind: "blender", npcs: [...npcs] }) : "next";
      }
      case "EnterSafariMode":
        // safari_zone.c: 30 Safari Balls, 500 passos e os comedouros vazios
        setFlag(state, SAFARI_FLAG);
        state.vars.SLIDEDEX_SAFARI_BALLS = 30;
        state.vars.SLIDEDEX_SAFARI_STEPS = safariSteps(state);
        delete state.feeders;
        return "next";
      case "ExitSafariMode":
        delete state.feeders;
        return undefined;
      case "GetPokeblockFeederInFront": {
        const block = feederInFront(state);
        if (block) state.strVars.STR_VAR_1 = pokeblockName(block.color);
        state.vars.VAR_RESULT = block ? 0 : 0xffff;
        return "next";
      }
      case "OpenPokeblockCaseOnFeeder":
        return pauseScript(host, run, { kind: "pokeblocks", where: "feeder" });
      case "TryBerryBlenderLinkup":
        // o cabo: em vez de procurar os amigos, o jogador chama os outros treinadores (a sala do minijogo)
        return pauseScript(host, run, { kind: "minigame", game: "berry-blender" });
      case "ShowBerryBlenderRecordWindow": {
        const records = state.minigames?.berryBlender ?? [0, 0, 0];
        if (collectText) pushScriptText(host, "BERRY BLENDER\\nRECORDE DE VELOCIDADE MÁXIMA!\\p" + records.map((rpm, index) => index + 2 + " JOGADORES: " + blenderRpm(rpm)).join("\\n"));
        return "next";
      }
      default:
        return undefined;
    }
  },
};
