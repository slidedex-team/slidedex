import { randomInt } from "node:crypto";
import type { Message } from "discord.js";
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
async function backupFirst(container: Container, message: Message): Promise<string> {
  const { gzip, name, bytes } = await container.backups!.run();
  const sent = await message.author.send({ content: "💾 **Backup de antes de zerar**: " + Math.round(bytes / 1024) + " KB.", files: [{ attachment: gzip, name }] }).then(() => true, () => false);
  return sent ? "-# O backup de antes está na sua DM." : "-# O backup de antes está guardado no bot. Não consegui mandar na sua DM.";
}

/**
 * .adm zerar <@jogador|waitlist|jogos|tudo>: apaga os testes antes do lançamento. Mostra o que vai sumir e só apaga com o
 * código que acabou de mostrar, depois de guardar um backup. Quem está liberado, os bans, os canais e os ajustes ficam.
 */
export async function resetCommand(container: Container, message: Message, target: string | undefined, args: string[], prefix: string, now = Date.now()): Promise<Result> {
  const { rooms, backups } = container;
  const typed = (args[0] ?? "").toLowerCase();
  const scope = Object.hasOwn(SCOPES, typed) ? SCOPES[typed] : undefined;
  const command = (what: string) => "`" + prefix + "adm zerar " + what + "`";
  if (!target && !scope) return { ok: false, text: ["Diga o que zerar:", command("waitlist") + " todas as inscrições, os números e os presentes", command("@jogador") + " o jogo de uma pessoa", command("jogos") + " o jogo de todo mundo", command("tudo") + " os jogos e a waitlist", "-# Eu mostro o que vai sumir antes de apagar. Para tirar uma pessoa só da waitlist: `" + prefix + "adm waitlist tirar @pessoa`."].join("\n") };
  if (!backups || !rooms) return { ok: false, text: "Sem o banco e o backup ligados eu não apago nada." };
  if (scope && now >= LAUNCH_AT) return { ok: false, text: "O SlideDex já foi lançado: não dá mais para zerar todo mundo de uma vez. Uma pessoa de cada vez ainda dá: " + command("@jogador") + "." };

  const what = target ? discordId(target) : scope!;
  const shown = target ? "<@" + what + ">" : what;
  const [players, listed] = await Promise.all([container.trainers.ids(), waitlistPeople(container, rooms)]);
  const games = target ? players.filter((id) => id === what) : scope === "waitlist" ? [] : players;
  const entries = scope === "waitlist" || scope === "tudo" ? listed : [];
  if (!games.length && !entries.length) return { ok: false, text: target ? shown + " não tem cadastro no jogo." : "Não há nada para zerar aí." };

  const asked = waiting.get(message.author.id);
  if (args[1]?.toLowerCase() !== YES || !asked || asked.what !== what || asked.code !== args[2] || now - asked.at > CONFIRM_MS) {
    const code = String(randomInt(1000, 10_000));
    waiting.set(message.author.id, { what, code, at: now });
    return {
      ok: true,
      text: [
        "### ⚠️ Zerar " + (target ? "o jogo de " + shown : { waitlist: "a waitlist", jogos: "todos os jogos", tudo: "tudo" }[scope!]),
        ...(games.length ? [(target ? "O jogo inteiro de " + shown : "O jogo inteiro de " + people(games.length)) + ", em Kanto e em Hoenn: personagem, Pokémon, mochila, Pokédex, história, missões, conquistas e pontos."] : []),
        ...(entries.length ? ["A waitlist inteira, com " + people(entries.length) + ": inscrição, número e presente. A próxima volta a ser a nº 1."] : []),
        "**Continua como está:** quem está liberado no teste, os bans, os canais e os ajustes do bot.",
        "Antes de apagar, eu guardo um backup.",
        "Para apagar: " + command(shown + " " + YES + " " + code),
        "-# O código vale 5 minutos.",
      ].join("\n"),
    };
  }
  waiting.delete(message.author.id);

  const saved = await backupFirst(container, message);
  const done: string[] = [];
  if (entries.length) {
    done.push("- Waitlist: " + people((await leaveWaitlist(container, rooms, entries)).left.length) + " a menos.");
    refreshAnnouncements(message.client, container);
  }
  if (games.length) {
    if (!target) for (const guildId of message.client.guilds.cache.keys()) if (tournamentIn(guildId)) await cancelTournament(container, guildId);
    let erased = 0;
    let mons = 0;
    const failed: string[] = [];
    for (const id of games) {
      try {
        const result = await eraseGame(container, id, message.guildId);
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
  return { ok: true, text: ["🧹 **Zerado.**", ...done, saved].join("\n") };
}
