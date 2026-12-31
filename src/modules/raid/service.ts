import type { Container } from "../../core/container.js";
import { regionOf } from "../../db/saves.js";
import type { RegionId } from "../../domain/games.js";
import { playerQueue } from "../../core/playerQueue.js";
import { afterCommit, atomic } from "../../db/atomic.js";
import type { WildBattle } from "../../domain/battle/index.js";
import type { BattleOutcome } from "../../domain/battle/types.js";
import { expMultiplier } from "../events/service.js";
import { spotFor, spotText } from "../region/twin.js";
import { monMention } from "../pokemon/monEmoji.js";
import { growRaid, RAID_CLAIM_MS, RAID_ROOM, raidCrowd, raidFoeOf, raidPercent, raidPool, type Raid, type RaidClaim } from "./rules.js";

/**
 * As raids na memória: um turno lê o chefe, joga e devolve o HP sem nenhuma espera no meio, então dois turnos ao mesmo
 * tempo nunca se atropelam. O banco guarda tudo logo depois, para o reinício.
 */
const raids = new Map<string, Raid>();
const claims = new Map<string, RaidClaim>();
let loading: Promise<void> | undefined;
let listener: RaidListener | undefined;
/** As gravações de uma raid, uma por vez: a última é sempre a mais nova. */
const inWriteOrder = playerQueue();
const KEEP_MS = 7 * 86_400_000;

/** Quem mostra a raid no Discord e no site e encerra as batalhas quando ela acaba (RaidHerald). */
export interface RaidListener {
  changed(raid: Raid): void;
  over(raid: Raid): void;
}

export function setRaidListener(next: RaidListener | undefined): void {
  listener = next;
}

const claimKey = (raidId: string, userId: string) => raidId + ":" + userId;

