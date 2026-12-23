<<<<<<< HEAD
import { storyPart } from "./story.js";
=======
import { battles } from "./battles.js";
>>>>>>> origin/capy/hoenn-batalha
import type { CampaignState, ScriptRun } from "../state.js";
import type { MapEntry, Outcome, ScriptHost } from "../script.js";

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

<<<<<<< HEAD
export const EMERALD_PARTS: readonly EmeraldPart[] = [storyPart];
=======
export const EMERALD_PARTS: readonly EmeraldPart[] = [battles];
>>>>>>> origin/capy/hoenn-batalha
