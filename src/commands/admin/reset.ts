import { randomInt } from "node:crypto";
import type { Client, Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { discordId } from "../../db/saves.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { forgetClaims } from "../../modules/raid/service.js";
import { cancelTournament, tournamentIn } from "../../modules/tournament/service.js";
import { refreshAnnouncements } from "../../modules/waitlist/card.js";
import { LAUNCH_AT, leaveWaitlist, returnWaitlistGift, waitlistPeople } from "../../modules/waitlist/waitlist.js";
import { releasePlayer } from "./release.js";

type Result = { ok: boolean; text: string };
type Scope = "waitlist" | "jogos" | "tudo";

const SCOPES: Record<string, Scope> = { waitlist: "waitlist", fila: "waitlist", jogos: "jogos", saves: "jogos", tudo: "tudo" };
const YES = "confirmar";
const CONFIRM_MS = 5 * 60_000;

/** O que espera a confirmação de cada dono: vale uma vez, por 5 minutos e só para o que foi mostrado. */
const waiting = new Map<string, { what: string; code: string; at: number }>();

const count = (total: number, one: string, many: string) => "**" + total + "** " + (total === 1 ? one : many);
const people = (total: number) => count(total, "pessoa", "pessoas");

/** Apaga o jogo de uma pessoa: solta ela do que estava fazendo e apaga na vez dela. undefined: não tinha cadastro. */
async function eraseGame(container: Container, userId: string, guildId: string | null): Promise<{ pokemon: number } | undefined> {
  await releasePlayer(container, userId, guildId);
  const result = await withCampaignLock(userId, () => container.backups!.erasePlayer(userId));
  if (!result) return undefined;
  // a linha já saiu do banco: aqui a memória também volta para Kanto
  await container.saves?.activate(userId, "kanto");
  forgetClaims(userId);
  if (container.rooms) await returnWaitlistGift(container.rooms, userId);
  return result;
}

/** O backup de antes de apagar, guardado no bot e mandado na DM de quem pediu. */
async function backupFirst(container: Container, client: Client, by: string): Promise<string> {
  const { gzip, name, bytes } = await container.backups!.run();
  const user = await client.users.fetch(by).catch(() => undefined);
  const sent = await user?.send({ content: "💾 **Backup de antes de zerar**: " + Math.round(bytes / 1024) + " KB.", files: [{ attachment: gzip, name }] }).then(() => true, () => false);
  return sent ? "-# O backup de antes está na sua DM." : "-# O backup de antes está guardado no bot. Não consegui mandar na sua DM.";
}

export interface ResetPlan {
  what: string;
  title: string;
  lines: string[];
  games: string[];
  entries: string[];
}

/** O que some e o que fica ao zerar isto (o .adm zerar e o painel do site mostram antes de apagar). what: uma parte ou o ID de uma pessoa. */
export async function resetPlan(container: Container, what: string, now = Date.now()): Promise<ResetPlan | { error: string }> {
  const { rooms, backups } = container;
  const scope = Object.hasOwn(SCOPES, what) ? SCOPES[what]! : undefined;
  if (!backups || !rooms) return { error: "Sem o banco e o backup ligados eu não apago nada." };
  if (scope && now >= LAUNCH_AT) return { error: "O SlideDex já foi lançado: não dá mais para zerar todo mundo de uma vez. Uma pessoa de cada vez ainda dá." };
  const shown = "<@" + what + ">";
  const [players, listed] = await Promise.all([container.trainers.ids(), waitlistPeople(container, rooms)]);
  const games = !scope ? players.filter((id) => id === what) : scope === "waitlist" ? [] : players;
  const entries = scope === "waitlist" || scope === "tudo" ? listed : [];
  if (!games.length && !entries.length) return { error: scope ? "Não há nada para zerar aí." : shown + " não tem cadastro no jogo." };
  return {
    what: scope ?? what,
    title: "Zerar " + (scope ? { waitlist: "a waitlist", jogos: "todos os jogos", tudo: "tudo" }[scope] : "o jogo de " + shown),
    lines: [
      ...(games.length ? [(scope ? "O jogo inteiro de " + people(games.length) : "O jogo inteiro de " + shown) + ", em Kanto e em Hoenn: personagem, Pokémon, mochila, Pokédex, história, missões, conquistas e pontos."] : []),
      ...(entries.length ? ["A waitlist inteira, com " + people(entries.length) + ": inscrição, número e presente. A próxima volta a ser a nº 1."] : []),
      "**Continua como está:** quem está liberado no teste, os bans, os canais e os ajustes do bot.",
      "Antes de apagar, eu guardo um backup.",
    ],
    games,
    entries,
  };
}

/** Apaga o que o plano mostrou, depois do backup. */
export async function runReset(container: Container, client: Client, by: string, plan: ResetPlan, guildId: string | null): Promise<string[]> {
  const everyone = Object.hasOwn(SCOPES, plan.what);
  const saved = await backupFirst(container, client, by);
  const done: string[] = [];
  if (plan.entries.length) {
    done.push("- Waitlist: " + people((await leaveWaitlist(container, container.rooms!, plan.entries)).left.length) + " a menos.");
    refreshAnnouncements(client, container);
  }
  if (plan.games.length) {
    if (everyone) for (const guild of client.guilds.cache.keys()) if (tournamentIn(guild)) await cancelTournament(container, guild);
    let erased = 0;
    let mons = 0;
    const failed: string[] = [];
    for (const id of plan.games) {
      try {
        const result = await eraseGame(container, id, guildId);
        if (!result) continue;
        erased++;
        mons += result.pokemon;
      } catch (error) {
        failed.push(id);
        container.logger.error("[adm] não consegui zerar " + id, error);
      }
    }
    done.push("- Jogos: " + people(erased) + " e " + count(mons, "Pokémon", "Pokémon") + ".");
    if (failed.length) done.push("- ⚠️ Não consegui zerar " + failed.map((id) => "<@" + id + ">").join(", ") + ": nada dessas pessoas foi apagado. Tente de novo.");
    const synced = await container.syncSite?.().then(() => true, () => false);
    if (synced === false) done.push("- ⚠️ O site não respondeu: ele esquece esses jogos quando o bot reiniciar.");
  }
  return [...done, saved];
}

/**
 * .adm zerar <@jogador|waitlist|jogos|tudo>: apaga os testes antes do lançamento. Mostra o que vai sumir e só apaga com o
 * código que acabou de mostrar, depois de guardar um backup. Quem está liberado, os bans, os canais e os ajustes ficam.
 */
export async function resetCommand(container: Container, message: Message, target: string | undefined, args: string[], prefix: string, now = Date.now()): Promise<Result> {
  const typed = (args[0] ?? "").toLowerCase();
  const scope = Object.hasOwn(SCOPES, typed) ? SCOPES[typed] : undefined;
  const command = (what: string) => "`" + prefix + "adm zerar " + what + "`";
  if (!target && !scope) return { ok: false, text: ["Diga o que zerar:", command("waitlist") + " todas as inscrições, os números e os presentes", command("@jogador") + " o jogo de uma pessoa", command("jogos") + " o jogo de todo mundo", command("tudo") + " os jogos e a waitlist", "-# Eu mostro o que vai sumir antes de apagar. Para tirar uma pessoa só da waitlist: `" + prefix + "adm waitlist tirar @pessoa`."].join("\n") };
  const plan = await resetPlan(container, target ? discordId(target) : scope!, now);
  if ("error" in plan) return { ok: false, text: plan.error };

  const asked = waiting.get(message.author.id);
  if (args[1]?.toLowerCase() !== YES || !asked || asked.what !== plan.what || asked.code !== args[2] || now - asked.at > CONFIRM_MS) {
    const code = String(randomInt(1000, 10_000));
    waiting.set(message.author.id, { what: plan.what, code, at: now });
    return { ok: true, text: ["### ⚠️ " + plan.title, ...plan.lines, "Para apagar: " + command((target ? "<@" + plan.what + ">" : plan.what) + " " + YES + " " + code), "-# O código vale 5 minutos."].join("\n") };
  }
  waiting.delete(message.author.id);
  return { ok: true, text: ["🧹 **Zerado.**", ...(await runReset(container, message.client, message.author.id, plan, message.guildId))].join("\n") };
}
