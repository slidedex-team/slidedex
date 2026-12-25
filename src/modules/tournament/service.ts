import { gameOf } from "../../db/saves.js";
import { clockTurn } from "../../core/clockLease.js";
import { pauseBlock } from "../ops/pause.js";
import { ContainerBuilder, MessageFlags, type Client } from "discord.js";
import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { TeamBattleRow } from "../../db/schema.js";
import type { SiteFeedEvent, SiteTournament } from "../site/SiteSync.js";
import { checkAchievements } from "../missions/service.js";
import { createLobby, linkBattleHooks, type LinkBattleResult } from "../multibattle/MultiBattleService.js";
import { addSeasonPoints } from "../season/service.js";
import { linkRow } from "../ui/siteLink.js";
import { COLORS, text } from "../ui/v2.js";
import { addHeading } from "../ui/hub.js";
import {
  closeRound,
  currentRound,
  DEFAULT_SIGNUP_HOURS,
  markReady,
  MAX_PLAYERS,
  opponentOf,
  pendingMatch,
  PRIZES,
  recordWin,
  roundName,
  SIGNUP_HOURS,
  startTournament,
  TOURNAMENT_LEVEL,
  type Match,
  type Tournament,
} from "./rules.js";

/** O torneio de cada servidor (o que acabou fica até o próximo abrir, para o .torneio mostrar o resultado). */
const tournaments = new Map<string, Tournament>();
let herald: TournamentHerald | undefined;
const FOREVER = 253_402_300_799_000;
/** O tempo que uma pausa deixa para as inscrições e a rodada quando ela acaba. */
const PAUSE_MARGIN_MS = 2 * 3_600_000;
const mention = (userId: string) => "<@" + userId + ">";
const ts = (ms: number, style: string) => "<t:" + Math.floor(ms / 1000) + ":" + style + ">";

export function tournamentIn(guildId: string | null | undefined): Tournament | undefined {
  return guildId ? tournaments.get(guildId) : undefined;
}

/** Na memória (vale na hora, para duas ações ao mesmo tempo não decidirem a mesma partida). */
function remember(tournament: Tournament): void {
  const before = tournaments.get(tournament.guildId);
  tournaments.set(tournament.guildId, tournament);
  herald?.changed(before, tournament);
}

async function store(container: Container, tournament: Tournament): Promise<void> {
  await container.rooms?.save("tournament", tournament.guildId, tournament, (tournament.endedAt ?? tournament.closesAt) + 30 * 86_400_000);
}

async function save(container: Container, tournament: Tournament): Promise<void> {
  remember(tournament);
  await store(container, tournament).catch(() => undefined);
}

/** Para os testes. */
export function resetTournaments(): void {
  tournaments.clear();
  herald = undefined;
}

/** Numa pausa ninguém consegue jogar: o prazo que está acabando vai para a frente, para sobrar tempo quando ela terminar. */
export function heldTournament(tournament: Tournament, now: number): Tournament | undefined {
  const soon = now + PAUSE_MARGIN_MS / 2;
  if (tournament.status === "inscricoes" && tournament.closesAt < soon) return { ...tournament, closesAt: now + PAUSE_MARGIN_MS };
  if (tournament.status === "andamento" && tournament.deadline && tournament.deadline < soon) return { ...tournament, deadline: now + PAUSE_MARGIN_MS };
  return undefined;
}

/** .torneio abrir [horas]: as inscrições ficam abertas até a hora marcada; depois começa a primeira rodada. */
export async function openTournament(container: Container, guildId: string, channelId: string, userId: string, hours: number, now = Date.now()): Promise<{ error: string } | { tournament: Tournament }> {
  const paused = await pauseBlock(container, "eventos", userId);
  if (paused) return { error: paused };
  const current = tournaments.get(guildId);
  if (current && current.status !== "fim") return { error: current.status === "inscricoes" ? "Já tem um torneio com as inscrições abertas." : "Já tem um torneio em andamento. Espere ele acabar (ou use `cancelar`)." };
  const span = Math.max(SIGNUP_HOURS[0], Math.min(SIGNUP_HOURS[1], Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_SIGNUP_HOURS));
  const tournament: Tournament = { id: now.toString(36), guildId, channelId, openedBy: userId, status: "inscricoes", createdAt: now, closesAt: now + Math.round(span * 3_600_000), players: [], rounds: [] };
  await save(container, tournament);
  return { tournament };
}

