import { cryptoRng, randomCall } from "../../../domain/pokemon/rng.js";
import type { Rng } from "../../../domain/pokemon/types.js";
import { getVar, pushScriptText, scriptText, scriptValue, setFlag, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { TowerMon } from "../trainerTower.js";
import { apprenticeMons, apprenticeName, savedApprentice, savedApprentices } from "./apprentice.js";
import { challengeLevel, classGfx, facilityTrainer, frontierState, winStreak, type FrontierBattle } from "./frontier.js";
import { frontierData, titleName } from "./frontierData.js";
import { facilityMon, FRONTIER_LVL, FRONTIER_STAGES_PER_CHALLENGE, randomSetMon, scaledTrainerId, trainerIvs } from "./frontierParty.js";
import type { EmeraldPart } from "./parts.js";
import { towerFriend, towerFriends } from "./towerFriends.js";

/**
 * battle_tower.c: a sala dos parceiros do modo Multi. Seis treinadores da faixa do desafio e, quando há, um aprendiz já
 * formado e outro jogador; cada um conta os dois Pokémon que traz, e o escolhido vai até o fim do desafio.
 */

/** Um candidato: o treinador (trainerIds[0..7]) e os dois Pokémon dele, pela tabela ou, no aprendiz e no outro jogador, pelo lugar na equipe dele. */
export interface TowerPartner {
  trainer: number;
  mons: [number, number];
}

const CANDIDATES = 6;
const APPRENTICE_SPOT = 6;
const FRIEND_SPOT = 7;
/** PARTNER_MSGID_* */
const MESSAGES = ["Intro", "Mon1", "Mon2Ask", "Accept", "Reject"] as const;
const [INTRO, MON1, MON2, ACCEPT] = [0, 1, 2, 3];
const TEXT = "BattleFrontier_BattleTowerMultiPartnerRoom_Text_";

const rngOf = (host: ScriptHost): Rng => host.rng ?? cryptoRng;
const challengeOf = (state: CampaignState): number => Math.floor(winStreak(state) / FRONTIER_STAGES_PER_CHALLENGE);

/** LoadMultiPartnerCandidatesData: seis de classes diferentes, sem repetir espécie entre todos os Pokémon deles. */
function drawCandidates(rng: Rng, state: CampaignState, own: readonly number[]): TowerPartner[] {
  const { mons, trainers } = frontierData();
  const drawn: number[] = [];
  while (drawn.length < CANDIDATES) {
    const id = scaledTrainerId(rng, challengeOf(state), 0);
    if (!drawn.some((other) => other === id || trainers[other]!.facilityClass === trainers[id]!.facilityClass)) drawn.push(id);
  }
  const taken: number[] = [];
  const level50 = frontierState(state).lvl === FRONTIER_LVL.LEVEL_50;
  const draw = (trainer: number, first?: number): number => {
    for (;;) {
      const id = randomSetMon(rng, trainer, level50);
      const { species, item } = mons[id]!;
      if (first !== undefined && mons[first]!.item === item) continue;
      // o jogo só olha a equipe do jogador dentro da volta pelos já sorteados: o primeiro de todos escapa
      if (taken.length && (taken.includes(species) || own.includes(species))) continue;
      taken.push(species);
      return id;
    }
  };
  return drawn.map((trainer) => {
    const first = draw(trainer);
    return { trainer, mons: [first, draw(trainer, first)] };
  });
}

/** O aprendiz formado que já chegou à sequência dele e não repete nenhuma espécie do jogador. */
function drawApprentice(rng: Rng, state: CampaignState, own: readonly number[]): TowerPartner | undefined {
  const ready = savedApprentices(state, frontierState(state).lvl).filter(({ apprentice, threshold }) => Math.floor(threshold / FRONTIER_STAGES_PER_CHALLENGE) <= challengeOf(state) && !apprentice.party.some(({ species }) => own.includes(species)));
  if (!ready.length) return undefined;
  const { trainer, apprentice } = ready[randomCall(rng) % ready.length]!;
  return { trainer, mons: drawPair(rng, [...apprentice.party.keys()]) };
}

/** GetApprenticeMultiPartnerParty e GetRecordMixFriendMultiPartnerParty */
function drawPair(rng: Rng, members: readonly number[]): [number, number] {
  const first = members[randomCall(rng) % members.length]!;
  let second: number;
  do second = members[randomCall(rng) % members.length]!;
  while (second === first);
  return [first, second];
}

/** Outro jogador que já parou nesta altura, com dois Pokémon que o jogador não leva. */
function drawFriend(rng: Rng, state: CampaignState, own: readonly number[]): TowerPartner | undefined {
  const ready = towerFriends(state, frontierState(state).lvl, challengeLevel(state))
    .map(({ trainer, friend, members }) => ({ trainer, friend, members: members.filter((member) => !own.includes(friend.party[member]!.species)) }))
    .filter(({ friend, members }) => Math.floor(friend.streak / FRONTIER_STAGES_PER_CHALLENGE) <= challengeOf(state) && members.length > 1);
  if (!ready.length) return undefined;
  const { trainer, members } = ready[randomCall(rng) % ready.length]!;
  return { trainer, mons: drawPair(rng, members) };
}

function loadPartners(host: ScriptHost): void {
  const { state } = host;
  const rng = rngOf(host);
  const frontier = frontierState(state);
  const own = (frontier.team ?? []).slice(0, 2).map((mon) => mon.species);
  const partners: (TowerPartner | null)[] = drawCandidates(rng, state, own);
  const apprentice = drawApprentice(rng, state, own);
  if (apprentice) {
    partners[APPRENTICE_SPOT] = apprentice;
    setFlag(state, "FLAG_HIDE_BATTLE_TOWER_MULTI_BATTLE_PARTNER_ALT_1", false);
  }
  const friend = drawFriend(rng, state, own);
  if (friend) {
    partners[APPRENTICE_SPOT] ??= null;
    partners[FRIEND_SPOT] = friend;
    setFlag(state, "FLAG_HIDE_BATTLE_TOWER_MULTI_BATTLE_PARTNER_ALT_2", false);
  }
  for (const [spot, partner] of partners.entries()) if (partner) state.vars["VAR_OBJ_GFX_ID_" + spot] = partnerGfx(state, partner.trainer);
  frontier.partners = partners;
}

const partnerGfx = (state: CampaignState, trainer: number): string => classGfx(facilityTrainer(state, trainer)?.facilityClass);

/** GetPotentialPartnerMoveAndSpecies */
function nameMon(host: ScriptHost, { trainer, mons }: TowerPartner, member: 0 | 1): void {
  const { state } = host;
  const saved = savedApprentice(state, trainer);
  const { species, moves } = (saved ?? towerFriend(state, trainer))?.party[mons[member]] ?? frontierData().mons[mons[member]]!;
  state.strVars.STR_VAR_1 = host.gameData?.move(moves[0]!)?.displayName ?? "";
  state.strVars.STR_VAR_2 = host.speciesName(species);
  if (saved) state.strVars.STR_VAR_3 = saved.master;
}

/** PARTNER_MSGID_ACCEPT: os catorze adversários do desafio saem de uma vez, sem o parceiro no meio deles. */
function accept(host: ScriptHost, partner: TowerPartner): void {
  const { state } = host;
  const rng = rngOf(host);
  const frontier = frontierState(state);
  const foes: number[] = [];
  while (foes.length < FRONTIER_STAGES_PER_CHALLENGE * 2) {
    const id = scaledTrainerId(rng, challengeOf(state), Math.floor(foes.length / 2));
    if (id !== partner.trainer && !foes.includes(id)) foes.push(id);
  }
  frontier.trainers = foes;
  frontier.partner = partner;
}

/** ShowPartnerCandidateMessage */
function talk(host: ScriptHost, message: number, collectText: boolean): void {
  const { state } = host;
  // gSpecialVar_LastTalked - 2, que o script também guarda em VAR_TEMP_2
  const partner = frontierState(state).partners?.[Number(getVar(state, "VAR_TEMP_2")) || 0];
  if (!partner) return;
  const saved = savedApprentice(state, partner.trainer);
  const { name, facilityClass } = facilityTrainer(state, partner.trainer)!;
  if (message === INTRO) {
    state.strVars.STR_VAR_1 = saved ? saved.master : titleName(name);
    if (saved) Object.assign(state.strVars, { STR_VAR_2: String(saved.number), STR_VAR_3: apprenticeName(saved.id) });
  } else if (message === MON1 || message === MON2) nameMon(host, partner, message === MON1 ? 0 : 1);
  else if (message === ACCEPT) accept(host, partner);
  if (collectText) pushScriptText(host, scriptText(host, TEXT + (saved ? "Apprentice" + (saved.id + 1) : frontierData().partnerTexts[facilityClass]) + MESSAGES[message]));
}

/** FillPartnerParty */
export function partnerFor(host: ScriptHost): FrontierBattle["partner"] {
  const { state } = host;
  const { partner } = frontierState(state);
  if (!partner) return undefined;
  const rng = rngOf(host);
  const { name, facilityClass } = facilityTrainer(state, partner.trainer)!;
  const { trainerClass, pic } = frontierData().classes[facilityClass]!;
  const saved = savedApprentice(state, partner.trainer);
  const friend = towerFriend(state, partner.trainer);
  let party: TowerMon[];
  if (saved) party = apprenticeMons(host, saved, partner.mons);
  // CreateBattleTowerMon_HandleLevel com lvl50: o parceiro luta no nível do desafio
  else if (friend) party = partner.mons.map((member) => ({ ...friend.party[member]!, level: undefined }));
  else {
    const otId = rng.next32() >>> 0;
    party = partner.mons.map((id) => facilityMon(rng, id, trainerIvs(partner.trainer), otId));
  }
  return { name, trainerClass, pic, party };
}

export const partnerPart: EmeraldPart = {
  async command({ host, state, collectText }, op, args) {
    switch (op) {
      case "tower_loadpartners":
        loadPartners(host);
        return "next";
      case "tower_dopartnermsg":
        talk(host, Number(scriptValue(host, args[0])), collectText);
        return "next";
      case "tower_setpartnergfx":
        state.vars.VAR_OBJ_GFX_ID_E = partnerGfx(state, frontierState(state).partner?.trainer ?? -1);
        return "next";
      default:
        return undefined;
    }
  },
};
