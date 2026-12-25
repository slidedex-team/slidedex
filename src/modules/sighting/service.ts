import { clockTurn } from "../../core/clockLease.js";
import { pauseBlock } from "../ops/pause.js";
import { ContainerBuilder, MessageFlags, type Client, type Guild } from "discord.js";
import { guildNames } from "../../commands/trainer/ranking.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import { regionOf } from "../../db/saves.js";
import { maxHpOf } from "../../domain/evolution/stats.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import type { MajorStatus } from "../../domain/pokemon/types.js";
import { loadWorld, mapLabel } from "../campaign/world.js";
import { currentMapsec } from "../pokemon/metLocation.js";
import { shinyRolls } from "../events/service.js";
import { monMention } from "../pokemon/monEmoji.js";
import { addSeasonPoints } from "../season/service.js";
import { SEASON_POINTS } from "../season/rules.js";
import type { SiteFeedEvent, SiteSighting } from "../site/SiteSync.js";
import { dexLink, linkRow, mapPath } from "../ui/siteLink.js";
import { COLORS, text } from "../ui/v2.js";
import {
  applySightingBattle,
  helperRewards,
  hpPercent,
  inSightingHours,
  nextSightingAt,
  SIGHTING_MS,
  SIGHTING_TURN_MS,
  sightingBusy,
  sightingLevel,
  sightingMapAllowed,
  sightingPlace,
  sightingSpecies,
  type Sighting,
} from "./rules.js";

/** A aparição de agora de cada servidor (a que acabou sai na hora) e quando a próxima pode começar. */
const active = new Map<string, Sighting>();
const nextAt = new Map<string, number>();
let herald: SightingHerald | undefined;

const SHINY_ODDS = 8192;

/** A aparição de agora no servidor (nenhuma fora de um servidor). */
export function sightingIn(guildId: string | null | undefined, now = Date.now()): Sighting | undefined {
  const sighting = guildId ? active.get(guildId) : undefined;
  return sighting && sighting.state === "active" && sighting.end > now ? sighting : undefined;
}

function byId(id: string): Sighting | undefined {
  for (const sighting of active.values()) if (sighting.id === id) return sighting;
  return undefined;
}

/** O nome com o emoji ("<:snorlax:…> **Snorlax**"). */
export function sightingName(container: Container, sighting: Sighting, mention = true): string {
  const name = container.gameData.species(sighting.pokemon.species)?.displayName ?? "Pokémon";
  return mention ? monMention(container, sighting.pokemon.species, name) : name;
}

/** A linha da tela do jogo e do .eventos: quem, onde, o HP e até quando. */
export function sightingLine(container: Container, sighting: Sighting): string {
  return "🌟 " + (sighting.pokemon.shiny ? "✨ " : "") + sightingName(container, sighting) + " Nv. " + sighting.pokemon.level + " apareceu em **" + sighting.place + "** (HP " + hpPercent(sighting) + "%) até <t:" + Math.floor(sighting.end / 1000) + ":t>";
}

/** Pega a vez de batalhar. Ocupada por outro (ainda no tempo dele), devolve o erro com quem está nela. */
export function claimSighting(guildId: string | null | undefined, userId: string, map: string, now = Date.now()): { sighting: Sighting } | { error: string } {
  const sighting = sightingIn(guildId, now);
  if (!sighting || sighting.map !== map || regionOf(userId) !== "kanto") return { error: "O Pokémon do servidor não está mais aqui." };
  const busy = sightingBusy(sighting, userId, now);
  if (busy) return { error: "Outro treinador está batalhando com ele agora. Espere a batalha acabar (no máximo " + Math.ceil((sighting.battler!.until - now) / 60_000) + " min)." };
  const claimed = { ...sighting, battler: { userId, until: now + SIGHTING_TURN_MS } };
  store(claimed);
  return { sighting: claimed };
}

/** Devolve a vez (a batalha nem começou). */
export function releaseSighting(id: string, userId: string): void {
  const sighting = byId(id);
  if (!sighting || sighting.battler?.userId !== userId) return;
  const { battler: _battler, ...rest } = sighting;
  store(rest);
}

/**
 * O fim da batalha com o Pokémon do servidor: o HP e o status voltam para ele; capturado ou derrotado, ele some, quem
 * ajudou ganha a parte dele e o servidor fica sabendo. Devolve as linhas para o fim da batalha.
 */
