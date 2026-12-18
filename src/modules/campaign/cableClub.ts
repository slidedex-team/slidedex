import type { CampaignState, Facing, ScriptPause } from "./state.js";

/**
 * O cabo do Cable Club (cable_club.c, overworld.c): as salas de link do 2º andar do Centro Pokémon, quem está ligado
 * com quem (gLinkPlayers) e as cadeiras. O Discord faz o papel do cabo: cada jogador fala com a atendente no jogo dele
 * e, quando todos escolhem a mesma coisa, entram juntos na sala.
 */

/** As salas de link de verdade (o Record Corner é um nop no FRLG). */
export const LINK_ROOMS = new Set(["MAP_TRADE_CENTER", "MAP_BATTLE_COLOSSEUM_2P", "MAP_BATTLE_COLOSSEUM_4P"]);

export function isLinkRoom(map: string): boolean {
  return LINK_ROOMS.has(map);
}

/** O serviço escolhido na atendente (VAR_0x8004: USING_TRADE_CENTER, USING_SINGLE/DOUBLE/MULTI_BATTLE). */
export type LinkMode = "trade" | "single" | "double" | "multi";

/** gLinkPlayers: quem está na conexão, na ordem dos ids (0 = quem esperou primeiro), e a cadeira de cada um. */
export interface CableLink {
  mode: LinkMode;
  members: string[];
  /** gLocalLinkPlayerId: a posição deste jogador em members (a sala põe cada um em x + id, SpawnLinkPlayers). */
  id: number;
  /** EnterTradeSeat / EnterColosseumPlayerSpot: a cadeira (VAR_0x8005) em que está sentado esperando. */
  seat?: number;
  /** Onde estão os outros da sala agora (a cadeira ocupada não entra no menu; sentado, está ocupado demais para conversar). */
  taken?: { x: number; y: number; userId?: string; name?: string; busy?: boolean; stars?: number }[];
  /** Pelo Direct Corner sem fio (com o Powder Jar): o código C leva para a sala depois do script (WarpForCableClubActivity). */
  wireless?: boolean;
}

export type LinkPause = Extract<ScriptPause, { kind: "link" }>;

/** USING_* de cada serviço (include/constants/cable_club.h). */
export const USING: Record<LinkMode, number> = { single: 1, double: 2, trade: 3, multi: 5 };

/** LINKUP_* (include/constants/cable_club.h). */
export const LINKUP = { success: 1, diffSelections: 3, failed: 5 } as const;

/** CABLE_SEAT_FAILED: o B na cadeira (KeyInterCB_Ready -> LINK_KEY_CODE_EXIT_SEAT). */
export const SEAT_FAILED = 0;

export function linkModeOf(pause: LinkPause): LinkMode {
  return pause.mode === "trade" ? "trade" : pause.format;
}

/** Quantos jogadores o serviço precisa (CableClub_Text_NeedFourPlayers na multi). */
export function linkSize(mode: LinkMode): number {
  return mode === "multi" ? 4 : 2;
}

export const MODE_LABELS: Record<LinkMode, string> = { trade: "Trade Center", single: "Batalha Simples", double: "Batalha Dupla", multi: "Batalha Multi" };

/** A sala de cada serviço e onde o primeiro jogador aparece (os outros ficam do lado: x + id). */
export function linkRoom(mode: LinkMode): { map: string; x: number; y: number } {
  if (mode === "trade") return { map: "MAP_TRADE_CENTER", x: 5, y: 8 };
  if (mode === "multi") return { map: "MAP_BATTLE_COLOSSEUM_4P", x: 5, y: 8 };
  return { map: "MAP_BATTLE_COLOSSEUM_2P", x: 6, y: 8 };
}

/** O estado de quem está esperando o cabo: os convidados (líder) ou o líder em cujo grupo entrou. */
export function waitingOf(state: Pick<CampaignState, "script">): LinkPause | undefined {
  const pause = state.script?.pause;
  return pause?.kind === "link" ? pause : undefined;
}

/** Os jogadores da conexão que um líder montou: ele primeiro, depois os convidados na ordem em que escolheu. */
export function groupOf(leader: string, pause: LinkPause): string[] {
  return [leader, ...(pause.waiting ?? [])];
}

export type LinkMatch =
  /** Alguém esperando por este jogador com o mesmo serviço: entra no grupo (pronto = todos já entraram). */
  | { kind: "join"; leader: string; members: string[]; ready: boolean }
  /** Quem chamou escolheu outro serviço: LINKUP_DIFF_SELECTIONS. */
  | { kind: "diff"; leader: string; mode: LinkMode };

