import { gameOf } from "../../db/saves.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { MAX_LEVEL } from "../../domain/pokemon/types.js";
import { noteAdmin } from "../../modules/ops/adminLog.js";
import { memoryReport, memorySnapshot } from "../../modules/ops/memory.js";
import { setErrorChannel } from "../../modules/ops/errorChannel.js";
import { linkRow } from "../../modules/ui/siteLink.js";
import { COLORS, errorNotice, notice } from "../../modules/ui/v2.js";
import { channelSettings } from "../../modules/playerThreads/channels.js";
import { usageReport } from "../../modules/usage/report.js";
import { canModerate, isModerationAction, moderationCommand, moderationUsage } from "../../modules/moderation/commands.js";
import { PermissionFlagsBits } from "discord.js";
import { accessCommand, accessUsage, isAccessAction } from "../../modules/access/commands.js";
import { oakDisabled, setOakDisabled } from "../../modules/oak/oak.js";
import { botItemNote, giveBotItem } from "../../modules/items/bagSpace.js";
import { giftCommand, giftUsage } from "../../modules/gifts/command.js";
import { isOpsAction, opsCommand } from "./ops.js";
import { givePokemonBack, listPokemon, takePokemon } from "./takePokemon.js";

const money = (value: number) => "₽" + value.toLocaleString("pt-BR");

function usage(prefix: string): string {
  const p = "`" + prefix + "adm ";
  return [
    "### 🛠️ Comandos do dono do bot",
    "Só o dono do bot usa. O jogador pode ser uma menção ou o ID.",
    p + "emergencia` pausar, abrir, avisar, soltar e restaurar",
    p + "ver @jogador` mostra dinheiro, mochila e equipe",
    p + "item dar @jogador <item> [quantidade]`",
    p + "item tirar @jogador <item> [quantidade|tudo]`",
    p + "dinheiro dar|tirar|definir @jogador <valor>`",
    p + "pokemon dar @jogador <espécie> [nível] [shiny]`",
    giftUsage(prefix),
    p + "curar @jogador` cura a equipe",
    p + "memoria` mostra quanto de RAM o bot está usando",
    p + "backup` faz um backup dos saves agora e manda na sua DM",
    p + "erros` faz este canal receber os avisos e erros do bot; " + p + "erros off` desliga",
    p + "uso [dias]` mostra os comandos, botões e pedidos do site mais usados e quantas pessoas usaram o bot (7 dias se não disser)",
    p + "canais` mostra e escolhe o canal de jogo, de aparições e de avisos do servidor (também para quem gerencia o servidor)",
    p + "oak [on|off]` liga ou desliga o Prof. Oak (o `" + prefix + "oak`) neste servidor (também para quem gerencia o servidor)",
    accessUsage(prefix),
    p + "moderacao` banir, desbanir, banidos e o registro (também para quem gerencia ou modera o servidor)",
  ].join("\n");
}

/** <@123>, <@!123> ou o ID puro. */
function userIdOf(token: string | undefined): string | undefined {
  return /^<@!?(\d{17,20})>$/.exec(token ?? "")?.[1] ?? (/^\d{17,20}$/.test(token ?? "") ? token : undefined);
}

/** "poke ball 5" vira o item e a quantidade (a quantidade é o último número, se tiver). */
function itemAndAmount(container: Container, words: string[]): { item: ReturnType<Container["gameData"]["item"]>; amount: number | "tudo" } {
  const last = words.at(-1)?.toLowerCase();
  const all = last === "tudo";
  const number = Number(last);
  const counted = all || (words.length > 1 && Number.isInteger(number) && number > 0);
  const query = (counted ? words.slice(0, -1) : words).join(" ");
  return { item: query ? container.gameData.item(query) : undefined, amount: all ? "tudo" : counted ? number : 1 };
}

