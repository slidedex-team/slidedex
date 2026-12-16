import { ContainerBuilder, MessageFlags, TextDisplayBuilder, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { monMention } from "../pokemon/monEmoji.js";
import { COLORS, text } from "../ui/v2.js";
import { arrive, gfxLabel, settle } from "./engine.js";
import { advanceJourney, canJourney, placeByKey, planJourney, predictJourney, type JourneyStop } from "./journey.js";
import { currentMap, snapshot } from "./script.js";
import { buildScreen, durationLabel, fieldAbilities, fieldParty, journeyDiary, openSession, REPELS, resolveEmoji, saveFieldParty, saveSession, withCampaignLock, type Session } from "./service.js";
import type { Arrival, CampaignState } from "./state.js";
import type { SiteRequest } from "../site/SiteRequests.js";
import { mapLabel } from "./world.js";

/** Parada sem ninguém aparecer: um lembrete (uma vez) depois de 3 horas. */
export const JOURNEY_REMINDER_MS = 3 * 3_600_000;
/** O setTimeout do Node aceita até ~24,8 dias; mais que isso, ele reagenda. */
const MAX_TIMEOUT = 2_000_000_000;

let discord: Client | undefined;
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const reminders = new Map<string, ReturnType<typeof setTimeout>>();

function later(store: Map<string, ReturnType<typeof setTimeout>>, userId: string, at: number, run: () => void): void {
  clearTimeout(store.get(userId));
  const delay = Math.max(0, at - Date.now());
  const timer = setTimeout(() => {
    store.delete(userId);
    if (at - Date.now() > 1000) later(store, userId, at, run);
    else run();
  }, Math.min(delay, MAX_TIMEOUT));
  timer.unref?.();
  store.set(userId, timer);
}

function forget(userId: string): void {
  clearTimeout(timers.get(userId));
  clearTimeout(reminders.get(userId));
  timers.delete(userId);
  reminders.delete(userId);
}

function repelSteps(container: Container, item: string): number | undefined {
  const steps = Number(container.gameData.item(item)?.holdEffectParam ?? 0);
  return steps > 0 ? steps : undefined;
}

/**
 * FieldUseFunc_Repel sem o lock (quem chama já está dentro dele): só funciona com o anterior acabado.
 * Devolve o erro, ou undefined se usou (ou se ainda há um ativo: aí o novo fica para quando ele acabar).
 */
export async function applyRepel(container: Container, userId: string, state: CampaignState, item: string): Promise<string | undefined> {
  const data = container.gameData.item(item);
  if (!data || !REPELS.has(item)) return "O Professor Oak avisa: não é hora de usar isso!";
  if (Number(state.vars.VAR_REPEL_STEP_COUNT ?? 0) > 0) return undefined;
  if (!(await container.bag.take(userId, item, 1))) return "Você não tem **" + data.displayName + "**.";
  state.vars.VAR_REPEL_STEP_COUNT = data.holdEffectParam;
  return undefined;
}

/** Prevê a próxima parada (ou a chegada) e agenda: o bot acorda nessa hora para fazer a viagem andar. */
export async function refreshJourney(session: Session): Promise<void> {
  const { state, container, userId, host } = session;
  const journey = state.journey;
  if (!journey) return;
  host.abilities = await fieldAbilities(session);
  const field = await fieldParty(session);
  const bag = await container.bag.get(userId);
  const repels = Object.fromEntries([...REPELS].map((item) => [item, bag[item] ?? 0]));
  const { at } = await predictJourney(host, journey, field, repels, (item) => repelSteps(container, item));
  const plan = planJourney(host, journey);
  journey.until = Math.max(at, Date.now());
  journey.eta = journey.clock + (plan?.ms ?? 0);
  journey.total = journey.steps + (plan?.steps ?? 0);
  scheduleJourney(container, userId, journey.until);
}

/** O texto da parada que espera o jogador (o encontro, o treinador, a cena). */
function holdLabel(session: Session, arrival: Arrival): string {
  const { container } = session;
  if (arrival.kind === "encounter") {
    const name = container.gameData.species(arrival.species)?.displayName ?? "Pokémon";
    return "🌿 Um " + monMention(container, arrival.species, name) + " selvagem (Nv. " + arrival.level + ") apareceu!";
  }
  if (arrival.kind === "trainer") {
    const object = currentMap(session.host).objects.find((entry) => entry.id === arrival.object);
    const [name, emoji] = gfxLabel(object?.gfx ?? "");
    return "❗ " + (resolveEmoji(container, emoji, "") + " **" + name + "**").trim() + " viu você e quer batalhar!";
  }
  if (arrival.kind === "script" && arrival.label === "EventScript_EggHatch") return "🥚 Opa! O Ovo está se mexendo!";
  return "📜 Algo está acontecendo aqui…";
}

/** A viagem parou: grava a parada e devolve a linha do aviso (e se ela vai também dentro da tela). */
async function applyStop(session: Session, stop: JourneyStop, now: number): Promise<{ line: string; notice?: string }> {
  const { state, container, userId, host } = session;
  const journey = state.journey!;
  const where = "**" + mapLabel(state.map) + "**";
  const to = "**" + journey.label + "**";
  const log = (journey.log ??= { wild: 0, trainers: 0, scenes: 0 });
  if (stop.kind === "scene" || (stop.kind === "event" && stop.arrival.kind === "script")) log.scenes++;
  if (stop.kind === "event" && stop.arrival.kind === "encounter") log.wild++;
  if (stop.kind === "event" && stop.arrival.kind === "trainer") log.trainers++;
  const pause = () => {
    delete journey.until;
    delete journey.eta;
    delete journey.seen;
    delete journey.reminded;
    journey.stoppedAt = now;
    scheduleReminder(container, userId, now + JOURNEY_REMINDER_MS);
  };
  const end = () => {
    state.journey = undefined;
    forget(userId);
  };
  switch (stop.kind) {
    case "arrived": {
      end();
      const missions = (await container.progress?.({ kind: "journey", userId })) ?? [];
      const line = ["🏁 Chegou em " + to + "! " + journey.steps.toLocaleString("pt-BR") + (journey.steps === 1 ? " passo" : " passos") + " em " + durationLabel(now - journey.startedAt) + " desde a saída.", journeyDiary(journey), ...missions].filter(Boolean).join("\n");
      return { line, notice: line };
    }
    case "lost": {
      end();
      const line = "🚧 A viagem até " + to + " parou em " + where + ": daqui não há mais caminho até lá.";
      return { line, notice: line };
    }
    case "scene":
      pause();
      return { line: "📜 Aconteceu algo em " + where + ", no caminho para " + to + "." };
    case "event": {
      const arrival = stop.arrival;
      if (arrival.kind === "poison") {
        await arrive(host, arrival);
        if (arrival.blackout) {
          end();
          return { line: "😵 A equipe desmaiou com o veneno em " + where + ". A viagem até " + to + " acabou." };
        }
        pause();
        return { line: "☠️ " + arrival.fainted.map((name) => "**" + name + "**").join(", ") + (arrival.fainted.length === 1 ? " desmaiou" : " desmaiaram") + " com o veneno em " + where + "." };
      }
      if (arrival.kind === "repel") {
        pause();
        const line = "🧴 O efeito do Repel acabou em " + where + ".";
        return { line, notice: line };
      }
      if (arrival.kind === "none") {
        pause();
        await settle(host);
        return { line: "📍 A viagem parou em " + where + "." };
      }
      pause();
      const label = holdLabel(session, arrival);
      // gatilho do mapa: se a cena empurrar o jogador de volta, o Continuar procura outro caminho
      if (arrival.kind === "script" && currentMap(host).coords.some((coord) => coord.x === state.player.x && coord.y === state.player.y)) journey.trigger = { map: state.map, x: state.player.x, y: state.player.y };
      const { text: _text, ...scene } = snapshot(host, "");
      state.travel = { until: now, label, arrival, scene, hold: true };
      return { line: label + " (em " + where + ", no caminho para " + to + ")" };
    }
  }
}

/**
 * Faz a viagem andar até agora (todos os passos que já deviam ter acontecido) e grava o que mudou: a posição, o veneno,
 * o Repel, o tempo de jogo andando. Se ela parou, devolve o aviso.
 */
export async function catchUpJourney(session: Session, now = Date.now()): Promise<{ line: string; notice?: string } | undefined> {
  const { state, container, userId } = session;
  const journey = state.journey;
  if (!journey || journey.until === undefined) return undefined;
  session.host.abilities = await fieldAbilities(session);
  const field = await fieldParty(session);
  const from = journey.clock;
  const stop = await advanceJourney(session.host, journey, now, field, {
    async reuseRepel(item) {
      return (await container.bag.take(userId, item, 1)) ? repelSteps(container, item) : undefined;
    },
  });
  await saveFieldParty(session, field, session.host.rng ?? cryptoRng);
  await container.trainers.creditTravel(userId, from, journey.clock).catch(() => undefined);
  if (!stop) {
    // a previsão não bateu (Potion, equipe trocada): prevê de novo a partir daqui
    if (journey.until <= now) await refreshJourney(session);
    return undefined;
  }
  return applyStop(session, stop, now);
}

/** Começa a viagem até o lugar do menu (com o Repel escolhido, que passa a ser usado de novo quando acabar). */
export async function startJourney(session: Session, key: string, where: { channelId: string; guildId: string | null }, repel?: string): Promise<string | undefined> {
  const { state, container, userId, host } = session;
  host.abilities = await fieldAbilities(session);
  if (!canJourney(host)) return "Daqui não dá para começar uma viagem.";
  const place = placeByKey(host, key);
  if (!place || place.map === state.map || !planJourney(host, place)) return "Não dá para chegar lá daqui agora.";
  if (repel) {
    const error = await applyRepel(container, userId, state, repel);
    if (error) return error;
  }
  const now = Date.now();
  forget(userId);
  delete state.session.passage;
  state.journey = {
    key,
    label: place.label,
    map: place.map,
    ...(place.x !== undefined && place.y !== undefined ? { x: place.x, y: place.y } : {}),
    channelId: where.channelId,
    guildId: where.guildId,
    clock: now,
    steps: 0,
    startedAt: now,
    ...(repel ? { repel } : {}),
  };
  await refreshJourney(session);
  return undefined;
}

/** Continuar viagem depois da parada: o tempo parado não conta, e o gatilho que empurrou de volta passa a ser evitado. */
export async function continueJourney(session: Session, where: { channelId: string; guildId: string | null }, repel?: string): Promise<string | undefined> {
  const { state, container, userId, host } = session;
  const journey = state.journey;
  if (!journey) return "Você não está viajando.";
  if (journey.until !== undefined) return undefined;
  if (journey.trigger) {
    const { map, x, y } = journey.trigger;
    if (state.map === map && (state.player.x !== x || state.player.y !== y)) (journey.blocked ??= []).push(map + ":" + x + "," + y);
    delete journey.trigger;
  }
  host.abilities = await fieldAbilities(session);
  if (!canJourney(host) || !planJourney(host, journey)) return "Daqui não há caminho até **" + journey.label + "** agora.";
  if (repel) {
    const error = await applyRepel(container, userId, state, repel);
    if (error) return error;
    journey.repel = repel;
  }
  journey.clock = Date.now();
  journey.channelId = where.channelId;
  journey.guildId = where.guildId;
  delete journey.stoppedAt;
  delete journey.seen;
  delete journey.reminded;
  delete state.session.passage;
  clearTimeout(reminders.get(userId));
  await refreshJourney(session);
  return undefined;
}

/** Usar Repel no meio da viagem: vale dali em diante (quando acabar, outro igual é usado sozinho). */
export async function journeyRepel(session: Session, item: string): Promise<string | undefined> {
  const { state, container, userId } = session;
  const journey = state.journey;
  if (!journey) return "Você não está viajando.";
  const error = await applyRepel(container, userId, state, item);
  if (error) return error;
  journey.repel = item;
  if (journey.until !== undefined) await refreshJourney(session);
  return undefined;
}

/** Cancelar: o jogador fica exatamente onde estava (quem chama faz a viagem andar até agora antes). */
export function cancelJourney(session: Session): void {
  session.state.journey = undefined;
  forget(session.userId);
}

/** O jogador apareceu na parada: o lembrete não precisa mais sair. */
export function markJourneySeen(state: CampaignState): void {
  if (state.journey && state.journey.until === undefined) state.journey.seen = true;
}

/** Uma viagem andando agora (o bot tem a hora da próxima parada marcada). */
export function isJourneyMoving(userId: string): boolean {
  return timers.has(userId);
}

/**
 * A conversa adiantou a viagem: tudo o que falta acontece `ms` antes (como se ela tivesse saído antes). Não passa da
 * próxima parada: se chegar nela, a parada acontece agora. Devolve quanto adiantou de fato.
 */
export async function hurryJourney(container: Container, userId: string, ms: number, now = Date.now()): Promise<number> {
  if (ms <= 0 || !timers.has(userId)) return 0;
  return withCampaignLock(userId, async () => {
    const row = await container.campaigns.get(userId);
    const journey = row?.state.journey;
    if (!row || !journey || journey.until === undefined) return 0;
    const applied = Math.min(ms, Math.max(0, journey.until - now));
    if (applied <= 0) return 0;
    journey.clock -= applied;
    journey.until -= applied;
    if (journey.eta !== undefined) journey.eta -= applied;
    journey.chat = (journey.chat ?? 0) + applied;
    await container.campaigns.save(userId, row.state);
    scheduleJourney(container, userId, journey.until);
    return applied;
  });
}

/**
 * Um Pokémon selvagem do chat chamou o jogador no meio da viagem: ela anda até agora e fica parada ali (o Continuar
 * segue depois da batalha). Se ela mesma parou no caminho, devolve o aviso dessa parada.
 */
export async function pauseJourney(session: Session, now = Date.now()): Promise<{ line: string; notice?: string } | undefined> {
  const stopped = await catchUpJourney(session, now);
  if (stopped) return stopped;
  const journey = session.state.journey;
  if (!journey || journey.until === undefined) return undefined;
  delete journey.until;
  delete journey.eta;
  delete journey.seen;
  delete journey.reminded;
  journey.stoppedAt = now;
  forget(session.userId);
  return undefined;
}

export function scheduleJourney(container: Container, userId: string, at: number): void {
  later(timers, userId, at, () => void wake(container, userId));
}

function scheduleReminder(container: Container, userId: string, at: number): void {
  later(reminders, userId, at, () => void remind(container, userId));
}

/** A hora da parada chegou: anda a viagem e avisa no canal onde ela começou, marcando o jogador. */
async function wake(container: Container, userId: string): Promise<void> {
  const client = discord;
  if (!client) return;
  await withCampaignLock(userId, async () => {
    const row = await container.campaigns.get(userId);
    const journey = row?.state.journey;
    if (!journey || journey.until === undefined) return;
    if (journey.until > Date.now() + 1000) return scheduleJourney(container, userId, journey.until);
    const user = await client.users.fetch(userId).catch(() => undefined);
    const guild = journey.guildId ? (client.guilds.cache.get(journey.guildId) ?? null) : null;
    const session = await openSession(container, userId, user?.username ?? "Treinador", journey.guildId, guild);
    if ("error" in session) return;
    const stopped = await catchUpJourney(session, Math.max(Date.now(), journey.until));
    if (!stopped) {
      await saveSession(session);
      return;
    }
    await post(client, session, journey.channelId, stopped);
  }).catch((error: unknown) => container.logger?.warn("Falha ao andar a viagem de " + userId, error));
}

/** A tela do jogo numa mensagem nova no canal, com a linha do que houve (ping: a menção notifica o jogador). */
async function post(client: Client, session: Session, channelId: string, stopped: { line: string; notice?: string }, ping = true): Promise<void> {
  const { container, userId } = session;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isSendable()) {
    await saveSession(session);
    return;
  }
  const screen = await buildScreen(session, stopped.notice ? { notice: stopped.notice } : {});
  const mention = new TextDisplayBuilder().setContent("<@" + userId + "> " + stopped.line);
  const sent = await channel.send({ components: [mention, ...screen.components], files: screen.files, flags: screen.flags, allowedMentions: { users: ping ? [userId] : [] } }).catch((error: unknown) => {
    container.logger?.warn("Não consegui avisar a parada da viagem", error);
    return undefined;
  });
  await saveSession(session, sent ? { channelId: sent.channelId, messageId: sent.id } : undefined);
}

