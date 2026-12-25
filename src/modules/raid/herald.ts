import { ContainerBuilder, MessageFlags, type Client, type Guild } from "discord.js";
import { guildNames } from "../../commands/trainer/ranking.js";
import { clockTurn } from "../../core/clockLease.js";
import type { Container } from "../../core/container.js";
import { regionOf } from "../../db/saves.js";
import { maxHpOf } from "../../domain/evolution/stats.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { closeIfRaidOver, withBattleLock } from "../battle/BattleService.js";
import { loadWorld, mapLabel } from "../campaign/world.js";
import { hpBar } from "../emojis/hpBarEmojis.js";
import { currentMapsec } from "../pokemon/metLocation.js";
import { sightingMapAllowed, sightingPlace } from "../sighting/rules.js";
import { sightingIn } from "../sighting/service.js";
import type { SiteFeedEvent, SiteSighting } from "../site/SiteSync.js";
import { dexLink, linkRow, mapPath } from "../ui/siteLink.js";
import { COLORS, text } from "../ui/v2.js";
import { RAID_BARS, RAID_MS, RAID_ROOM, raidCrowd, raidLevel, raidPercent, raidPool, raidShares, raidSlot, raidSpecies, type Raid } from "./rules.js";
import { allRaids, keepClaim, loadRaids, persistRaid, putRaid, raidIn, raidName, raidOfGuild, raidsReady, saveClaim, setRaidListener } from "./service.js";
import { pauseBlock } from "../ops/pause.js";

/** O cartão do canal acompanha o HP, mas o Discord não aceita uma edição por turno: no máximo uma a cada tanto. */
const CARD_EVERY_MS = 8_000;
const TICK_MS = 30_000;

type Announcement = { components: ContainerBuilder[]; flags: MessageFlags.IsComponentsV2; allowedMentions: { parse: [] } };

/**
 * A agenda das raids (todo dia às 13h e às 20h de Brasília, com o aviso 15 minutos antes), o cartão no canal, o site e o
 * fim: quem ainda está na batalha quando o chefe cai (ou vai embora) tem a batalha encerrada na hora.
 */
export class RaidHerald {
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticking = false;
  private readonly cards = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly closing = new Set<string>();
  /** servidor + horário em que não havia lugar para a raid */
  private readonly skipped = new Set<string>();

  constructor(
    private readonly client: Client,
    readonly container: Container,
    private readonly site?: { event(event: SiteFeedEvent): void; raids(list: SiteSighting[]): void },
  ) {
    setRaidListener({ changed: (raid) => this.changed(raid), over: (raid) => void this.over(raid).catch((error: unknown) => container.logger?.warn("Falha no fim da raid", error)) });
  }

  async start(): Promise<void> {
    await raidsReady(this.container);
    this.pushSite();
    await this.tick();
    this.timer ??= setInterval(() => void this.tick().catch((error: unknown) => this.container.logger?.warn("Falha nas raids", error)), TICK_MS);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    for (const timer of this.cards.values()) clearTimeout(timer);
    this.cards.clear();
  }

