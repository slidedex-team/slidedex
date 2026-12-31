import type { Client, Message } from "discord.js";
import type { Container } from "../../core/container.js";
import type { AccessRow } from "../../db/schema.js";
import { noteAdmin } from "../ops/adminLog.js";
import { refreshAnnouncements } from "../waitlist/card.js";
import { leaveWaitlist, waitlistTotal } from "../waitlist/waitlist.js";
import { inviteLink, type AccessList } from "./access.js";

type Action = "permitir" | "remover" | "fila" | "recusar" | "acesso" | "situacao" | "convite";

/** Os subcomandos da lista de acesso do .adm (e os nomes que também valem). */
const ACTIONS: Record<string, Action> = {
  permitir: "permitir",
  autorizar: "permitir",
  convocar: "permitir",
  aprovar: "permitir",
  remover: "remover",
  desautorizar: "remover",
  fila: "fila",
  waitlist: "fila",
  recusar: "recusar",
  acesso: "acesso",
  permitidos: "acesso",
  autorizados: "acesso",
  situacao: "situacao",
  situação: "situacao",
  convite: "convite",
};

export const isAccessAction = (word: string | undefined): boolean => Boolean(word && Object.hasOwn(ACTIONS, word.toLowerCase()));

const PAGE = 15;
const MAX_IDS = 25;
const stamp = (date: Date | null) => (date ? "<t:" + Math.floor(date.getTime() / 1000) + ":R>" : "");
const STATUS: Record<AccessRow["status"], string> = { allowed: "✅ liberado", waiting: "⏳ na waitlist", refused: "🔒 não convocado", removed: "🔒 perdeu o acesso" };

export function accessUsage(prefix: string): string {
  const p = "`" + prefix + "adm ";
  return [
    p + "acesso` quem pode usar o bot e o site no teste fechado",
    p + "permitir <id ou @> [outros]` libera, também quem está na waitlist (a pessoa recebe um aviso na DM)",
    p + "remover <id ou @> [outros]` tira o acesso; o save continua guardado",
    p + "fila [página]` a waitlist, e `fila tirar @pessoa` tira alguém dela",
    p + "recusar <id ou @> [outros]` a pessoa vê no site que não foi convocada desta vez",
    p + "situacao <id ou @>` como está o acesso de alguém",
    p + "convite <link>` o servidor que o site mostra para quem foi liberado e ainda não joga (`" + prefix + "adm convite tirar` desfaz)",
    p + "banir <id ou @> global [tempo] [motivo]` bane do bot e do site",
  ].join("\n");
}

/** Os ids das menções e dos números (sem repetir) e o que não deu para entender. */
export function idsOf(tokens: string[]): { ids: string[]; wrong: string[] } {
  const ids = new Set<string>();
  const wrong: string[] = [];
  for (const token of tokens.flatMap((entry) => entry.split(/[,;]+/)).filter(Boolean)) {
    const id = /^<@!?(\d{17,20})>$/.exec(token)?.[1] ?? /^\d{17,20}$/.exec(token)?.[0];
    if (id) ids.add(id);
    else wrong.push(token);
  }
  return { ids: [...ids], wrong };
}

