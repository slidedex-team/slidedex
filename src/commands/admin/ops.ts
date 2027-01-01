import type { Message } from "discord.js";
import type { Container } from "../../core/container.js";
import { discordId, saveKey } from "../../db/saves.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { mapLabel } from "../../modules/campaign/world.js";
import { parseDuration, untilText } from "../../modules/moderation/moderation.js";
import { unstick } from "../../modules/moderation/unstuck.js";
import { BROADCAST_MAX, broadcastTargets, changeBroadcast, sendBroadcast } from "../../modules/ops/broadcast.js";
import { noteAdmin } from "../../modules/ops/adminLog.js";
import { healthReport } from "../../modules/ops/health.js";
import { PAUSABLE, type Pausable } from "../../modules/ops/pause.js";
import { savedPlayer } from "../../modules/ops/playerSave.js";
import { releasePlayer } from "./release.js";
import { resetCommand } from "./reset.js";

type Result = { ok: boolean; text: string };
type Action = "ajuda" | "pausar" | "voltar" | "pausas" | "portas" | "hoenn" | "anunciar" | "saude" | "soltar" | "save" | "zerar";

/** Os comandos de emergência do .adm (e os nomes que também valem). */
const ACTIONS: Record<string, Action> = {
  emergencia: "ajuda",
  emergência: "ajuda",
  pausar: "pausar",
  pausa: "pausar",
  pausas: "pausas",
  pausado: "pausas",
  pausados: "pausas",
  voltar: "voltar",
  retomar: "voltar",
  despausar: "voltar",
  portas: "portas",
  porta: "portas",
  hoenn: "hoenn",
  anunciar: "anunciar",
  anuncio: "anunciar",
  anúncio: "anunciar",
  recado: "anunciar",
  saude: "saude",
  saúde: "saude",
  status: "saude",
  soltar: "soltar",
  save: "save",
  zerar: "zerar",
  resetar: "zerar",
  reset: "zerar",
};

/** Os nomes que o dono pode digitar para cada parte. */
const PARTS: Record<string, Pausable> = { tudo: "tudo", manutencao: "tudo", manutenção: "tudo", batalhas: "batalhas", batalha: "batalhas", trocas: "trocas", troca: "trocas", minijogos: "minijogos", minijogo: "minijogos", selvagens: "selvagens", selvagem: "selvagens", eventos: "eventos", evento: "eventos", raid: "eventos", raids: "eventos", presentes: "presentes", presente: "presentes", cadastro: "cadastro", cadastros: "cadastro", site: "site" };

const partOf = (word = ""): Pausable | undefined => (Object.hasOwn(PARTS, word.toLowerCase()) ? PARTS[word.toLowerCase()] : undefined);

const YES = "confirmar";
const DRAFT_MS = 10 * 60_000;
/** O recado que espera a confirmação de quem escreveu. */
const drafts = new Map<string, { text: string; at: number }>();

export const isOpsAction = (word: string | undefined): boolean => Boolean(word && Object.hasOwn(ACTIONS, word.toLowerCase()));

export function opsUsage(prefix: string): string {
  const p = "`" + prefix + "adm ";
  return [
    "### 🚨 Se algo der errado",
    p + "saude` o bot, o banco, o site, os erros e o que está pausado",
    p + "pausar <o quê> [tempo] [motivo]` para sem desligar o bot; você continua podendo testar",
    "-# O quê: " + Object.keys(PAUSABLE).join(", ") + ". Ex.: `" + prefix + "adm pausar trocas 30m Arrumando um erro`.",
    p + "voltar <o quê>` tira a pausa (" + p + "voltar tudo` tira todas) e " + p + "pausas` mostra o que cada uma para",
    p + "portas` abre o jogo para todo mundo, ou volta a ser só da lista, sem reiniciar",
    p + "hoenn` libera Hoenn para todo mundo que joga (até lá só você entra), ou tranca de novo",
    p + "anunciar <texto>` manda um aviso aos servidores; " + p + "anunciar editar <texto>` corrige e " + p + "anunciar apagar` apaga",
    p + "soltar @jogador` tira de batalha, troca, minijogo, viagem ou cena travada e leva ao Centro Pokémon",
    p + "save @jogador` volta o progresso de uma pessoa para um dos backups",
    p + "zerar @jogador|waitlist|jogos|tudo` apaga os testes, com confirmação e backup",
    p + "pokemon ver|tirar|devolver @jogador` tira um Pokémon de alguém, e dá para devolver",
    p + "presente todos|ativos <itens> | <motivo>` compensa todo mundo",
    p + "banir @jogador global` tira alguém do bot e do site",
  ].join("\n");
}

