import { storyPart } from "./story.js";
import { battles } from "./battles.js";
import type { CampaignState, ScriptRun } from "../state.js";
import { DECORATION_PART } from "./decorations.js";
import { SECRET_BASE_PART } from "./secretBase.js";
import type { MapEntry, Outcome, ScriptHost } from "../script.js";
import { berryPart } from "./berries.js";
import { domePart } from "./dome.js";
import { frontierPart } from "./frontier.js";
import { pikePart } from "./pike.js";
import { contestPart } from "./contest.js";
import { contestLadyPart } from "./contestLady.js";
import { pokeblockPart } from "./pokeblocks.js";
import { rotatingTilesPart } from "./rotatingTiles.js";

/** O que um comando ou special recebe: quem joga, o save, o script rodando e como trocar de mapa. */
export interface EmeraldContext {
  host: ScriptHost;
  state: CampaignState;
  run: ScriptRun;
  /** Falso nos scripts de entrada do mapa, que não mostram texto nem param. */
  collectText: boolean;
  entry: MapEntry;
}

/**
 * Um sistema do Emerald (Berries, concursos, Secret Bases, Battle Frontier...), cada um no arquivo dele nesta pasta.
 * undefined quer dizer que o comando não é deste sistema.
 */
export interface EmeraldPart {
  command?(context: EmeraldContext, op: string, args: string[]): Promise<Outcome | undefined>;
  /** result escreve na variável do specialvar; sem ela (special), o script lê VAR_RESULT, que o sistema grava em state.vars. */
  special?(context: EmeraldContext, name: string, result: (value: number) => void): Promise<Outcome | undefined>;
}

export const EMERALD_PARTS: readonly EmeraldPart[] = [
  domePart,
  frontierPart,
  pikePart,
  battles,
  berryPart,
  pokeblockPart,
  SECRET_BASE_PART,
  DECORATION_PART,
  rotatingTilesPart,
  contestLadyPart,
  contestPart,
  storyPart,
];