/** As raids e as EXP guardadas vêm do banco uma vez (o clique logo depois de o bot ligar espera por isso). */
export function raidsReady(container: Container): Promise<void> {
  loading ??= loadRaids(container).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

/** Lê do banco. O que mudou aqui e ainda não foi gravado continua valendo. */
export async function loadRaids(container: Container): Promise<void> {
  const { rooms } = container;
  if (!rooms) return;
  const [saved, stored] = await Promise.all([rooms.list<Raid>("raid"), rooms.list<RaidClaim>("raid-exp")]);
  for (const raid of saved) {
    const known = raids.get(raid.guildId);
    if (!known || (known.id === raid.id && known.version < raid.version) || (known.id !== raid.id && known.start < raid.start)) raids.set(raid.guildId, raid);
  }
  for (const claim of stored) claims.set(claimKey(claim.raidId, claim.userId), claim);
}

/** A raid do servidor, mesmo que já tenha acabado. */
export function raidOfGuild(guildId: string): Raid | undefined {
  return raids.get(guildId);
}

export function allRaids(): Raid[] {
  return [...raids.values()];
}

/** A raid de agora no servidor (desde o aviso). */
export function raidIn(guildId: string | null | undefined, now = Date.now()): Raid | undefined {
  const raid = guildId ? raids.get(guildId) : undefined;
  return raid && isLive(raid, now) ? raid : undefined;
}

function isLive(raid: Raid, now: number): boolean {
  return raid.state === "active" && raid.end > now;
}

export function raidById(id: string): Raid | undefined {
  return allRaids().find((raid) => raid.id === id);
}

export function liveRaid(id: string, now = Date.now()): Raid | undefined {
  const raid = raidById(id);
  return raid && isLive(raid, now) ? raid : undefined;
}

export function putRaid(raid: Raid): void {
  raids.set(raid.guildId, raid);
}

/** Para os testes: começa do zero. */
export function resetRaids(): void {
  raids.clear();
  claims.clear();
  loading = undefined;
  listener = undefined;
}

/** Entra na raid: a vaga é dele na hora. O undo devolve tudo se a batalha não começar. */
export function enterRaid(guildId: string | null | undefined, userId: string, map: string, now = Date.now()): { raid: Raid; undo: () => void } | { error: string } {
  const raid = raidIn(guildId, now);
  if (!raid || spotFor(raid, regionOf(userId))?.map !== map) return { error: "A raid não está mais aqui." };
  if (now < raid.start) return { error: "A raid começa <t:" + Math.floor(raid.start / 1000) + ":R>. Espere aqui e entre na hora." };
  const known = raid.fighters[userId];
  if (raidCrowd(raid, now, userId) >= RAID_ROOM) return { error: "A raid está cheia: " + RAID_ROOM + " treinadores batalham ao mesmo tempo. Quando alguém sair, entra outro." };
  const before = { pokemon: raid.pokemon, bars: raid.bars, maxBars: raid.maxBars, version: raid.version };
  if (!known && Object.keys(raid.fighters).length) growRaid(raid);
  raid.fighters[userId] = { damage: 0, party: [], ...known, inside: true, at: now, seen: raidPool(raid) };
  raid.version++;
  const entered = raid.version;
  return {
    raid,
    undo: () => {
      if (known) raid.fighters[userId] = { ...known, inside: false };
      else delete raid.fighters[userId];
      // ninguém mexeu na raid desde então: as barras dele também saem
      if (!known && raid.version === entered) Object.assign(raid, before);
      raid.version++;
    },
  };
}

/** O que os outros fizeram desde o último turno deste jogador. */
export function raidNews(raid: Raid, userId: string): string[] {
  const fighter = raid.fighters[userId];
  if (!fighter) return [];
  const share = ((fighter.seen - raidPool(raid)) / (raid.maxBars * raid.maxHp)) * 100;
  return share >= 1 ? ["-# 🤝 Os outros treinadores tiraram " + Math.round(share) + "% do HP do chefe desde o seu último turno."] : [];
}

/** Antes do turno: o chefe entra na batalha como ele está agora. */
export function syncRaidBattle(raid: Raid, userId: string, battle: WildBattle): void {
  battle.syncRaid(raidFoeOf(raid), raid.fighters[userId]?.damage ?? battle.raid?.dealt ?? 0);
}

/** Depois do turno: o HP, as barras e o status voltam para a raid. fought = ids dos Pokémon que já lutaram nesta batalha. */
export function noteRaidTurn(raid: Raid, userId: string, battle: WildBattle, outcome: BattleOutcome | undefined, fought: number[], now = Date.now()): void {
  const foe = battle.raidFoe();
  raid.pokemon = { ...raid.pokemon, hp: foe.hp, status: foe.status, sleepTurns: foe.sleepTurns || null };
  raid.bars = foe.bars;
  const fighter = (raid.fighters[userId] ??= { damage: 0, inside: true, at: now, seen: 0, party: [] });
  fighter.damage = battle.raid?.dealt ?? fighter.damage;
  fighter.at = now;
  fighter.seen = raidPool(raid);
  fighter.inside = true;
  if (outcome) noteLeft(raid, userId, fought);
  raid.version++;
  if (raidPool(raid) > 0) return;
  raid.state = "defeated";
  raid.winner = userId;
  raid.endedAt = now;
  // quem deu o último golpe já ganhou na batalha dele (se ainda tinha alguém de pé)
  if (outcome?.type === "foe-fainted") fighter.paid = true;
  for (const [id, entry] of Object.entries(raid.fighters)) if (!entry.inside && !entry.paid) keepClaim(raid, id, now);
}

function noteLeft(raid: Raid, userId: string, fought: number[]): void {
  const fighter = raid.fighters[userId];
  if (!fighter) return;
  fighter.inside = false;
  fighter.party = [...new Set([...fighter.party, ...fought])];
}

/** A batalha dele acabou sem turno (parado por muito tempo). */
export function leaveRaid(raid: Raid, userId: string, fought: number[]): void {
  noteLeft(raid, userId, fought);
  raid.version++;
}

/** A batalha aberta quando a raid acabou foi encerrada. O undo vale se a gravação falhar. */
export function markRaidPaid(raid: Raid, userId: string): () => void {
  const fighter = raid.fighters[userId];
  if (!fighter) return () => undefined;
  const before = { ...fighter };
  Object.assign(fighter, { inside: false, paid: true });
  raid.version++;
  return () => void Object.assign(fighter, before, { paid: before.paid ?? false });
}

/** A EXP de quem tirou HP e não está na batalha fica guardada até ele receber no jogo. */
export function keepClaim(raid: Raid, userId: string, now = Date.now()): RaidClaim | undefined {
  const fighter = raid.fighters[userId];
  if (!fighter || fighter.damage <= 0 || !fighter.party.length) return undefined;
  const claim: RaidClaim = {
    raidId: raid.id,
    userId,
    pokemon: { ...raid.pokemon, hp: raid.maxHp, status: null, sleepTurns: null },
    dealt: fighter.damage,
    party: fighter.party,
    bonus: expMultiplier(now),
    until: now + RAID_CLAIM_MS,
  };
  claims.set(claimKey(raid.id, userId), claim);
  return claim;
}

export function claimOf(raidId: string, userId: string): RaidClaim | undefined {
  return claims.get(claimKey(raidId, userId));
}

/** As EXP de raid que o jogador ainda não recebeu, da mais antiga para a mais nova (só as que já estão no banco). */
export function raidClaims(userId: string, now = Date.now()): RaidClaim[] {
  return [...claims.values()].filter((claim) => claim.userId === userId && claim.until > now && (raidById(claim.raidId)?.settled ?? true)).sort((a, b) => a.until - b.until);
}

/** O jogo da pessoa foi apagado: a EXP que esperava por ela some da memória (do banco, o reset já tirou). */
export function forgetClaims(userId: string): void {
  for (const [key, claim] of claims) if (claim.userId === userId) claims.delete(key);
}

/** Tira a EXP guardada do banco (dentro de atomic, junto com o que ela paga). */
export async function dropClaim(container: Container, claim: RaidClaim): Promise<void> {
  await container.rooms?.delete("raid-exp", claimKey(claim.raidId, claim.userId));
  afterCommit(() => claims.delete(claimKey(claim.raidId, claim.userId)));
}

/** Grava a raid (dentro de atomic). Derrotada, a EXP guardada de cada um vai junto, uma vez só. */
export async function writeRaid(container: Container, raid: Raid): Promise<void> {
  const settling = raid.state === "defeated" && !raid.settled;
  await container.rooms?.save("raid", raid.guildId, settling ? { ...raid, settled: true } : raid, raid.end + KEEP_MS);
  if (!settling) return;
  for (const claim of claims.values()) if (claim.raidId === raid.id) await container.rooms?.save("raid-exp", claimKey(claim.raidId, claim.userId), claim, claim.until);
  afterCommit(() => {
    raid.settled = true;
  });
}

export async function saveClaim(container: Container, claim: RaidClaim): Promise<void> {
  await container.rooms?.save("raid-exp", claimKey(claim.raidId, claim.userId), claim, claim.until);
}

/** Grava logo, na ordem, sem segurar o turno. */
export function persistRaid(container: Container, raid: Raid): Promise<void> {
  return inWriteOrder(raid.guildId, () => atomic(container, () => writeRaid(container, raid))).catch((error: unknown) => container.logger?.warn("Não consegui gravar a raid", error));
}

/** Conta a mudança para o cartão e o site; se a raid acabou, encerra as batalhas dos outros. */
export function raidChanged(raid: Raid): void {
  if (raid.state === "active") listener?.changed(raid);
  else listener?.over(raid);
}

/** O nome com o emoji ("<:snorlax:…> **Snorlax**"). */
export function raidName(container: Container, raid: Raid): string {
  return monMention(container, raid.pokemon.species, container.gameData.species(raid.pokemon.species)?.displayName ?? "Pokémon");
}

/** A linha da tela do jogo, do .eventos e do .agora. */
export function raidLine(container: Container, raid: Raid, now = Date.now(), region?: RegionId): string {
  const when = now < raid.start ? "começa <t:" + Math.floor(raid.start / 1000) + ":R>" : "HP " + raidPercent(raid) + "%, até <t:" + Math.floor(raid.end / 1000) + ":t>";
  return "🔥 Raid de " + raidName(container, raid) + " Nv. " + raid.pokemon.level + " em " + spotText(raid, region) + " (" + when + ")";
}

const barsText = (bars: number) => bars + (bars === 1 ? " barra" : " barras");

/** Embaixo da cena da batalha: quanto falta do chefe e quantos estão batalhando com ele. */
export function raidBattleLine(id: string, bars: number, now = Date.now()): string | undefined {
  const raid = raidById(id);
  if (!raid || raid.state !== "active") return undefined;
  const crowd = raidCrowd(raid, now);
  return "-# 🔥 Raid: " + raidPercent(raid) + "% do HP · " + (bars ? "ainda " + (bars === 1 ? "vem" : "vêm") + " " + barsText(bars) + " depois desta" : "última barra") + " · " + crowd + (crowd === 1 ? " treinador" : " treinadores") + " na batalha";
}