export async function settleSightingBattle(container: Container, id: string, userId: string, outcome: number, foe: { hp: number; status: MajorStatus | null; sleepTurns?: number | null } | undefined, now = Date.now()): Promise<string[]> {
  const sighting = byId(id);
  if (!sighting || sighting.state !== "active") return [];
  const updated = applySightingBattle(sighting, userId, outcome, foe, now);
  const name = sightingName(container, updated);
  if (updated.state === "active") {
    store(updated);
    const missions = (await container.progress?.({ kind: "sighting", userId, finished: false })) ?? [];
    return ["-# 🌟 O " + name + " do servidor ficou com " + hpPercent(updated) + "% do HP" + (updated.pokemon.status ? " e o status" : "") + " para o próximo que for enfrentar.", ...missions];
  }
  active.delete(updated.guildId);
  const rewards = helperRewards(updated);
  // a aparição acabada e a parte de cada um valem juntas (quem ajudou não perde a dele nem recebe de novo)
  await atomic(container, async () => {
    await container.rooms?.delete("sighting", updated.guildId);
    for (const reward of rewards) await container.trainers.earn(reward.userId, reward.money);
  }).catch((error: unknown) => {
    active.set(sighting.guildId, sighting);
    throw error;
  });
  for (const reward of rewards) if (reward.userId !== userId) await addSeasonPoints(container, reward.userId, SEASON_POINTS.sightingHelp, now);
  await addSeasonPoints(container, userId, SEASON_POINTS.sighting, now);
  herald?.ended(updated, rewards);
  await herald?.schedule(updated.guildId, now);
  const mine = rewards.find((reward) => reward.userId === userId);
  const missions = (await container.progress?.({ kind: "sighting", userId, finished: true })) ?? [];
  return [
    "🌟 " + (updated.state === "caught" ? "Você capturou" : "Você derrotou") + " o " + name + " do servidor! +" + SEASON_POINTS.sighting + " pontos na temporada" + (mine ? " e ₽" + mine.money.toLocaleString("pt-BR") + " pela sua parte" : "") + ".",
    ...(rewards.some((reward) => reward.userId !== userId) ? ["-# Quem ajudou a tirar o HP dele também ganhou a parte de cada um."] : []),
    ...missions,
  ];
}

function store(sighting: Sighting): void {
  active.set(sighting.guildId, sighting);
  void herald?.container.rooms?.save("sighting", sighting.guildId, sighting, sighting.end + 3_600_000).catch(() => undefined);
  herald?.pushSite();
}

/** Para os testes: começa do zero. */
export function resetSightings(): void {
  active.clear();
  nextAt.clear();
  herald = undefined;
}

/** Para os testes: põe uma aparição no servidor. */
export function putSighting(sighting: Sighting): void {
  active.set(sighting.guildId, sighting);
}

/** O que o site recebe de cada aparição de agora (o mapa marca o lugar e mostra o HP). */
export function siteSighting(sighting: Sighting, now = Date.now()): SiteSighting {
  return {
    id: sighting.id,
    guildId: sighting.guildId,
    especie: sighting.pokemon.species,
    nivel: sighting.pokemon.level,
    ...(sighting.pokemon.shiny ? { shiny: true } : {}),
    lugar: sighting.place,
    mapa: sighting.map,
    hp: hpPercent(sighting),
    fim: sighting.end,
    ...(sightingBusy(sighting, "", now) ? { batalhando: true } : {}),
  };
}

/**
 * De minuto em minuto, em cada servidor: some a aparição que passou da hora e, na hora marcada (das 10h às 22h), nasce
 * a próxima num lugar com mato por onde alguém do servidor já passou, no nível de quem joga lá. O começo e o fim vão
 * para o canal de avisos do servidor e para o site.
 */
export class SightingHerald {
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticking = false;

  constructor(
    private readonly client: Client,
    readonly container: Container,
    private readonly site?: { event(event: SiteFeedEvent): void; sightings(list: SiteSighting[]): void },
  ) {
    herald = this;
  }

  async start(): Promise<void> {
    await this.reload();
    await this.tick();
    this.timer ??= setInterval(() => void this.tick().catch((error: unknown) => this.container.logger?.warn("Falha nas aparições", error)), 60_000);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  pushSite(now = Date.now()): void {
    this.site?.sightings([...active.values()].filter((sighting) => sighting.state === "active" && sighting.end > now).map((sighting) => siteSighting(sighting, now)));
  }

  async tick(now = Date.now()): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    try {
      return await this.round(now);
    } finally {
      this.ticking = false;
    }
  }