function signupBlocked(tournament: Tournament | undefined, userId: string): string | undefined {
  if (!tournament || tournament.status !== "inscricoes") return "⚠️ Não tem torneio com inscrições abertas neste servidor.";
  if (tournament.players.includes(userId)) return "✅ Você já está inscrito. A primeira rodada começa " + ts(tournament.closesAt, "R") + ".";
  if (tournament.players.length >= MAX_PLAYERS) return "⚠️ O torneio já tem " + MAX_PLAYERS + " inscritos, o máximo.";
  return undefined;
}

export async function joinTournament(container: Container, guildId: string, userId: string): Promise<string> {
  const blocked = signupBlocked(tournaments.get(guildId), userId) ?? (await pauseBlock(container, "eventos", userId));
  if (blocked) return blocked;
  if (!(await container.trainers.find(userId))) return "⚠️ Você ainda não começou! Use `" + container.config.discord.prefix + "cadastro`.";
  if (!(await container.game.party(userId)).some((owned) => !owned.data.isEgg)) return "⚠️ Você precisa de pelo menos 1 Pokémon na equipe para entrar.";
  const tournament = tournaments.get(guildId);
  const late = signupBlocked(tournament, userId);
  if (late || !tournament) return late ?? "";
  await save(container, { ...tournament, players: [...tournament.players, userId] });
  return "✅ Inscrito! Você é o " + (tournament.players.length + 1) + "º. A primeira rodada começa " + ts(tournament.closesAt, "R") + ".";
}

export async function leaveTournament(container: Container, guildId: string, userId: string): Promise<string> {
  const tournament = tournaments.get(guildId);
  if (!tournament || tournament.status !== "inscricoes" || !tournament.players.includes(userId)) return "⚠️ Você não está inscrito num torneio com as inscrições abertas.";
  await save(container, { ...tournament, players: tournament.players.filter((id) => id !== userId) });
  return "👋 Você saiu do torneio.";
}

export async function cancelTournament(container: Container, guildId: string, now = Date.now()): Promise<string> {
  const tournament = tournaments.get(guildId);
  if (!tournament || tournament.status === "fim") return "⚠️ Não tem torneio aberto neste servidor.";
  await save(container, { ...tournament, status: "fim", cancelled: true, endedAt: now });
  return "🛑 Torneio cancelado.";
}

/** Começa agora (o admin não quer esperar o fim das inscrições). */
export async function startNow(container: Container, guildId: string, now = Date.now()): Promise<{ error: string } | { tournament: Tournament }> {
  const tournament = tournaments.get(guildId);
  if (!tournament || tournament.status !== "inscricoes") return { error: "Não tem torneio com as inscrições abertas." };
  if (tournament.players.length < 2) return { error: "O torneio precisa de pelo menos 2 inscritos para começar." };
  const started = startTournament(tournament, now);
  await save(container, started);
  await herald?.announce(started, roundCard(container, started));
  return { tournament: started };
}

/**
 * .torneio jogar: abre a sala do Colosseum com o adversário da rodada, simples e no nível 50 (o mesmo do Colosseum, sem
 * escolher formato nem nível). Chamar a batalha conta no W.O. do fim do prazo.
 */