/** O que a pessoa escreveu aparece como texto puro: nada de menção, link escondido ou formatação. */
export const plainQuote = (text: string): string => text.slice(0, 160).replace(/[`*_~|<>[\]()#@:\\/]/g, "\\$&");

/** O aviso por mensagem direta (quem fechou as DMs vê a resposta no site e no próximo comando). */
async function tell(client: Pick<Client, "users"> | undefined, userId: string, content: string): Promise<boolean> {
  const user = await client?.users.fetch(userId).catch(() => undefined);
  return Boolean(await user?.send({ content }).catch(() => undefined));
}

/** .adm convite: mostra, troca ou tira o link. O Discord confere se ele vale, e o bot precisa estar no servidor. */
async function inviteCommand(access: AccessList, message: Message, prefix: string, value: string | undefined): Promise<{ ok: boolean; text: string }> {
  const how = "`" + prefix + "adm convite <link>`";
  if (!value) {
    const current = await access.invite();
    return { ok: true, text: current ? "🚪 O site mostra este convite para quem foi liberado e ainda não joga: " + current + "\n-# Para trocar: " + how : "O site ainda não mostra nenhum convite. Quem for liberado sem estar num servidor com o bot não tem onde jogar.\n-# Para escolher: " + how };
  }
  if (["tirar", "remover", "apagar"].includes(value.toLowerCase())) {
    await access.setInvite(undefined);
    return { ok: true, text: "🚪 O site não mostra mais o convite." };
  }
  const link = inviteLink(value);
  if (!link) return { ok: false, text: "Isso não é um convite do Discord. Use " + how + ", com um link como `https://discord.gg/abc123`." };
  const invite = await message.client.fetchInvite(link).catch(() => undefined);
  if (!invite?.guild) return { ok: false, text: "O Discord não reconheceu esse convite: ele pode ter vencido. Crie um que não expira e mande de novo." };
  if (!message.client.guilds.cache.has(invite.guild.id)) return { ok: false, text: "O bot não está no servidor desse convite (**" + plainQuote(invite.guild.name) + "**), então ninguém conseguiria jogar lá." };
  await access.setInvite(link);
  const ends = invite.expiresAt ? "\n⚠️ Esse convite vence " + stamp(invite.expiresAt) + ". Prefira um que não expira." : "";
  return { ok: true, text: "🚪 Pronto: quem for liberado e ainda não joga vê no site o botão para entrar em **" + plainQuote(invite.guild.name) + "**." + ends };
}

/** Libera, tira o acesso ou recusa uma pessoa (o .adm e o painel do site), e avisa quem foi liberado. */
export async function decideAccess(container: Container, client: Pick<Client, "users"> | undefined, by: string, id: string, action: "permitir" | "remover" | "recusar", now = Date.now()): Promise<{ done: boolean; text: string }> {
  const access = container.access!;
  const { prefix } = container.config.discord;
  const who = "<@" + id + ">";
  if (container.permissions.isOwner(id)) return { done: false, text: "👑 " + who + " é dono do bot e sempre pode usar." };
  const before = (await access.get(id))?.status;
  if (action === "permitir") {
    if (before === "allowed") return { done: false, text: "✅ " + who + " já estava liberado." };
    await access.decide(id, "allowed", by, now);
    const invite = await access.invite();
    const sent = await tell(client, id, "🎉 **Você foi convocado para o teste do SlideDex!**\nUse `" + prefix + "cadastro` num canal com o bot para começar a sua aventura em Kanto. O site também já abriu para você: " + container.config.site.url.replace(/\/$/, ""));
    return { done: true, text: "✅ " + who + " está liberado no bot e no site." + (sent ? " Avisei por DM." : " Não consegui avisar por DM: a pessoa fechou as mensagens ou não está num servidor com o bot." + (invite ? " Convite: " + invite : "")) };
  }
  if (action === "remover") {
    if (before !== "allowed") return { done: false, text: who + " não estava liberado." };
    await access.decide(id, "removed", by, now);
    return { done: true, text: "🔒 " + who + " não usa mais o bot nem o site. O save continua guardado." };
  }
  if (before !== "waiting") return { done: false, text: who + (before === "allowed" ? " já está liberado. Para tirar o acesso, use `" + prefix + "adm remover`." : " não está na waitlist.") };
  await access.decide(id, "refused", by, now);
  return { done: true, text: "🔒 " + who + " vai ver no site que não foi convocado desta vez." };
}

/** Um subcomando da lista de acesso, só do dono do bot: devolve o texto da resposta. */
export async function accessCommand(container: Container, message: Message, args: string[], now = Date.now()): Promise<{ ok: boolean; text: string }> {
  const { access } = container;
  if (!container.permissions.isOwner(message.author.id)) return { ok: false, text: "Só o dono do bot mexe na lista de acesso." };
  if (!access) return { ok: false, text: "O SlideDex está aberto para todo mundo: a lista de acesso está desligada." };
  const [word, ...rest] = args;
  const action = ACTIONS[(word ?? "").toLowerCase()];
  const { prefix } = container.config.discord;
  const by = message.author.id;

  if (action === "acesso") {
    const [allowed, waiting] = await Promise.all([access.list("allowed"), access.list("waiting")]);
    const lines = allowed.slice(0, 40).map((row) => "- <@" + row.userId + "> `" + row.userId + "`");
    return {
      ok: true,
      text: ["### 🔒 Teste fechado", "**Liberados (" + allowed.length + ")**", ...(lines.length ? lines : ["Ninguém ainda. O dono do bot sempre pode."]), ...(allowed.length > lines.length ? ["-# e mais " + (allowed.length - lines.length) + "."] : []), "**Na waitlist:** " + waiting.length, "**Comandos**", accessUsage(prefix)].join("\n"),
    };
  }

  if (action === "fila" && ["tirar", "remover", "apagar"].includes((rest[0] ?? "").toLowerCase())) {
    const { ids, wrong } = idsOf(rest.slice(1));
    if (!container.rooms || !ids.length || wrong.length) return { ok: false, text: "Diga quem sai da waitlist: `" + prefix + "adm waitlist tirar @pessoa` (ou o ID)." };
    const { left, missing } = await leaveWaitlist(container, container.rooms, ids);
    const names = (list: string[]) => list.map((id) => "<@" + id + ">").join(", ");
    if (!left.length) return { ok: false, text: names(missing) + (missing.length === 1 ? " não estava" : " não estavam") + " na waitlist." };
    refreshAnnouncements(message.client, container);
    container.logger.info("[acesso] " + by + " tirou da waitlist: " + left.join(" "));
    await noteAdmin(container, by, prefix + "adm waitlist tirar " + names(left), "comando", now);
    return { ok: true, text: "🧹 " + names(left) + (left.length === 1 ? " saiu" : " saíram") + " da waitlist, com o número e o presente. Quem está liberado no teste continua liberado." + (missing.length ? "\n-# Não estava na lista: " + names(missing) + "." : "") };
  }

  if (action === "fila") {
    const waiting = await access.list("waiting");
    const total = container.rooms ? await waitlistTotal(container.rooms) : 0;
    const counted = "-# O anúncio mostra **" + total + "**: conta também quem já está liberado e clicou no botão. Para tirar alguém: `" + prefix + "adm waitlist tirar @pessoa`.";
    if (!waiting.length) return { ok: true, text: "### ⏳ Waitlist\nNinguém esperando agora." + (total ? "\n" + counted : "") };
    const pages = Math.ceil(waiting.length / PAGE);
    const page = Math.min(pages, Math.max(1, Math.trunc(Number(rest[0])) || 1));
    const lines = waiting.slice((page - 1) * PAGE, page * PAGE).map((row) => "**nº " + row.number + "** <@" + row.userId + "> `" + row.userId + "` " + stamp(row.requestedAt) + (row.reason ? "\n-# " + plainQuote(row.reason) : ""));
    return { ok: true, text: ["### ⏳ Waitlist (" + waiting.length + ")", ...lines, "-# " + (pages > 1 ? "Página " + page + " de " + pages + ". " : "") + "Para convocar: `" + prefix + "adm permitir <id>`.", ...(total ? [counted] : [])].join("\n") };
  }

  if (action === "convite") return inviteCommand(access, message, prefix, rest[0]);

  const { ids, wrong } = idsOf(rest);
  if (!action || !ids.length || wrong.length) return { ok: false, text: (wrong.length ? "Não entendi **" + plainQuote(wrong[0]!.slice(0, 40)) + "**: use a menção ou o ID do Discord.\n" : "") + accessUsage(prefix) };

  if (action === "situacao") {
    const lines: string[] = [];
    for (const id of ids.slice(0, MAX_IDS)) {
      const row = await access.get(id);
      if (container.permissions.isOwner(id)) lines.push("- <@" + id + ">: 👑 dono do bot, sempre liberado");
      else if (!row) lines.push("- <@" + id + ">: nunca pediu acesso");
      else lines.push("- <@" + id + ">: " + STATUS[row.status] + (row.number ? ", inscrição nº " + row.number + " " + stamp(row.requestedAt) : "") + (row.decidedAt ? ", decidido " + stamp(row.decidedAt) : ""));
    }
    return { ok: true, text: lines.join("\n") };
  }

  const lines: string[] = [];
  for (const id of ids.slice(0, MAX_IDS)) lines.push((await decideAccess(container, message.client, by, id, action, now)).text);
  if (ids.length > MAX_IDS) lines.push("-# Só os " + MAX_IDS + " primeiros: mande os outros em outra mensagem.");
  container.logger.info("[acesso] " + by + " " + action + ": " + ids.slice(0, MAX_IDS).join(" "));
  await noteAdmin(container, by, prefix + "adm " + action + " " + ids.slice(0, MAX_IDS).map((id) => "<@" + id + ">").join(" "), "comando", now);
  return { ok: true, text: lines.join("\n") };
}