  /** As aparições e a hora da próxima, do banco (ao ligar e quando esta instância pega o relógio de outra). */
  private async reload(): Promise<void> {
    const rooms = this.container.rooms;
    if (!rooms) return;
    const saved = await rooms.list<Sighting>("sighting").catch(() => undefined);
    const next = await rooms.list<{ guildId: string; at: number }>("sighting-next").catch(() => undefined);
    if (saved) {
      active.clear();
      for (const sighting of saved) if (sighting.state === "active") active.set(sighting.guildId, sighting);
    }
    if (next) {
      nextAt.clear();
      for (const entry of next) nextAt.set(entry.guildId, entry.at);
    }
    this.pushSite();
  }

  private async round(now: number): Promise<number> {
    const turn = await clockTurn(this.container.clock, "aparicoes", now);
    if (turn === "skip") return 0;
    if (turn === "took") await this.reload();
    const paused = await pauseBlock(this.container, "eventos");
    let started = 0;
    for (const guild of this.client.guilds.cache.values()) {
      const current = active.get(guild.id);
      if (current && current.end <= now) {
        active.delete(guild.id);
        await this.container.rooms?.delete("sighting", guild.id).catch(() => undefined);
        this.ended({ ...current, state: "gone", endedAt: now }, []);
        await this.schedule(guild.id, now);
        continue;
      }
      if (current || paused) continue;
      const at = nextAt.get(guild.id) ?? (await this.schedule(guild.id, now, true));
      if (now < at || !inSightingHours(now)) continue;
      const sighting = await this.spawn(guild, now).catch((error: unknown) => {
        this.container.logger?.warn("Não consegui criar a aparição em " + guild.id, error);
        return undefined;
      });
      if (!sighting) {
        await this.remember(guild.id, now + 6 * 3_600_000);
        continue;
      }
      started++;
    }
    return started;
  }

  /** Marca a próxima: depois do intervalo (ou, na primeira vez, dentro da próxima hora, se for horário). */
  async schedule(guildId: string, now: number, first = false): Promise<number> {
    const at = first && inSightingHours(now) ? now + Math.floor(Math.random() * 3_600_000) : nextSightingAt(now, Math.random(), Math.random());
    await this.remember(guildId, at);
    return at;
  }

  private async remember(guildId: string, at: number): Promise<void> {
    nextAt.set(guildId, at);
    await this.container.rooms?.save("sighting-next", guildId, { guildId, at }, at + 2 * 86_400_000).catch(() => undefined);
  }

  /** Cria a aparição no servidor (nada se ninguém de lá passou por um lugar com mato). */
  async spawn(guild: Guild, now = Date.now()): Promise<Sighting | undefined> {
    const { container } = this;
    const rows = await container.campaigns.places();
    const members = await guildNames(guild, rows.map((row) => row.userId));
    const players = rows.filter((row) => members.has(row.userId) && regionOf(row.userId) === "kanto");
    const world = loadWorld();
    const visits = new Map<string, number>();
    const visitors = new Map<string, string[]>();
    for (const row of players) {
      for (const map of new Set([...row.visited, row.map])) {
        if (!world.maps[map]?.encounters?.land || !sightingMapAllowed(map)) continue;
        visits.set(map, (visits.get(map) ?? 0) + 1);
        visitors.set(map, [...(visitors.get(map) ?? []), row.userId]);
      }
    }
    const map = sightingPlace(visits, Math.random());
    if (!map) return undefined;
    const levels: number[] = [];
    for (const userId of visitors.get(map) ?? []) {
      const party = await container.pokemon.party(userId);
      const best = Math.max(0, ...party.filter((owned) => !owned.data.isEgg).map((owned) => owned.data.level));
      if (best) levels.push(best);
    }
    const level = sightingLevel(levels);
    const species = container.gameData.species(sightingSpecies(level, Math.random()));
    if (!species) return undefined;
    const shiny = Math.random() < 1 - (1 - 1 / SHINY_ODDS) ** shinyRolls(now);
    const pokemon = createPokemon(container.gameData, { species: species.dex, level, versionGroup: "firered-leafgreen", otId: 0, shiny, heldItem: "wild", metLocation: currentMapsec(loadWorld(), map) });
    const sighting: Sighting = {
      id: now.toString(36) + Math.random().toString(36).slice(2, 6),
      guildId: guild.id,
      pokemon,
      maxHp: maxHpOf(container.gameData, pokemon),
      map,
      place: mapLabel(map),
      start: now,
      end: now + SIGHTING_MS,
      state: "active",
      damage: {},
    };
    store(sighting);
    this.site?.event({ at: now, tipo: "aparicao", guildId: guild.id, estado: "apareceu", especie: species.dex, nivel: level, lugar: sighting.place, mapa: map, fim: sighting.end, ...(shiny ? { shiny: true } : {}) });
    await this.announce(guild.id, sightingCard(container, sighting));
    return sighting;
  }