/** Ninguém apareceu na parada em 3 horas: um lembrete no canal (uma vez só). */
async function remind(container: Container, userId: string): Promise<void> {
  const client = discord;
  if (!client) return;
  await withCampaignLock(userId, async () => {
    const row = await container.campaigns.get(userId);
    const journey = row?.state.journey;
    if (!row || !journey || journey.until !== undefined || journey.seen || journey.reminded || journey.stoppedAt === undefined) return;
    if (Date.now() < journey.stoppedAt + JOURNEY_REMINDER_MS - 1000) return scheduleReminder(container, userId, journey.stoppedAt + JOURNEY_REMINDER_MS);
    const channel = await client.channels.fetch(journey.channelId).catch(() => null);
    if (channel?.isSendable()) {
      const prefix = container.config.discord.prefix;
      const card = new ContainerBuilder()
        .setAccentColor(COLORS.warning)
        .addTextDisplayComponents(text("⏰ <@" + userId + "> sua viagem até **" + journey.label + "** está parada em **" + mapLabel(row.state.map) + "** esperando você. Use `" + prefix + "jogar` para continuar."));
      await channel.send({ components: [card], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: [userId] } }).catch(() => undefined);
    }
    row.state.journey = { ...journey, reminded: true };
    await container.campaigns.save(userId, row.state);
  }).catch((error: unknown) => container.logger?.warn("Falha no lembrete da viagem de " + userId, error));
}

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/<a?:\w+:\d+>\s?/g, "");

