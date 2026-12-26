import { clockTurn } from "../../core/clockLease.js";
import { ContainerBuilder, MessageFlags, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import type { EditionId } from "../../domain/games.js";
import { mapLabel } from "../campaign/world.js";
import { monMention } from "../pokemon/monEmoji.js";
import type { SiteFeedEvent } from "../site/SiteSync.js";
import { dexLink, linkRow, mapPath } from "../ui/siteLink.js";
import { COLORS, text } from "../ui/v2.js";
import { pauseBlock } from "../ops/pause.js";
import { EVENT_INFO, eventAt, eventEffect, EXP_MULTIPLIER, outbreakFor, outbreakSpecies, SHINY_ROLLS, type GameEvent, type Outbreak } from "./rules.js";

/** O evento que o dono do bot começou (guardado no banco até acabar). */
let manual: GameEvent | undefined;
/** Quem avisa os eventos (o do bot ligado): o evento começado pelo dono é avisado na hora. */
let herald: EventHerald | undefined;

export function announceEventNow(): Promise<number> {
  return herald ? herald.tick() : Promise.resolve(0);
}

export function currentEvent(now = Date.now()): GameEvent | undefined {
  return eventAt(now, manual);
}

export function currentOutbreak(now = Date.now(), edition?: EditionId): Outbreak | undefined {
  const event = currentEvent(now);
  return event?.kind === "surto" && event.outbreak ? outbreakFor(event.outbreak, edition) : undefined;
}

const speciesOf = (container: Container, constant: string) => container.gameData.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"));

/** A espécie (número da Pokédex) é a do Surto de agora: capturar conta na missão e na conquista do Surto. */
export function isOutbreakSpecies(container: Container, species: number, now = Date.now()): boolean {
  const outbreak = currentOutbreak(now);
  return Boolean(outbreak) && outbreakSpecies(outbreak!).some((constant) => speciesOf(container, constant)?.dex === species);
}

/** Quantas vezes a personalidade do selvagem é sorteada atrás de um shiny (1 fora da Chuva de Brilho). */
export function shinyRolls(now = Date.now()): number {
  return currentEvent(now)?.kind === "brilho" ? SHINY_ROLLS : 1;
}

/** Quanto a EXP das batalhas do jogo vale agora (1 fora da EXP em Dobro). */
export function expMultiplier(now = Date.now()): number {
  return currentEvent(now)?.kind === "experiencia" ? EXP_MULTIPLIER : 1;
}

export function setManualEvent(event: GameEvent | undefined): void {
  manual = event;
}

export function manualEventNow(now = Date.now()): GameEvent | undefined {
  return manual && manual.end > now ? manual : undefined;
}

/** Para quem é o texto de um evento: a versão da pessoa (só o Surto dela) ou, no aviso de todo mundo, se Hoenn já está liberada. */
export interface EventAudience {
  edition?: EditionId;
  hoenn?: boolean;
}

/** O nome da espécie e o lugar do Surto, para os textos. */
export function outbreakNames(container: Container, scheduled: Outbreak | undefined, mention = true, to: EventAudience = {}): { species?: string; place?: string; dex?: number; versions?: Partial<Record<EditionId, string>>; hoenn?: { species: string; place: string } } {
  if (!scheduled) return {};
  const outbreak = outbreakFor(scheduled, to.edition);
  const nameOf = (constant: string) => {
    const species = speciesOf(container, constant);
    return species ? (mention ? monMention(container, species.dex, species.displayName) : species.displayName) : constant;
  };
  const dex = speciesOf(container, outbreak.species)?.dex;
  const versions = Object.entries(to.edition ? {} : (outbreak.versions ?? {})).map(([edition, constant]) => [edition, nameOf(constant)]);
  return { species: nameOf(outbreak.species), place: mapLabel(outbreak.map), ...(dex ? { dex } : {}), ...(versions.length ? { versions: Object.fromEntries(versions) as Partial<Record<EditionId, string>> } : {}), ...(to.hoenn && !to.edition && outbreak.hoenn ? { hoenn: { species: nameOf(outbreak.hoenn.species), place: mapLabel(outbreak.hoenn.map) } } : {}) };
}

export function eventTitle(container: Container, event: GameEvent, mention = true, to?: EventAudience): string {
  const info = EVENT_INFO[event.kind];
  const names = outbreakNames(container, event.outbreak, mention, to);
  return info.emoji + " " + info.name + (event.kind === "surto" && names.species ? " de " + [names.species, ...Object.values(names.versions ?? {})].join(" ou ") : "");
}

export function describeEvent(container: Container, event: GameEvent, mention = true, to?: EventAudience): string {
  const outbreak = event.outbreak && outbreakFor(event.outbreak, to?.edition);
  return eventEffect(outbreak ? { ...event, outbreak } : event, outbreakNames(container, event.outbreak, mention, to));
}

/** O cartão do evento que começou, para o canal de avisos de cada servidor. */
export function eventCard(container: Container, event: GameEvent, hoenn = false): ContainerBuilder {
  const end = Math.floor(event.end / 1000);
  const card = new ContainerBuilder()
    .setAccentColor(event.kind === "brilho" ? COLORS.shiny : COLORS.brand)
    .addTextDisplayComponents(
      text("## " + eventTitle(container, event) + " começou!", describeEvent(container, event, true, { hoenn }), "Até <t:" + end + ":t> (<t:" + end + ":R>). A agenda dos próximos está no `" + container.config.discord.prefix + "eventos`."),
    );
  const species = outbreakNames(container, event.outbreak).dex;
  if (event.outbreak) card.addActionRowComponents(linkRow(container, { label: "Ver no mapa", path: mapPath(event.outbreak.map) }, ...dexLink(container, species)));
  return card;
}

export function siteEventOf(container: Container, event: GameEvent): SiteFeedEvent {
  const names = outbreakNames(container, event.outbreak, false);
  return { at: event.start, tipo: "evento", evento: event.kind, fim: event.end, ...(names.dex ? { especie: names.dex } : {}), ...(names.place ? { lugar: names.place } : {}) };
}

/** Começar um evento agora (o dono do bot): vale para todo mundo e o aviso sai na hora. */
export async function startManualEvent(container: Container, event: GameEvent): Promise<void> {
  manual = event;
  await container.rooms?.save("game-event", "dono", event, event.end);
}

export async function stopManualEvent(container: Container): Promise<void> {
  if (manual) manual = { ...manual, end: Math.min(manual.end, Date.now()) };
  await container.rooms?.delete("game-event", "dono");
}

/**
 * De minuto em minuto: quando um evento começa, o cartão vai para o canal de avisos de cada servidor (os que ligaram o
 * canal) e para o "Acontecendo" do site. Cada evento é avisado uma vez só (o id fica guardado até ele acabar).
 */
export class EventHerald {
  private timer: ReturnType<typeof setInterval> | undefined;
  private announced = new Set<string>();

  constructor(
    private readonly client: Client,
    private readonly container: Container,
    private readonly site?: (event: SiteFeedEvent) => void,
  ) {
    herald = this;
  }

  async start(): Promise<void> {
    await this.reload();
    await this.tick();
    this.timer ??= setInterval(() => void this.tick().catch((error: unknown) => this.container.logger?.warn("Falha no aviso de evento", error)), 60_000);
    this.timer.unref?.();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** O evento do dono e os já avisados, do banco (ao ligar e quando esta instância pega o relógio de outra). */
  private async reload(): Promise<void> {
    const rooms = this.container.rooms;
    if (!rooms) return;
    manual = (await rooms.get<GameEvent>("game-event", "dono").catch(() => manual)) ?? undefined;
    for (const id of await rooms.list<{ id: string }>("game-event-aviso").catch(() => [])) this.announced.add(id.id);
  }

  /** Avisa o evento de agora, se ainda não avisou. Devolve quantos canais receberam. */
  async tick(now = Date.now()): Promise<number> {
    const turn = await clockTurn(this.container.clock, "eventos", now);
    if (turn === "skip") return 0;
    if (turn === "took") await this.reload();
    const event = currentEvent(now);
    if (!event || this.announced.has(event.id) || (await pauseBlock(this.container, "eventos"))) return 0;
    this.announced.add(event.id);
    await this.container.rooms?.save("game-event-aviso", event.id, { id: event.id }, event.end).catch(() => undefined);
    this.site?.(siteEventOf(this.container, event));
    let sent = 0;
    const hoenn = (await this.container.access?.hoennOpen?.().catch(() => false)) ?? false;
    for (const settings of await this.container.guildSettings.withAnnouncements()) {
      if (!settings.announceChannelId || !this.client.guilds.cache.has(settings.guildId)) continue;
      const channel = await this.client.channels.fetch(settings.announceChannelId).catch(() => null);
      if (!channel?.isSendable()) continue;
      const ok = await channel.send({ components: [eventCard(this.container, event, hoenn)], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } }).then(
        () => true,
        () => false,
      );
      if (ok) sent++;
    }
    return sent;
  }
}