export async function playMatch(container: Container, guildId: string, channelId: string, userId: string, names: (userId: string) => Promise<string>): Promise<{ error: string } | { row: TeamBattleRow; opponent: string }> {
  const tournament = tournaments.get(guildId);
  const match = tournament && pendingMatch(tournament, userId);
  if (!tournament || !match) return { error: tournament?.status === "andamento" ? "Você não tem partida para jogar nesta rodada." : "Não tem torneio em andamento neste servidor." };
  const opponent = opponentOf(match, userId)!;
  await save(container, markReady(tournament, userId));
  const created = await createLobby(container, {
    guildId,
    channelId,
    versionGroup: gameOf(userId),
    players: [
      { userId, name: await names(userId) },
      { userId: opponent, name: await names(opponent) },
    ],
    format: "single",
  });
  if ("error" in created) return created;
  const row: TeamBattleRow = { ...created.row, players: created.row.players.map((player) => ({ ...player, level: TOURNAMENT_LEVEL, torneio: tournament.id }) as typeof player) };
  await container.teamBattles.save(row);
  return { row, opponent };
}

/** O fim de uma batalha do Colosseum: se é do torneio, o vencedor passa (no empate, jogam de novo). */
export async function tournamentBattleEnded(container: Container, battle: TeamBattleRow, result: LinkBattleResult, now = Date.now()): Promise<void> {
  const id = (battle.players[0] as { torneio?: string } | undefined)?.torneio;
  const tournament = id ? tournaments.get(battle.guildId) : undefined;
  if (!tournament || tournament.id !== id || tournament.status !== "andamento") return;
  if (result.draw) {
    await herald?.announce(tournament, new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("🤝 " + result.winners.map(mention).join(" e ") + " empataram com " + result.losers.map(mention).join(" e ") + " no torneio. Joguem de novo com `" + container.config.discord.prefix + "torneio jogar`.")));
    return;
  }
  const [winner] = result.winners;
  const [loser] = result.losers;
  if (!winner || !loser) return;
  const next = recordWin(tournament, winner, loser, now);
  if (!next) return;
  await settle(container, tournament, next, now, "⚔️ " + mention(winner) + " venceu " + mention(loser) + " e passou de fase!");
}

/** Guarda o torneio novo e avisa: a rodada que começou ou o campeão (com os prêmios). */
async function settle(container: Container, before: Tournament, after: Tournament, now: number, headline?: string): Promise<void> {
  if (after.status === "fim" && before.status !== "fim") {
    // o torneio acabado e os prêmios valem juntos: se o bot cai no meio, a final é decidida (e paga) de novo ao ligar
    remember(after);
    await atomic(container, async () => {
      await store(container, after);
      for (const [userId, prize] of [[after.champion, PRIZES.champion], [after.runnerUp, PRIZES.runnerUp]] as const) if (userId) await container.trainers.earn(userId, prize.money);
    }).catch((error: unknown) => {
      if (tournaments.get(after.guildId) === after) remember(before);
      throw error;
    });
    await honorFinalists(container, after, now);
    await herald?.announce(after, endCard(container, after, headline));
    return;
  }
  await save(container, after);
  if (after.rounds.length !== before.rounds.length) await herald?.announce(after, roundCard(container, after, headline));
  else if (headline) await herald?.announce(after, new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(headline)));
}

/** Os pontos na temporada e as conquistas da final (o dinheiro já foi, junto com o fim do torneio). */
async function honorFinalists(container: Container, tournament: Tournament, now: number): Promise<void> {
  const finalists = [tournament.champion, tournament.runnerUp].filter((id): id is string => Boolean(id));
  if (finalists.length) await container.rooms?.save("tournament-final", tournament.guildId + ":" + tournament.id, { players: finalists }, FOREVER).catch(() => undefined);
  if (tournament.champion) {
    await addSeasonPoints(container, tournament.champion, PRIZES.champion.points, now);
    await container.rooms?.save("tournament-win", tournament.guildId + ":" + tournament.id, { userId: tournament.champion }, FOREVER).catch(() => undefined);
    await checkAchievements(container, tournament.champion, now).catch(() => []);
  }
  if (tournament.runnerUp) {
    await addSeasonPoints(container, tournament.runnerUp, PRIZES.runnerUp.points, now);
    await checkAchievements(container, tournament.runnerUp, now).catch(() => []);
  }
}