/**
 * Pedido feito no site por quem entrou com o Discord: partir, continuar, usar Repel ou cancelar. A tela nova do jogo vai
 * para o canal da última mensagem do .jogar (sem notificar: foi o próprio jogador que pediu).
 */
export async function siteJourney(container: Container, request: SiteRequest): Promise<{ erro?: string; aviso?: string }> {
  const client = discord;
  if (!client) return { erro: "O bot ainda está ligando. Tente de novo em instantes." };
  const { userId } = request;
  const prefix = container.config.discord.prefix;
  return withCampaignLock(userId, async () => {
    const row = await container.campaigns.get(userId);
    if (!row) return { erro: "Você ainda não começou o jogo. Use " + prefix + "jogar no Discord." };
    if (await container.battles.get(userId)) return { erro: "Você está numa batalha agora. Termine ela no Discord antes." };
    const channel = row.channelId ? await client.channels.fetch(row.channelId).catch(() => null) : null;
    if (!channel?.isSendable()) return { erro: "Abra o jogo com " + prefix + "jogar num canal do Discord antes: os avisos da viagem vão para lá." };
    const guildId = "guildId" in channel && channel.guildId ? channel.guildId : null;
    const guild = guildId ? (client.guilds.cache.get(guildId) ?? null) : null;
    const user = await client.users.fetch(userId).catch(() => undefined);
    const session = await openSession(container, userId, user?.username ?? "Treinador", guildId, guild);
    if ("error" in session) return { erro: session.error };
    const { state } = session;
    markJourneySeen(state);
    const stopped = await catchUpJourney(session);
    if (stopped) {
      await post(client, session, channel.id, stopped, false);
      return { aviso: plain(stopped.line) };
    }
    const where = { channelId: channel.id, guildId };
    const busy = state.battle || state.script || state.frames.length || state.travel ? "Termine o que está acontecendo no jogo do Discord antes." : undefined;
    const moving = state.journey?.until !== undefined;
    let error: string | undefined;
    let line = "";
    switch (request.acao) {
      case "partir":
        if (busy) return { erro: busy };
        if (moving) return { erro: "Você já está viajando." };
        error = await startJourney(session, request.lugar ?? "", where, request.item);
        line = "🧭 Viagem até **" + (state.journey?.label ?? "") + "** começou pelo site.";
        break;
      case "continuar":
      case "repel":
        if (!state.journey) return { erro: "Você não está viajando." };
        if (request.acao === "repel" && !request.item) return { erro: "Escolha o Repel." };
        if (moving) {
          if (request.acao === "continuar") return { erro: "A viagem já está andando." };
          error = await journeyRepel(session, request.item!);
          line = "🧴 Repel usado pelo site: vale até o fim da viagem até **" + state.journey.label + "**.";
          break;
        }
        if (busy) return { erro: busy };
        error = await continueJourney(session, where, request.item);
        line = "🧭 A viagem até **" + state.journey.label + "** continuou pelo site.";
        break;
      case "cancelar": {
        const label = state.journey?.label;
        if (!label) return { erro: "Você não está viajando." };
        cancelJourney(session);
        line = "🧭 Viagem até **" + label + "** cancelada pelo site. Você ficou em **" + mapLabel(state.map) + "**.";
        break;
      }
    }
    if (error) {
      await saveSession(session);
      return { erro: plain(error) };
    }
    await post(client, session, channel.id, { line }, false);
    return { aviso: plain(line) };
  });
}

/** Depois do reinício: as viagens andando voltam a ter hora marcada, e as paradas sem resposta, o lembrete. */
export async function resumeJourneys(client: Client, container: Container): Promise<number> {
  discord = client;
  let count = 0;
  for (const row of await container.campaigns.traveling()) {
    const journey = row.state.journey;
    if (!journey) continue;
    if (journey.until !== undefined) {
      scheduleJourney(container, row.userId, journey.until);
      count++;
    } else if (journey.stoppedAt !== undefined && !journey.seen && !journey.reminded) scheduleReminder(container, row.userId, journey.stoppedAt + JOURNEY_REMINDER_MS);
  }
  return count;
}