  /** O fim (capturado, derrotado ou foi embora): o cartão no canal e o aviso no site. */
  ended(sighting: Sighting, rewards: { userId: string; money: number; share: number }[]): void {
    const estado = sighting.state === "caught" ? "capturou" : sighting.state === "defeated" ? "derrotou" : "foi-embora";
    this.site?.event({ at: sighting.endedAt ?? Date.now(), tipo: "aparicao", guildId: sighting.guildId, estado, especie: sighting.pokemon.species, nivel: sighting.pokemon.level, lugar: sighting.place, mapa: sighting.map, fim: sighting.end, ...(sighting.winner ? { userId: sighting.winner } : {}), ...(sighting.pokemon.shiny ? { shiny: true } : {}) });
    this.pushSite();
    void this.announce(sighting.guildId, sightingEndCard(this.container, sighting, rewards));
  }

  /** No canal de selvagens (junto com os do chat); sem ele, no de avisos. */
  private async announce(guildId: string, card: ContainerBuilder): Promise<void> {
    const settings = await this.container.guildSettings.get(guildId).catch(() => undefined);
    const id = settings?.spawnChannelIds[0] ?? settings?.announceChannelId;
    if (!id) return;
    const channel = await this.client.channels.fetch(id).catch(() => null);
    if (!channel?.isSendable()) return;
    await channel.send({ components: [card], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).catch(() => undefined);
  }
}

/** O cartão de quando ele aparece. */
export function sightingCard(container: Container, sighting: Sighting): ContainerBuilder {
  const prefix = container.config.discord.prefix;
  const end = Math.floor(sighting.end / 1000);
  return new ContainerBuilder()
    .setAccentColor(sighting.pokemon.shiny ? COLORS.shiny : COLORS.brand)
    .addTextDisplayComponents(
      text(
        "## 🌟 Um " + (sighting.pokemon.shiny ? "✨ " : "") + sightingName(container, sighting) + " selvagem apareceu!",
        "Ele está em **" + sighting.place + "**, no Nv. " + sighting.pokemon.level + ", até <t:" + end + ":t> (<t:" + end + ":R>). Vá até lá no `" + prefix + "jogar` e use o botão **Enfrentar** na tela do jogo.",
        "-# Uma batalha por vez. Se você fugir ou perder, ele fica com o HP que sobrou para o próximo. Quem capturar ou derrotar ganha " + SEASON_POINTS.sighting + " pontos na temporada, e quem ajudou a tirar o HP dele ganha a parte dele.",
      ),
    )
    .addActionRowComponents(linkRow(container, { label: "Ver no mapa", path: mapPath(sighting.map) }, ...dexLink(container, sighting.pokemon.species)));
}

/** O cartão do fim. */
export function sightingEndCard(container: Container, sighting: Sighting, rewards: { userId: string; money: number; share: number }[]): ContainerBuilder {
  const name = sightingName(container, sighting);
  const title =
    sighting.state === "caught" ? "## 🎉 <@" + sighting.winner + "> capturou o " + name + "!" : sighting.state === "defeated" ? "## ⚔️ <@" + sighting.winner + "> derrotou o " + name + "!" : "## 💨 O " + name + " foi embora de " + sighting.place;
  const helpers = rewards.map((reward) => "<@" + reward.userId + "> " + Math.round(reward.share * 100) + "% · ₽" + reward.money.toLocaleString("pt-BR"));
  return new ContainerBuilder()
    .setAccentColor(sighting.state === "gone" ? COLORS.neutral : COLORS.success)
    .addTextDisplayComponents(text(title, helpers.length ? "Quem tirou o HP dele: " + helpers.join(", ") + "." : sighting.state === "gone" ? "Ninguém conseguiu pegar desta vez. A próxima aparição é avisada aqui." : null))
    .addActionRowComponents(linkRow(container, { label: "Ver no mapa", path: mapPath(sighting.map) }, ...dexLink(container, sighting.pokemon.species)));
}