export default defineCommand({
  name: "adm",
  description: "Comandos do dono do bot (itens, dinheiro e Pokémon dos jogadores).",
  aliases: ["admin", "dono"],
  usage: "<ver|item|dinheiro|pokemon|presente|curar|emergencia|saude|pausar|voltar|portas|anunciar|soltar|save|memoria|backup|erros|uso|canais|oak|banir|desbanir|banidos|registro|acesso|permitir|remover|fila|recusar|convite> ...",
  async execute({ message, args, prefix, container }) {
    // os canais do servidor: o dono do bot ou quem gerencia o servidor
    if (["canais", "canal", "canals"].includes(args[0]?.trim().toLowerCase() ?? "")) {
      const allowed = container.permissions.isOwner(message.author.id) || Boolean(message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
      if (!allowed || !message.guild) {
        await message.reply(errorNotice(message.guild ? "Só o dono do bot ou quem tem **Gerenciar servidor** escolhe os canais." : "Use dentro de um servidor."));
        return;
      }
      const result = await channelSettings(container, message.guild, message.channelId, args.slice(1).map((arg) => arg.trim()).filter(Boolean));
      if (result.ok) container.logger.info("[adm] " + message.author.id + " canais em " + message.guild.id + ": " + args.slice(1).join(" "));
      await message.reply(result.ok ? notice(result.text, COLORS.success) : errorNotice(result.text));
      return;
    }
    // o Prof. Oak (.oak) no servidor: o dono do bot ou quem gerencia o servidor liga e desliga
    if (["oak", "professor"].includes(args[0]?.trim().toLowerCase() ?? "")) {
      const allowed = container.permissions.isOwner(message.author.id) || Boolean(message.member?.permissions?.has?.(PermissionFlagsBits.ManageGuild));
      if (!allowed || !message.guild) {
        await message.reply(errorNotice(message.guild ? "Só o dono do bot ou quem tem **Gerenciar servidor** liga e desliga o Prof. Oak." : "Use dentro de um servidor."));
        return;
      }
      const choice = args[1]?.trim().toLowerCase() ?? "";
      const off = ["off", "desligar", "desliga", "nao", "não"].includes(choice) ? true : ["on", "ligar", "liga", "sim"].includes(choice) ? false : undefined;
      if (off === undefined) {
        const now = (await oakDisabled(container, message.guild.id)) ? "desligado" : "ligado";
        await message.reply(notice("🧑‍🔬 O Prof. Oak (`" + prefix + "oak`) está **" + now + "** neste servidor. Use `" + prefix + "adm oak off` para desligar ou `" + prefix + "adm oak on` para ligar.", COLORS.brand));
        return;
      }
      await setOakDisabled(container, message.guild.id, off);
      container.logger.info("[adm] " + message.author.id + (off ? " desligou" : " ligou") + " o .oak em " + message.guild.id);
      await message.reply(notice(off ? "🔕 O Prof. Oak não responde mais perguntas neste servidor." : "🧑‍🔬 O Prof. Oak voltou a responder perguntas neste servidor.", COLORS.success));
      return;
    }
    // a moderação do servidor: o dono do bot ou quem gerencia ou modera o servidor
    const first = args[0]?.trim().toLowerCase() ?? "";
    if (isModerationAction(first) || ["moderacao", "moderação", "mod"].includes(first)) {
      if (!message.guild) {
        await message.reply(errorNotice("Use dentro de um servidor."));
        return;
      }
      const result = isModerationAction(first) ? await moderationCommand(container, message, args.map((arg) => arg.trim()).filter(Boolean)) : canModerate(container, message) ? { ok: true, text: moderationUsage(prefix) } : { ok: false, text: "Só o dono do bot ou quem tem **Gerenciar servidor** ou **Moderar membros** usa a moderação." };
      await message.reply(result.ok ? notice(result.text, COLORS.brand) : errorNotice(result.text));
      return;
    }
    if (!container.permissions.isOwner(message.author.id)) {
      await message.reply(message.guild && canModerate(container, message) ? notice(moderationUsage(prefix) + "\n-# Os outros comandos do " + prefix + "adm são só do dono do bot.", COLORS.brand) : errorNotice("Só o dono do bot pode usar esse comando."));
      return;
    }
    if (isOpsAction(first)) {
      const result = await opsCommand(container, message, args.map((arg) => arg.trim()).filter(Boolean));
      await message.reply(result.ok ? notice(result.text, COLORS.brand) : errorNotice(result.text));
      return;
    }
    if (isAccessAction(first)) {
      const result = await accessCommand(container, message, args.map((arg) => arg.trim()).filter(Boolean));
      await message.reply(result.ok ? notice(result.text, COLORS.brand) : errorNotice(result.text));
      return;
    }
    const [group, ...rest] = args.map((arg) => arg.trim()).filter(Boolean);
    if (group && ["memoria", "memória", "ram"].includes(group.toLowerCase())) {
      const uptime = Math.floor(process.uptime() / 60);
      await message.reply(notice("### 🧠 Memória do bot\n" + memoryReport(memorySnapshot(), container.config.memoryLimitMb) + "\n**Ligado há:** " + Math.floor(uptime / 60) + " h " + (uptime % 60) + " min", COLORS.brand));
      return;
    }
    if (group && group.toLowerCase() === "backup") {
      if (!container.backups) {
        await message.reply(errorNotice("O backup não está ligado neste bot."));
        return;
      }
      const result = await container.backups.run();
      container.logger.info("[adm] " + message.author.id + " pediu um backup dos saves (" + Math.round(result.bytes / 1024) + " KB)");
      // os saves de todo mundo: só na DM de quem pediu, nunca no canal
      const sent = await message.author
        .send({ content: "💾 **Backup dos saves** (pedido agora): " + Math.round(result.bytes / 1024) + " KB.", files: [{ attachment: result.gzip, name: result.name }] })
        .then(() => true, () => false);
      await message.reply(sent ? notice("💾 Backup feito e enviado na sua DM (" + Math.round(result.bytes / 1024) + " KB).", COLORS.success) : errorNotice("Fiz o backup, mas não consegui mandar na sua DM. Libere as mensagens diretas e tente de novo."));
      return;
    }
    if (group && group.toLowerCase() === "erros") {
      const off = rest[0]?.toLowerCase() === "off";
      await setErrorChannel(container, off ? undefined : message.channelId);
      container.logger.info("[adm] " + message.author.id + (off ? " desligou o canal de erros" : " escolheu o canal de erros " + message.channelId));
      await message.reply(notice(off ? "🔕 O bot não manda mais os erros para um canal (continuam no log)." : "🚨 Este canal passa a receber os avisos e erros do bot, juntos a cada 15 segundos.", COLORS.success));
      return;
    }
    if (group && ["uso", "usos", "estatisticas", "estatísticas", "stats"].includes(group.toLowerCase())) {
      await message.reply(await usageReport(container, Number(rest[0]) || 7));
      return;
    }
    if (group && ["presente", "presentes"].includes(group.toLowerCase())) {
      const result = await giftCommand(container, rest, prefix);
      if (result.ok) {
        container.logger.info("[adm] " + message.author.id + " presente: " + rest.join(" "));
        const crowd = /^(todos|ativos)$/i.test(rest[0] ?? "");
        if (!crowd || rest.some((word) => word.toLowerCase() === "confirmar")) await noteAdmin(container, message.author.id, prefix + "adm presente " + rest.join(" "));
      }
      await message.reply(result.ok ? notice(result.text, COLORS.success) : errorNotice(result.text));
      return;
    }
    const action = ["ver", "curar"].includes(group?.toLowerCase() ?? "") ? undefined : rest.shift()?.toLowerCase();
    const targetId = userIdOf(rest.shift());
    if (!group || !targetId) {
      await message.reply(notice(usage(prefix), COLORS.brand));
      return;
    }
    const trainer = await container.trainers.find(targetId);
    if (!trainer) {
      await message.reply(errorNotice("<@" + targetId + "> ainda não começou o jogo."));
      return;
    }
    const who = "<@" + targetId + ">";
    const log = async (what: string) => {
      container.logger.info("[adm] " + message.author.id + " " + what + " para " + targetId);
      await noteAdmin(container, message.author.id, what.includes(targetId) ? what : what + " de " + who);
    };
    const done = async (text: string) => {
      await log(text);
      await message.reply(notice(text, COLORS.success));
    };

    switch (group.toLowerCase()) {
      case "ver": {
        const [bag, party] = await Promise.all([container.bag.get(targetId), container.game.party(targetId)]);
        const items = Object.entries(bag)
          .map(([name, quantity]) => container.emojis.item(name, "▫️") + " " + (container.gameData.item(name)?.displayName ?? name) + " ×" + quantity)
          .join(", ");
        const team = party.map((owned) => container.emojis.pokemon(owned.data.species) + " " + (owned.data.nickname ?? container.gameData.species(owned.data.species)?.displayName ?? "?") + " Nv. " + owned.data.level).join(", ");
        await message.reply(notice(["### 🛠️ " + who, "**Dinheiro:** " + money(trainer.money), "**Mochila:** " + (items || "vazia"), "**Equipe:** " + (team || "vazia")].join("\n").slice(0, 3900), COLORS.brand));
        return;
      }
      case "item":
      case "itens": {
        const { item, amount } = itemAndAmount(container, rest);
        if (!item || (action !== "dar" && action !== "tirar")) {
          await message.reply(errorNotice(item ? usage(prefix) : "Não achei esse item. Ex.: `" + prefix + "adm item dar @jogador poke ball 10`"));
          return;
        }
        const label = container.emojis.item(item.name, "🎒") + " **" + item.displayName + "**";
        if (action === "dar") {
          const quantity = amount === "tudo" ? 1 : Math.min(999, amount);
          const where = await giveBotItem(container, targetId, item.name, quantity);
          if (where === "full") {
            await message.reply(errorNotice("Não cabe " + label + " na mochila de " + who + " (bolso cheio ou passaria de 999)."));
            return;
          }
          await done("Dei " + quantity + "× " + label + " para " + who + botItemNote(where) + ".");
          return;
        }
        const have = (await container.bag.get(targetId))[item.name] ?? 0;
        const quantity = amount === "tudo" ? have : Math.min(have, amount);
        if (!quantity || !(await container.bag.take(targetId, item.name, quantity))) {
          await message.reply(errorNotice(who + " não tem " + label + "."));
          return;
        }
        await done("Tirei " + quantity + "× " + label + " de " + who + " (sobrou " + (have - quantity) + ").");
        return;
      }
      case "dinheiro":
      case "money": {
        // o ponto só vale separando os milhares (5.000): 1.5 não é 15
        const typed = rest[0]?.replace("₽", "") ?? "";
        const value = /^(\d+|\d{1,3}(\.\d{3})+)$/.test(typed) ? Number(typed.replaceAll(".", "")) : NaN;
        if (!Number.isInteger(value) || value < 0 || !["dar", "tirar", "definir"].includes(action ?? "")) {
          await message.reply(errorNotice("Uso: `" + prefix + "adm dinheiro dar|tirar|definir @jogador <valor>`"));
          return;
        }
        const next = action === "dar" ? trainer.money + value : action === "tirar" ? trainer.money - value : value;
        await container.trainers.setMoney(targetId, next);
        const now = (await container.trainers.find(targetId))?.money ?? 0;
        await done("Dinheiro de " + who + ": " + money(trainer.money) + " → " + money(now) + ".");
        return;
      }
      case "pokemon":
      case "pokémon": {
        if (action === "ver" || action === "tirar" || action === "devolver") {
          const number = Number(rest[0] ?? (action === "ver" ? 1 : NaN));
          const result = action === "ver" ? await listPokemon(container, targetId, number, prefix) : action === "tirar" ? await takePokemon(container, targetId, number, message.author.id, prefix) : await givePokemonBack(container, targetId, number, prefix);
          if (result.ok && action !== "ver") await log("pokemon " + action + " " + number);
          await message.reply(result.ok ? notice(result.text, COLORS.success) : errorNotice(result.text));
          return;
        }
        const shiny = rest.at(-1)?.toLowerCase() === "shiny";
        const words = shiny ? rest.slice(0, -1) : rest;
        const levelText = words.length > 1 ? Number(words.at(-1)) : NaN;
        const level = Number.isInteger(levelText) ? levelText : 5;
        const species = container.gameData.species((Number.isInteger(levelText) ? words.slice(0, -1) : words).join("-").toLowerCase());
        if (action !== "dar" || !species || level < 1 || level > MAX_LEVEL) {
          await message.reply(errorNotice("Uso: `" + prefix + "adm pokemon dar @jogador <espécie> [nível 1-" + MAX_LEVEL + "] [shiny]`"));
          return;
        }
        const pokemon = createPokemon(container.gameData, {
          species: species.dex,
          level,
          versionGroup: gameOf(trainer.userId),
          otId: container.game.otId(trainer),
          shiny: shiny || "roll",
          ball: "poke-ball",
          metLocation: "Presente",
          heldItem: null,
        });
        // GiveMonToPlayer: equipe e as 14 caixas cheias, não há onde pôr
        if (!(await container.game.roomFor(targetId))) {
          await message.reply(errorNotice("A equipe e as 14 caixas do PC de " + who + " estão cheias."));
          return;
        }
        const { location } = await container.game.addPokemon(targetId, pokemon, message.guildId);
        await done("Dei " + container.emojis.pokemon(species.dex) + " **" + species.displayName + "** Nv. " + level + (pokemon.shiny ? " ✨" : "") + " para " + who + (location === "pc" ? " (foi para o PC)." : "."));
        return;
      }
      case "curar": {
        const healed = await container.game.healParty(targetId);
        await done("Curei os " + healed + " Pokémon da equipe de " + who + ".");
        return;
      }
      default:
        await message.reply(notice(usage(prefix), COLORS.brand));
    }
  },
});