  pushSite(now = Date.now()): void {
    this.site?.raids(allRaids().filter((raid) => raid.state === "active" && raid.end > now).map((raid) => siteRaid(raid, now)));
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

  private async round(now: number): Promise<number> {
    const turn = await clockTurn(this.container.clock, "raids", now);
    if (turn === "skip") return 0;
    if (turn === "took") await loadRaids(this.container);
    for (const raid of allRaids()) {
      if (raid.state === "active" && raid.end <= now) {
        raid.state = "gone";
        raid.endedAt = now;
        raid.version++;
        await this.over(raid);
      } else if (raid.state !== "active" && (Object.values(raid.fighters).some((fighter) => fighter.inside) || (raid.state === "defeated" && !raid.settled))) await this.over(raid);
      // a hora chegou: o cartão e o mapa do site passam a mostrar que já dá para entrar
      else if (raid.state === "active" && raid.start <= now && now - raid.start < 2 * TICK_MS) this.changed(raid);
    }
    const slot = raidSlot(now);
    if (!slot || (await pauseBlock(this.container, "eventos"))) return 0;
    let started = 0;
    for (const guild of this.client.guilds.cache.values()) {
      const key = guild.id + ":" + slot.id;
      if (raidOfGuild(guild.id)?.slot === slot.id || raidIn(guild.id, now) || this.skipped.has(key)) continue;
      const raid = await this.spawn(guild, { slot: slot.id, start: Math.max(now, slot.start), now }).catch((error: unknown) => {
        this.container.logger?.warn("Não consegui criar a raid em " + guild.id, error);
        return undefined;
      });
      if (raid) started++;
      else this.skipped.add(key);
    }
    return started;
  }

  /** O dono começa uma raid agora, no lugar onde ele está (se der para batalhar lá) ou num lugar sorteado. */
  async startNow(guild: Guild, at: string | undefined, now = Date.now()): Promise<Raid | undefined> {
    await raidsReady(this.container);
    if (raidIn(guild.id, now)) return undefined;
    return this.spawn(guild, { slot: "dono", start: now, now, ...(at && raidMap(at) ? { map: at } : {}) });
  }

  /** Cria a raid no servidor (nada se ninguém de lá passou por um lugar com mato). */
  async spawn(guild: Guild, when: { slot: string; start: number; now: number; map?: string }): Promise<Raid | undefined> {
    const { container } = this;
    const rows = await container.campaigns.places();
    const members = await guildNames(guild, rows.map((row) => row.userId));
    const visitors = new Map<string, string[]>();
    for (const row of rows) {
      if (!members.has(row.userId) || regionOf(row.userId) !== "kanto") continue;
      for (const map of new Set([...row.visited, row.map])) if (raidMap(map)) visitors.set(map, [...(visitors.get(map) ?? []), row.userId]);
    }
    // a aparição tem o botão dela: a raid fica em outro lugar
    const sighting = sightingIn(guild.id, when.now)?.map;
    const visits = new Map([...visitors].filter(([map]) => map !== sighting || visitors.size === 1).map(([map, list]) => [map, list.length]));
    const map = when.map ?? sightingPlace(visits, Math.random());
    if (!map) return undefined;
    const levels: number[] = [];
    for (const userId of visitors.get(map) ?? []) {
      const best = Math.max(0, ...(await container.pokemon.party(userId)).filter((owned) => !owned.data.isEgg).map((owned) => owned.data.level));
      if (best) levels.push(best);
    }
    const level = raidLevel(levels);
    const species = container.gameData.species(raidSpecies(level, Math.random()));
    if (!species) return undefined;
    const pokemon = createPokemon(container.gameData, { species: species.dex, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null, metLocation: currentMapsec(loadWorld(), map) });
    const maxHp = maxHpOf(container.gameData, pokemon);
    const raid: Raid = {
      id: when.now.toString(36) + Math.random().toString(36).slice(2, 6),
      guildId: guild.id,
      slot: when.slot,
      pokemon: { ...pokemon, hp: maxHp },
      maxHp,
      bars: RAID_BARS - 1,
      maxBars: RAID_BARS,
      map,
      place: mapLabel(map),
      start: when.start,
      end: when.start + RAID_MS,
      state: "active",
      fighters: {},
      version: 1,
    };
    putRaid(raid);
    this.site?.event({ at: when.now, tipo: "aparicao", raid: true, guildId: guild.id, estado: "apareceu", especie: species.dex, nivel: level, lugar: raid.place, mapa: map, fim: raid.end, ...(raid.start > when.now ? { inicio: raid.start } : {}) });
    this.pushSite(when.now);
    const card = await this.announce(raid);
    if (card) raid.card = card;
    raid.version++;
    await persistRaid(container, raid);
    return raid;
  }

  private changed(raid: Raid): void {
    if (this.cards.has(raid.id)) return;
    const timer = setTimeout(() => {
      this.cards.delete(raid.id);
      if (raid.state !== "active") return;
      this.pushSite();
      void this.editCard(raid);
    }, CARD_EVERY_MS);
    timer.unref?.();
    this.cards.set(raid.id, timer);
  }

  /** O fim: o cartão, o aviso no site e cada batalha que ainda estava aberta. */
  private async over(raid: Raid): Promise<void> {
    if (this.closing.has(raid.id)) return;
    this.closing.add(raid.id);
    try {
      clearTimeout(this.cards.get(raid.id));
      this.cards.delete(raid.id);
      const first = !raid.told;
      raid.told = true;
      raid.version++;
      // a derrota vai para o banco antes de tudo (com a EXP de quem já tinha saído)
      await persistRaid(this.container, raid);
      this.pushSite();
      if (first) this.site?.event({ at: raid.endedAt ?? Date.now(), tipo: "aparicao", raid: true, guildId: raid.guildId, estado: raid.state === "defeated" ? "derrotou" : "foi-embora", especie: raid.pokemon.species, nivel: raid.pokemon.level, lugar: raid.place, mapa: raid.map, fim: raid.end, ...(raid.winner ? { userId: raid.winner } : {}) });
      void this.editCard(raid);
      const inside = Object.entries(raid.fighters).filter(([, fighter]) => fighter.inside);
      for (const [userId] of inside) await this.closeBattle(raid, userId).catch((error: unknown) => this.container.logger?.warn("Não consegui encerrar a batalha da raid de " + userId, error));
      if (inside.length) await persistRaid(this.container, raid);
    } finally {
      this.closing.delete(raid.id);
    }
  }

  /** Encerra a batalha de um jogador e troca a mensagem dela pelo fim. Sem batalha aberta, a EXP dele fica guardada. */
  private closeBattle(raid: Raid, userId: string): Promise<void> {
    const { container } = this;
    return withBattleLock(userId, async () => {
      const fighter = raid.fighters[userId];
      if (!fighter?.inside) return;
      const row = await container.battles.get(userId);
      const payload = row && (await closeIfRaidOver(container, row));
      if (!row || !payload) {
        fighter.inside = false;
        raid.version++;
        const claim = raid.state === "defeated" && !fighter.paid ? keepClaim(raid, userId) : undefined;
        if (claim) await saveClaim(container, claim);
        return;
      }
      if (!row.messageId) return;
      const channel = await this.client.channels.fetch(row.channelId).catch(() => null);
      if (channel?.isTextBased() && "messages" in channel) await channel.messages.edit(row.messageId, { ...payload, attachments: [] } as never).catch(() => undefined);
    });
  }

  /** No canal de selvagens (junto com as aparições); sem ele, no de avisos. */
  private async announce(raid: Raid): Promise<Raid["card"]> {
    const settings = await this.container.guildSettings.get(raid.guildId).catch(() => undefined);
    const id = settings?.spawnChannelIds[0] ?? settings?.announceChannelId;
    if (!id) return undefined;
    const channel = await this.client.channels.fetch(id).catch(() => null);
    if (!channel?.isSendable()) return undefined;
    const sent = await channel.send(this.message(raid)).catch(() => undefined);
    return sent ? { channelId: id, messageId: sent.id } : undefined;
  }

  private async editCard(raid: Raid): Promise<void> {
    if (!raid.card) return;
    const channel = await this.client.channels.fetch(raid.card.channelId).catch(() => null);
    if (channel?.isTextBased() && "messages" in channel) await channel.messages.edit(raid.card.messageId, this.message(raid)).catch(() => undefined);
  }

  private message(raid: Raid): Announcement {
    return { components: [raid.state === "active" ? raidCard(this.container, raid) : raidEndCard(this.container, raid)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
  }
}

/** Onde dá para ter raid: um lugar com mato, fora da Safari Zone e da Pokémon Tower. */
function raidMap(map: string): boolean {
  return Boolean(loadWorld().maps[map]?.encounters?.land) && sightingMapAllowed(map);
}

/** O que o site recebe: a raid vai na mesma lista das aparições, marcada como raid. */
export function siteRaid(raid: Raid, now = Date.now()): SiteSighting {
  return {
    id: raid.id,
    guildId: raid.guildId,
    especie: raid.pokemon.species,
    nivel: raid.pokemon.level,
    lugar: raid.place,
    mapa: raid.map,
    hp: raidPercent(raid),
    fim: raid.end,
    raid: true,
    inicio: raid.start,
    treinadores: raidCrowd(raid, now),
  };
}

function sharesText(raid: Raid): string | null {
  const shares = raidShares(raid);
  if (!shares.length) return null;
  const shown = shares.slice(0, 12).map(({ userId, share }) => "<@" + userId + "> " + Math.max(1, Math.round(share * 100)) + "%");
  return shown.join(" · ") + (shares.length > shown.length ? " e mais " + (shares.length - shown.length) : "");
}

/** O cartão do canal enquanto a raid vale: antes da hora, o convite; depois, o HP ao vivo e quem está ajudando. */
export function raidCard(container: Container, raid: Raid, now = Date.now()): ContainerBuilder {
  const prefix = container.config.discord.prefix;
  const start = Math.floor(raid.start / 1000);
  const end = Math.floor(raid.end / 1000);
  const waiting = now < raid.start;
  const crowd = raidCrowd(raid, now);
  const full = raid.maxBars * raid.maxHp;
  const shares = sharesText(raid);
  return new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(
    text(
      "## 🔥 Raid de " + raidName(container, raid) + " Nv. " + raid.pokemon.level,
      waiting ? "Ele chega em **" + raid.place + "** <t:" + start + ":R>, às <t:" + start + ":t>." : "Ele está em **" + raid.place + "** até <t:" + end + ":t> (<t:" + end + ":R>).",
      hpBar(container.emojis, raidPool(raid), full) + " " + raidPercent(raid) + "%" + (crowd ? " · " + crowd + (crowd === 1 ? " treinador" : " treinadores") + " na batalha" : ""),
      shares ? "Quem já tirou HP: " + shares : null,
      "Vá até lá no `" + prefix + "jogar` e use o botão **Entrar na raid**. Todo mundo batalha ao mesmo tempo (até " + RAID_ROOM + ") e tira o HP do mesmo chefe.",
      "-# Só dá EXP, e não dá para capturar. Quem tirar mais HP ganha mais: de 1 a 3 vezes a EXP de derrotar ele. Se a sua equipe cair, você volta ao Centro Pokémon sem perder dinheiro e pode entrar de novo.",
    ),
  ).addActionRowComponents(linkRow(container, { label: "Ver no mapa", path: mapPath(raid.map) }, ...dexLink(container, raid.pokemon.species)));
}

export function raidEndCard(container: Container, raid: Raid): ContainerBuilder {
  const shares = sharesText(raid);
  const won = raid.state === "defeated";
  return new ContainerBuilder().setAccentColor(won ? COLORS.success : COLORS.neutral).addTextDisplayComponents(
    text(
      won ? "## 🎉 O " + raidName(container, raid) + " da raid foi derrotado!" : "## 💨 O " + raidName(container, raid) + " da raid foi embora",
      won ? "O último golpe foi de <@" + raid.winner + ">, em **" + raid.place + "**." : "Ele ainda tinha " + raidPercent(raid) + "% do HP. Na próxima, chame mais gente!",
      shares ? "Quem tirou HP: " + shares : null,
      won ? "-# Quem estava na batalha já recebeu a EXP. Quem ajudou e tinha saído recebe na tela do jogo, em até 7 dias." : null,
    ),
  ).addActionRowComponents(linkRow(container, ...dexLink(container, raid.pokemon.species), { label: "Ver ranking", path: "/ranking" }));
}
