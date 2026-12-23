import { storyPart } from "./story.js";
import { apprenticePart } from "./apprentice.js";
import { battles } from "./battles.js";
import type { CampaignState, ScriptRun } from "../state.js";
import { DECOR_EFFECTS_PART } from "./decorEffects.js";
import { EASY_CHAT_PART } from "./easyChat.js";
import { DECORATION_PART } from "./decorations.js";
import { FAN_CLUB_PART } from "./fanClub.js";
import { INTERVIEW_PART } from "./interviews.js";
import { LUCK_PART } from "./luck.js";
import { REMATCH_PART } from "./rematches.js";
import { POKENAV_PART } from "./pokenav.js";
import { SECRET_BASE_PART } from "./secretBase.js";
import { TV_PART } from "./tvPart.js";
import type { MapEntry, Outcome, ScriptHost } from "../script.js";
import { berryPart } from "./berries.js";
import { TENT_PART } from "./battleTents.js";
import { domePart } from "./dome.js";
import { filmPart } from "./films.js";
import { frontierPart } from "./frontier.js";
import { pikePart } from "./pike.js";
import { pyramidPart } from "./pyramid.js";
import { contestPart } from "./contest.js";
import { contestLadyPart } from "./contestLady.js";
import { pokeblockPart } from "./pokeblocks.js";
import { RIBBON_PART } from "./ribbons.js";
import { CYCLING_PART } from "./cycling.js";
import { FRONTIER_SERVICES_PART } from "./frontierServices.js";
import { TOWNSFOLK_PART } from "./townsfolk.js";
import { rotatingTilesPart } from "./rotatingTiles.js";
import { LILYCOVE_LADY_PART } from "./lilycoveLady.js";
import { MAUVILLE_MAN_PART } from "./mauvilleMan.js";
import { WALDA_PART } from "./walda.js";
import { RECORD_CORNER_PART } from "./recordCorner.js";
import { TRAINER_HILL_PART } from "./trainerHill.js";
import { roulettePart } from "./roulette.js";
import { slotsPart } from "./slots.js";
import { VISITING_HOUSE_PART } from "./visitingHouse.js";
import { partnerPart } from "./towerPartners.js";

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

/** Montada no uso: os sistemas e o script.ts se importam, e um deles pode ainda não ter carregado aqui. */
export const emeraldParts = (): readonly EmeraldPart[] => [
  // antes do frontierPart: no nível das tendas alguns comandos dele usam outras tabelas
  TENT_PART,
  domePart,
  frontierPart,
  pikePart,
  pyramidPart,
  TRAINER_HILL_PART,
  apprenticePart,
  partnerPart,
  battles,
  berryPart,
  pokeblockPart,
  SECRET_BASE_PART,
  DECORATION_PART,
  rotatingTilesPart,
  LILYCOVE_LADY_PART,
  contestLadyPart,
  contestPart,
  RIBBON_PART,
  DECOR_EFFECTS_PART,
  EASY_CHAT_PART,
  INTERVIEW_PART,
  FAN_CLUB_PART,
  LUCK_PART,
  TV_PART,
  REMATCH_PART,
  POKENAV_PART,
  CYCLING_PART,
  TOWNSFOLK_PART,
  FRONTIER_SERVICES_PART,
  MAUVILLE_MAN_PART,
  WALDA_PART,
  RECORD_CORNER_PART,
  roulettePart,
  slotsPart,
  VISITING_HOUSE_PART,
  filmPart,
  storyPart,
];