const HOW: Record<NonNullable<Match["how"]>, string> = { batalha: "", wo: " (W.O.)", bye: " (passou direto)", sorteio: " (sorteio: os dois chamaram e não terminaram)", ninguem: "" };

/** Uma partida na chave: "⚔️ @a × @b", com quem passou. */
function matchLine(match: Match): string {
  if (match.b === null) return "➡️ " + mention(match.a) + " passa direto";
  if (match.winner === undefined) return "⚔️ " + mention(match.a) + " × " + mention(match.b) + (match.ready.length ? " · " + match.ready.map(mention).join(" e ") + " já chamou" : "");
  if (match.winner === null) return "❌ " + mention(match.a) + " × " + mention(match.b) + " · ninguém jogou, os dois saíram";
  return "✅ " + mention(match.winner) + " passou" + HOW[match.how ?? "batalha"] + " · contra " + mention(opponentOf(match, match.winner) ?? "");
}

/** O cartão da rodada que começou (com o resultado da anterior em cima, se tiver). */
export function roundCard(container: Container, tournament: Tournament, headline?: string): ContainerBuilder {
  const prefix = container.config.discord.prefix;
  const round = currentRound(tournament);
  return new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text(
        ...(headline ? [headline] : []),
        "## 🏆 Torneio: " + roundName(round.length, tournament.rounds.length - 1),
        ...round.map(matchLine),
        "Prazo: " + ts(tournament.deadline ?? 0, "f") + " (" + ts(tournament.deadline ?? 0, "R") + "). Use `" + prefix + "torneio jogar` para abrir a sala com o seu adversário: 1 contra 1, com o seu time no nível " + TOURNAMENT_LEVEL + ".",
        "-# Quem chamou a batalha e o outro não apareceu até o prazo passa por W.O. Se nenhum dos dois chamou, os dois saem.",
      ),
    )
    .addActionRowComponents(linkRow(container, { label: "Ver a chave", path: "/torneio" }));
}

export function endCard(container: Container, tournament: Tournament, headline?: string): ContainerBuilder {
  const card = new ContainerBuilder().setAccentColor(tournament.champion ? COLORS.shiny : COLORS.neutral);
  if (tournament.cancelled) return card.addTextDisplayComponents(text("## 🏆 Torneio cancelado", tournament.players.length < 2 ? "Menos de 2 pessoas se inscreveram." : "Um admin cancelou o torneio."));
  return card.addTextDisplayComponents(
    text(
      ...(headline ? [headline] : []),
      tournament.champion ? "## 🏆 " + mention(tournament.champion) + " é o campeão do torneio!" : "## 🏆 O torneio acabou sem campeão",
      tournament.champion ? "🥇 " + mention(tournament.champion) + " ganhou ₽" + PRIZES.champion.money.toLocaleString("pt-BR") + ", " + PRIZES.champion.points + " pontos na temporada e a conquista **Campeão do Torneio**." : "Ninguém jogou a última rodada.",
      ...(tournament.runnerUp ? ["🥈 " + mention(tournament.runnerUp) + " ganhou ₽" + PRIZES.runnerUp.money.toLocaleString("pt-BR") + " e " + PRIZES.runnerUp.points + " pontos na temporada."] : []),
    ),
  ).addActionRowComponents(linkRow(container, { label: "Ver a chave", path: "/torneio" }));
}

/** O .torneio: as inscrições, a rodada de agora (com a sua partida) ou o resultado do último. */
/** O Como funciona do torneio: as regras, os prazos e os prêmios. */
export function tournamentInfo(container: Container): string[] {
  const p = (args: string) => "`" + container.config.discord.prefix + "torneio " + args + "`";
  return [
    "## 🏆 Torneio",
    "Quem gerencia o servidor abre as inscrições com " + p("abrir [horas]") + " e os jogadores entram com " + p("entrar") + ". Na hora marcada o bot sorteia a chave e publica cada rodada no canal.",
    "### Partidas",
    "Eliminação simples, 1 contra 1, com o time de cada um no nível " + TOURNAMENT_LEVEL + ", na sala aberta pelo " + p("jogar") + ". Cada rodada tem 24 horas: quem chamou a batalha e o outro não apareceu passa por W.O.; se os dois chamaram e não terminaram, é sorteio; se ninguém chamou, os dois saem.",
    "### Prêmios",
    "🥇 ₽" + PRIZES.champion.money.toLocaleString("pt-BR") + ", " + PRIZES.champion.points + " pontos na temporada e a conquista **Campeão do Torneio**.",
    "🥈 ₽" + PRIZES.runnerUp.money.toLocaleString("pt-BR") + " e " + PRIZES.runnerUp.points + " pontos.",
  ];
}