const plain = (text: string) => text.replace(/[`*_~|<>]/g, "").replace(/\s+/g, " ").trim();

async function pauseCommand(container: Container, by: string, args: string[], prefix: string, now: number): Promise<Result> {
  const name = partOf(args[0]);
  const { pauses } = container;
  if (!pauses) return { ok: false, text: "As pausas não estão ligadas neste bot." };
  if (!name) return { ok: false, text: "Diga o que pausar: " + Object.keys(PAUSABLE).join(", ") + ". Ex.: `" + prefix + "adm pausar trocas 30m`." };
  const duration = parseDuration(args[1]);
  const reason = plain(args.slice(duration ? 2 : 1).join(" ")).slice(0, 200);
  const until = duration ? now + duration : undefined;
  await pauses.pause(name, { by, at: now, ...(until ? { until } : {}), ...(reason ? { reason } : {}) });
  return { ok: true, text: "⏸️ **Pausado, " + untilText(until) + ":** " + PAUSABLE[name].what + "." + (reason ? "\n**Motivo que aparece:** " + reason : "") + "\n-# Você continua podendo usar, para testar. Para voltar: `" + prefix + "adm voltar " + name + "`." };
}

async function pausesList(container: Container, now: number): Promise<Result> {
  const active = await container.pauses?.active(now);
  return {
    ok: true,
    text: ["### ⏸️ Pausas", ...Object.entries(PAUSABLE).map(([name, { what }]) => {
      const pause = active?.get(name as Pausable);
      return (pause ? "🔴" : "🟢") + " **" + name + "** " + (pause ? "pausado " + untilText(pause.until) + " por <@" + pause.by + ">" + (pause.reason ? " · " + pause.reason : "") : "· " + what);
    })].join("\n"),
  };
}

async function doorsCommand(container: Container, by: string, args: string[], prefix: string, now: number): Promise<Result> {
  const { access } = container;
  if (!access) return { ok: false, text: "A lista de acesso está desligada neste bot." };
  const open = await access.isOpen();
  const [word, sure] = args.map((arg) => arg.toLowerCase());
  const command = (what: string) => "`" + prefix + "adm portas " + what + "`";
  if (word !== "abrir" && word !== "fechar") return { ok: true, text: open ? "🔓 O jogo está **aberto para todo mundo**. " + command("fechar") + " volta a ser só de quem está na lista." : "🔒 O jogo está **fechado**: só entra quem está na lista. " + command("abrir") + " abre para todo mundo." };
  if (word === "fechar" && access.forcedOpen) return { ok: false, text: "O jogo está aberto pela configuração `SLIDEDEX_ABERTO=1`. Tire ela do bot e do site para as portas voltarem a fechar." };
  if ((word === "abrir") === open) return { ok: true, text: open ? "🔓 As portas já estão abertas." : "🔒 As portas já estão fechadas." };
  if (sure !== YES) {
    const waiting = (await access.list("waiting")).length;
    return { ok: true, text: word === "abrir" ? "⚠️ Isso abre o SlideDex para **todo mundo agora**, no bot e no site" + (waiting ? " (" + waiting + (waiting === 1 ? " pessoa espera" : " pessoas esperam") + " na waitlist)" : "") + ". Quem foi banido continua de fora.\nPara abrir: " + command("abrir " + YES) : "⚠️ Isso tira do jogo **quem não está na lista**. Ninguém perde o progresso.\nPara fechar: " + command("fechar " + YES) + "\n-# Se for só para arrumar algo, `" + prefix + "adm pausar tudo` avisa melhor quem está jogando." };
  }
  await access.setOpen(word === "abrir", by, now);
  return { ok: true, text: word === "abrir" ? "🔓 **O SlideDex está aberto para todo mundo**, no bot e no site. Se algo der errado, " + command("fechar") + " fecha de novo." : "🔒 O SlideDex voltou a ser só de quem está na lista. O progresso de todo mundo continua guardado." };
}

/** Hoenn abre para todos na mesma hora, quando o dono quiser: quem zera Kanto antes não passa na frente. */
async function hoennCommand(container: Container, by: string, args: string[], prefix: string, now: number): Promise<Result> {
  const { access } = container;
  if (!access) return { ok: false, text: "A lista de acesso está desligada neste bot." };
  const open = await access.hoennOpen();
  const [word, sure] = args.map((arg) => arg.toLowerCase());
  const command = (what: string) => "`" + prefix + "adm hoenn " + what + "`";
  if (word !== "abrir" && word !== "fechar") return { ok: true, text: open ? "🔓 Hoenn está **liberada**: quem tem personagem em Kanto troca de região com `" + prefix + "regiao`. " + command("fechar") + " tranca a entrada." : "🔒 Hoenn está **trancada**: só você entra. " + command("abrir") + " libera para todo mundo que joga." };
  if ((word === "abrir") === open) return { ok: true, text: open ? "🔓 Hoenn já está liberada." : "🔒 Hoenn já está trancada." };
  if (sure !== YES)
    return { ok: true, text: word === "abrir" ? "⚠️ Isso libera **Hoenn para todo mundo que joga**, na mesma hora. Cada um fica com um save em cada região e troca quando quiser com `" + prefix + "regiao`. O jogo continua " + ((await access.isOpen()) ? "aberto para todos" : "só para quem está na lista") + ".\nPara liberar: " + command("abrir " + YES) : "⚠️ Isso tranca a entrada em Hoenn. Quem já está lá continua jogando e pode voltar para Kanto, e ninguém perde o save.\nPara trancar: " + command("fechar " + YES) };
  await access.setHoenn(word === "abrir", by, now);
  return { ok: true, text: word === "abrir" ? "🔓 **Hoenn está liberada!** Quem joga já pode ir com `" + prefix + "regiao`. Para avisar os servidores: `" + prefix + "adm anunciar <texto>`." : "🔒 Hoenn voltou a ficar trancada. Os saves de lá continuam guardados." };
}

async function broadcastCommand(container: Container, message: Message, body: string, prefix: string, now: number): Promise<Result> {
  const command = (what: string) => "`" + prefix + "adm anunciar " + what + "`";
  const { client } = message;
  const [first = ""] = body.split(/\s/, 1);
  const rest = body.slice(first.length).trim();
  const word = first.toLowerCase();
  const failed = (count: number) => (count ? "\n⚠️ Em " + count + (count === 1 ? " canal" : " canais") + " não deu certo (sem permissão, ou a mensagem sumiu)." : "");
  if (!body) return { ok: false, text: "Escreva o aviso: " + command("<texto>") + ". Antes de sair, eu mostro como fica." };
  if (body.length > BROADCAST_MAX) return { ok: false, text: "O aviso vai até " + BROADCAST_MAX + " letras." };
  if (word === "apagar" && !rest) {
    const result = await changeBroadcast(client, container, undefined);
    return result ? { ok: true, text: "🗑️ Aviso apagado em " + result.done + (result.done === 1 ? " canal." : " canais.") + failed(result.failed) } : { ok: false, text: "Não há nenhum aviso para apagar." };
  }
  if (word === "editar") {
    if (!rest) return { ok: false, text: "Escreva o texto novo: " + command("editar <texto>") + "." };
    const result = await changeBroadcast(client, container, rest);
    return result ? { ok: true, text: "✏️ Aviso corrigido em " + result.done + (result.done === 1 ? " canal." : " canais.") + failed(result.failed) } : { ok: false, text: "Não há nenhum aviso para corrigir." };
  }
  if (word === YES && !rest) {
    const draft = drafts.get(message.author.id);
    if (!draft || now - draft.at > DRAFT_MS) return { ok: false, text: "Não há aviso esperando. Escreva de novo com " + command("<texto>") + "." };
    drafts.delete(message.author.id);
    const { sent, failed: lost } = await sendBroadcast(client, container, draft.text, now);
    return { ok: sent > 0, text: "📢 Aviso enviado em " + sent + (sent === 1 ? " servidor." : " servidores.") + failed(lost) + (sent ? "\n-# Saiu errado? " + command("editar <texto>") + " ou " + command("apagar") + "." : "") };
  }
  const { channels, without } = await broadcastTargets(client, container);
  if (!channels.length) return { ok: false, text: "Nenhum servidor escolheu um canal de avisos. Use `" + prefix + "adm canais avisos #canal` antes." };
  drafts.set(message.author.id, { text: body, at: now });
  return { ok: true, text: "**Vai sair assim em " + channels.length + (channels.length === 1 ? " servidor" : " servidores") + ", sem marcar ninguém:**\n" + body.slice(0, 1_500) + (body.length > 1_500 ? "…" : "") + "\n\nPara enviar: " + command(YES) + (without ? "\n-# " + without + (without === 1 ? " servidor não recebe: ele não escolheu" : " servidores não recebem: eles não escolheram") + " um canal de avisos." : "") };
}

/** "slidedex-2026-12-25_07-00.json.gz" -> a hora do backup em ms. */
export const backupTime = (name: string) => Date.parse(name.replace(/^slidedex-([\d-]+)_(\d\d)-(\d\d)\.json\.gz$/, "$1T$2:$3:00Z"));

/** O save da pessoa num backup e agora, para conferir antes de voltar. undefined: ela não estava nele. */
export async function compareSave(container: Container, target: string, name: string) {
  const snapshot = await container.backups!.read(name);
  const saved = savedPlayer(snapshot, saveKey(target));
  if (!saved) return undefined;
  const [current, page, badges] = await Promise.all([container.trainers.find(target), container.pokemon.page(target, 0, 1), container.campaigns.badges(target)]);
  return { snapshot, saved, now: { badges: badges.filter(Boolean).length, pokemon: page.total, money: current?.money ?? 0 } };
}

/** Volta o save de uma pessoa: guarda um backup de agora (voltar errado também tem volta), solta ela e põe no Centro Pokémon. */
export async function restoreSave(container: Container, target: string, snapshot: Awaited<ReturnType<NonNullable<Container["backups"]>["read"]>>, guildId: string | null) {
  await container.backups!.run();
  const free = await releasePlayer(container, target, guildId);
  const result = await withCampaignLock(target, () => container.backups!.restorePlayer(snapshot, saveKey(target)));
  if (!result) return undefined;
  await unstick(container, target, guildId);
  container.game.onPartyOrder?.(target);
  if (!free.ok) container.logger.info("[adm] soltar antes do save de " + target + ": " + free.text);
  return result;
}

async function saveCommand(container: Container, target: string, args: string[], guildId: string | null, prefix: string): Promise<Result> {
  const { backups } = container;
  const who = "<@" + target + ">";
  if (!backups) return { ok: false, text: "O backup não está ligado neste bot." };
  const names = await backups.names();
  if (!names.length) return { ok: false, text: "Ainda não há nenhum backup guardado." };
  const command = "`" + prefix + "adm save " + target + " ";
  const pick = Number(args[0]);
  if (!args[0]) return { ok: true, text: ["### 💾 Backups para " + who, ...names.map((name, index) => "`" + (index + 1) + "` <t:" + Math.floor(backupTime(name) / 1000) + ":f>"), "-# " + command + "<número>` mostra como o save estava, antes de voltar qualquer coisa."].join("\n") };
  const name = Number.isInteger(pick) ? names[pick - 1] : undefined;
  if (!name) return { ok: false, text: "Escolha um número de 1 a " + names.length + "." };
  if (!(await container.trainers.find(target))) return { ok: false, text: who + " não tem cadastro agora." };
  const stamp = "<t:" + Math.floor(backupTime(name) / 1000) + ":f>";
  // o número muda quando um backup novo entra: a confirmação leva a hora do backup que a pessoa viu
  const code = name.replace(/\D/g, "");
  const compared = await compareSave(container, target, name);
  if (!compared) return { ok: false, text: who + " não estava no backup de " + stamp + "." };
  if (args[1]?.toLowerCase() !== YES || args[2] !== code) {
    const { saved, now: current } = compared;
    return { ok: true, text: ["### 💾 " + who + " em " + stamp, "**No backup:** " + saved.badges + " insígnias, " + saved.pokemon + " Pokémon, ₽" + saved.money.toLocaleString("pt-BR") + ", em " + mapLabel(saved.map), "**Agora:** " + current.badges + " insígnias, " + current.pokemon + " Pokémon, ₽" + current.money.toLocaleString("pt-BR"), "Tudo o que a pessoa fez depois dessa hora se perde. O que ela trocou depois continua com o dono novo. Antes de voltar, eu guardo um backup de agora.", "Para voltar: " + command + pick + " " + YES + " " + code + "`"].join("\n") };
  }
  const result = await restoreSave(container, target, compared.snapshot, guildId);
  if (!result) return { ok: false, text: "Não consegui voltar o save de " + who + "." };
  return { ok: true, text: "✅ O save de " + who + " voltou para " + stamp + ", com " + result.pokemon + " Pokémon, no último Centro Pokémon." + (result.traded ? "\n- " + result.traded + " não voltaram porque foram trocados depois." : "") + (result.kept ? "\n- " + result.kept + " que chegaram por troca continuam com a pessoa." : "") + "\n-# O estado de antes está no backup mais novo: `" + prefix + "adm save " + target + "`." };
}

const userIdOf = (token: string | undefined) => /^<@!?(\d{17,20})>$/.exec(token ?? "")?.[1] ?? (/^\d{17,20}$/.test(token ?? "") ? token : undefined);

/** Um comando de emergência do dono do bot: devolve o texto da resposta. */
export async function opsCommand(container: Container, message: Message, args: string[], now = Date.now()): Promise<Result> {
  if (!container.permissions.isOwner(message.author.id)) return { ok: false, text: "Só o dono do bot usa este comando." };
  const { prefix } = container.config.discord;
  const [word = "", ...rest] = args;
  const action = ACTIONS[word.toLowerCase()];
  const by = message.author.id;
  const log = async (result: Result) => {
    if (!result.ok) return result;
    container.logger.info("[adm] " + by + " " + args.join(" ").slice(0, 300));
    // só o que mudou algo vai para o histórico: mostrar como fica, antes do confirmar, não muda nada
    const words = rest.map((entry) => entry.toLowerCase());
    const changed = action === "portas" || action === "hoenn" || action === "save" || action === "zerar" ? words.includes(YES) : action !== "anunciar" || [YES, "editar", "apagar"].includes(words[0] ?? "");
    if (changed) await noteAdmin(container, by, prefix + "adm " + args.join(" "), "comando", now);
    return result;
  };
  switch (action) {
    case "pausar":
      return log(await pauseCommand(container, by, rest, prefix, now));
    case "voltar": {
      const name = partOf(rest[0]);
      if (!name || !container.pauses) return { ok: false, text: "Diga o que volta: " + Object.keys(PAUSABLE).join(", ") + "." };
      const gone = await container.pauses.resume(name, now);
      return log(gone.length ? { ok: true, text: "▶️ Voltou: " + gone.join(", ") + "." } : { ok: false, text: "**" + name + "** não estava pausado." });
    }
    case "pausas":
      return pausesList(container, now);
    case "portas":
      return log(await doorsCommand(container, by, rest, prefix, now));
    case "hoenn":
      return log(await hoennCommand(container, by, rest, prefix, now));
    case "anunciar": {
      // o texto como foi escrito, com as linhas (os argumentos perdem as quebras)
      const typed = /(?:anunciar|an[uú]ncio|recado)\s([\s\S]*)$/i.exec(message.content ?? "")?.[1];
      return log(await broadcastCommand(container, message, (typed ?? rest.join(" ")).trim(), prefix, now));
    }
    case "saude":
      return { ok: true, text: await healthReport(container, message.client) };
    case "zerar":
      return log(await resetCommand(container, message, userIdOf(rest[0]), rest, prefix, now));
    case "soltar":
    case "save": {
      const target = userIdOf(rest[0]);
      if (!target) return { ok: false, text: "Uso: `" + prefix + "adm " + action + " @jogador` (ou o ID)." };
      return log(action === "soltar" ? await releasePlayer(container, discordId(target), message.guildId) : await saveCommand(container, target, rest.slice(1), message.guildId, prefix));
    }
    default:
      return { ok: true, text: opsUsage(prefix) };
  }
}