/**
 * TryTradeLinkup / TryBattleLinkup do lado de quem chega: procura um líder que chamou este jogador (ou o escolhido no
 * menu). O grupo fica pronto quando todos os convidados entraram (os outros já estão com joined = líder).
 */
export function matchLink(me: string, mode: LinkMode, leader: string | undefined, rows: { userId: string; state: Pick<CampaignState, "script"> }[]): LinkMatch | undefined {
  const candidates = rows.filter((row) => row.userId !== me && waitingOf(row.state)?.waiting?.includes(me) && (!leader || row.userId === leader));
  const same = candidates.find((row) => linkModeOf(waitingOf(row.state)!) === mode);
  if (!same) {
    const other = candidates[0];
    return other ? { kind: "diff", leader: other.userId, mode: linkModeOf(waitingOf(other.state)!) } : undefined;
  }
  const members = groupOf(same.userId, waitingOf(same.state)!);
  const joined = new Set([same.userId, me, ...rows.filter((row) => waitingOf(row.state)?.joined === same.userId && linkModeOf(waitingOf(row.state)!) === mode).map((row) => row.userId)]);
  return { kind: "join", leader: same.userId, members, ready: members.every((id) => joined.has(id)) };
}

/** Os dois estão ligados na mesma conexão (o mapa da sala só mostra quem está nela). */
export function linkedWith(state: Pick<CampaignState, "link">, userId: string): boolean {
  return Boolean(state.link?.members.includes(userId));
}

/** Os jogadores da conexão sentados agora: a cadeira de cada um (quem não está sentado fica de fora). */
export function seatedOf(link: CableLink, states: Map<string, Pick<CampaignState, "link" | "script" | "map">>): Map<string, number> {
  const seated = new Map<string, number>();
  for (const id of link.members) {
    const other = states.get(id);
    const seat = other?.link?.seat;
    if (other && seat !== undefined && other.script?.pause?.kind === "seat" && isLinkRoom(other.map) && other.link?.members.join() === link.members.join()) seated.set(id, seat);
  }
  return seated;
}

/** GetCableClubPartnersReady: todos os da conexão sentados, cada um numa cadeira (CABLE_SEAT_SUCCESS). */
export function allSeated(link: CableLink, seated: Map<string, number>): boolean {
  return link.members.length === linkSize(link.mode) && link.members.every((id) => seated.has(id)) && new Set(seated.values()).size === seated.size;
}

/**
 * Os lados da Batalha Multi: as cadeiras 0 e 2 (as da esquerda, viradas para a direita) contra 1 e 3, como os ids da
 * multi (o parceiro é id ^ 2). Nas outras batalhas, quem sentou na 0 contra quem sentou na 1.
 */
export function battleOrder(seated: Map<string, number>): string[] {
  const bySeat = [...seated.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  return bySeat.length === 4 ? [bySeat[0]!, bySeat[2]!, bySeat[1]!, bySeat[3]!] : bySeat;
}

/** GetDirectionForEventScript: nas cadeiras pares o jogador olha para a direita, nas ímpares para a esquerda. */
export function seatFacing(seat: number): Facing {
  return seat % 2 === 0 ? "right" : "left";
}

/** O nome de cada cadeira no menu do mapa. */
export function seatLabel(map: string, seat: number): string {
  if (map === "MAP_TRADE_CENTER") return seat % 2 === 0 ? "Sentar à esquerda" : "Sentar à direita";
  const side = seat % 2 === 0 ? "Lado esquerdo" : "Lado direito";
  if (map === "MAP_BATTLE_COLOSSEUM_4P") return side + (seat < 2 ? " (em cima)" : " (embaixo)");
  return side;
}

/** A cadeira de cada gatilho das salas (TradeCenter_EventScript_Chair0, BattleColosseum_2P_EventScript_PlayerSpot1...). */
export function seatOfScript(script: string): number | undefined {
  const match = /^(?:TradeCenter_EventScript_Chair|BattleColosseum_[24]P_EventScript_PlayerSpot)(\d)$/.exec(script);
  return match ? Number(match[1]) : undefined;
}

/** sTrainerCardColorNames: a cor do cartão pelas estrelas ("É um cartão de Bronze!"). */
export const CARD_COLORS = ["de Bronze", "de Cobre", "de Prata", "de Ouro"];