export function tournamentCard(container: Container, tournament: Tournament | undefined, userId: string, admin: boolean): ContainerBuilder {
  const prefix = container.config.discord.prefix;
  const p = (args: string) => "`" + prefix + "torneio " + args + "`";
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const summary = "1 contra 1, nível " + TOURNAMENT_LEVEL + ", eliminação simples. O campeão ganha ₽" + PRIZES.champion.money.toLocaleString("pt-BR") + ".";
  if (!tournament || tournament.status === "fim") {
    const last = tournament && !tournament.cancelled ? [tournament.champion ? "Último campeão: " + mention(tournament.champion) + "." : "O último torneio acabou sem campeão."] : [];
    return addHeading(card, "🏆 Torneio", summary, "torneio").addTextDisplayComponents(text("Nenhum torneio aberto neste servidor.", ...last, admin ? "Abra as inscrições com " + p("abrir [horas]") + " (2 horas se não disser)." : "Quem gerencia o servidor abre as inscrições."));
  }
  if (tournament.status === "inscricoes") {
    const joined = tournament.players.includes(userId);
    return addHeading(card, "🏆 Torneio: inscrições abertas", summary, "torneio").addTextDisplayComponents(
      text(
        "A primeira rodada começa " + ts(tournament.closesAt, "f") + " (" + ts(tournament.closesAt, "R") + ").",
        "**Inscritos (" + tournament.players.length + "):** " + (tournament.players.length ? tournament.players.map(mention).join(", ") : "ninguém ainda"),
        joined ? "Você está inscrito. Para sair: " + p("sair") + "." : "Entre com " + p("entrar") + ".",
        ...(admin ? ["-# Admin: " + p("começar") + " começa agora e " + p("cancelar") + " cancela."] : []),
      ),
    );
  }
  const round = currentRound(tournament);
  const mine = pendingMatch(tournament, userId);
  return addHeading(card, "🏆 Torneio: " + roundName(round.length, tournament.rounds.length - 1), summary, "torneio").addTextDisplayComponents(
    text(
      ...round.map(matchLine),
      "Prazo: " + ts(tournament.deadline ?? 0, "f") + " (" + ts(tournament.deadline ?? 0, "R") + ").",
      mine ? "👉 A sua partida é contra " + mention(opponentOf(mine, userId)!) + ". Use " + p("jogar") + " para abrir a sala." : tournament.players.includes(userId) ? "Você não tem partida pendente nesta rodada." : "Você não está neste torneio.",
      ...(admin ? ["-# Admin: " + p("cancelar") + " cancela o torneio."] : []),
    ),
  );
}

/**
 * De minuto em minuto: fecha as inscrições na hora (e começa a primeira rodada) e, no fim do prazo de cada rodada,
 * resolve os W.O. e começa a próxima. Os avisos vão para o canal onde o torneio foi aberto.
 */
export class TournamentHerald {
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly client: Client,
    private readonly container: Container,
    private readonly site: { tournaments?: (list: SiteTournament[]) => void; event?: (event: SiteFeedEvent) => void } = {},
  ) {
    herald = this;
    linkBattleHooks.tournament = (container, battle, result) => tournamentBattleEnded(container, battle, result);
  }

  async start(): Promise<void> {
    await this.reload();
    await this.tick();
    this.timer ??= setInterval(() => void this.tick().catch((error: unknown) => this.container.logger?.warn("Falha no torneio", error)), 60_000);
    this.timer.unref?.();
  }

  /** O torneio mudou: o site recebe a chave nova e, quando abre, começa uma rodada ou acaba, o aviso na hora. */
  changed(before: Tournament | undefined, after: Tournament, now = Date.now()): void {
    void this.pushSite();
    if (!this.site.event) return;
    const same = before?.id === after.id;
    const base = { at: now, tipo: "torneio" as const, guildId: after.guildId };
    if (after.status === "inscricoes" && !same) this.site.event({ ...base, estado: "inscricoes", fim: after.closesAt });
    else if (after.status === "andamento" && after.rounds.length > (same ? before!.rounds.length : 0)) {
      const round = currentRound(after);
      this.site.event({ ...base, estado: "rodada", rodada: roundName(round.length, after.rounds.length - 1), ...(after.deadline ? { fim: after.deadline } : {}) });
    } else if (after.status === "fim" && !after.cancelled && (!same || before!.status !== "fim")) this.site.event({ ...base, estado: "fim", ...(after.champion ? { userId: after.champion } : {}) });
  }

  /** A lista dos torneios para o site: os de agora e os que acabaram na última semana, com o nome de cada um no servidor. */
  async pushSite(now = Date.now()): Promise<void> {
    if (!this.site.tournaments) return;
    const list: SiteTournament[] = [];
    for (const tournament of tournaments.values()) {
      if (tournament.status === "fim" && (tournament.endedAt ?? 0) < now - 7 * 86_400_000) continue;
      const guild = this.client.guilds.cache.get(tournament.guildId);
      const nomes: Record<string, string> = {};
      for (const userId of tournament.players) {
        const member = guild?.members.cache.get(userId) ?? (await guild?.members.fetch(userId).catch(() => undefined));
        nomes[userId] = member?.displayName ?? this.client.users.cache.get(userId)?.username ?? "Treinador";
      }
      const { channelId: _channel, openedBy: _by, createdAt: _at, ...rest } = tournament;
      list.push({ ...rest, servidor: guild?.name ?? "Servidor", nomes });
    }
    this.site.tournaments(list);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Os torneios do banco (ao ligar e quando esta instância pega o relógio de outra, que pode ter mudado algum). */
  private async reload(): Promise<void> {
    const saved = await this.container.rooms?.list<Tournament>("tournament").catch(() => undefined);
    if (saved) {
      tournaments.clear();
      for (const tournament of saved) tournaments.set(tournament.guildId, tournament);
    }
    void this.pushSite();
  }

  async tick(now = Date.now()): Promise<void> {
    const turn = await clockTurn(this.container.clock, "torneio", now);
    if (turn === "skip") return;
    if (turn === "took") await this.reload();
    const paused = Boolean((await pauseBlock(this.container, "eventos")) ?? (await pauseBlock(this.container, "batalhas")));
    for (const guildId of [...tournaments.keys()]) {
      const tournament = tournaments.get(guildId);
      if (!tournament) continue;
      if (paused) {
        const held = heldTournament(tournament, now);
        if (held) await save(this.container, held);
        continue;
      }
      if (tournament.status === "inscricoes" && now >= tournament.closesAt) {
        const started = startTournament(tournament, now);
        await save(this.container, started);
        await this.announce(started, started.status === "fim" ? endCard(this.container, started) : roundCard(this.container, started));
      } else if (tournament.status === "andamento" && tournament.deadline && now >= tournament.deadline) {
        await settle(this.container, tournament, closeRound(tournament, now), now, "⏰ O prazo da rodada acabou.");
      }
    }
  }

  async announce(tournament: Tournament, card: ContainerBuilder): Promise<void> {
    const channel = await this.client.channels.fetch(tournament.channelId).catch(() => null);
    if (!channel?.isSendable()) return;
    await channel.send({ components: [card], flags: MessageFlags.IsComponentsV2, allowedMentions: { users: tournament.players } }).catch(() => undefined);
  }
}
