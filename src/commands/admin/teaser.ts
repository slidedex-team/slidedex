import { ChannelType, PermissionFlagsBits } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { missingPermissions } from "../../modules/playerThreads/channels.js";
import { siteUrl } from "../../modules/ui/siteLink.js";
import { errorNotice, notice } from "../../modules/ui/v2.js";
import { announcementCard, announcementIn, COMMUNITY_ROLE, rememberAnnouncement } from "../../modules/waitlist/card.js";
import { LAUNCH_AT, waitlistTotal } from "../../modules/waitlist/waitlist.js";

/** O trailer que vai no anúncio (assets/trailer, fora do git: um vídeo novo sobe com outro nome). */
export const TRAILER = "/trailer/slidedex-trailer-ce46f433.mp4";

/** Os canais com um envio em andamento: o comando repetido na pressa não manda dois. */
const sending = new Set<string>();

/** .teaser #canal: o dono do bot manda o anúncio do lançamento, só no canal mencionado. No servidor oficial ele menciona o cargo Comunidade e mais ninguém. */
export default defineCommand({
  name: "teaser",
  description: "Manda o anúncio do lançamento, com o trailer e o botão da waitlist, no canal mencionado.",
  usage: "teaser #canal",
  async execute({ message, args, prefix, container }) {
    const { rooms } = container;
    const fail = (text: string) => message.reply(errorNotice(text));
    if (!container.permissions.isOwner(message.author.id)) return void (await fail("Só o dono do bot pode usar esse comando."));
    if (!rooms) return void (await fail("A waitlist não está ligada neste bot."));
    if (Date.now() >= LAUNCH_AT) return void (await fail("O SlideDex já foi lançado: o teaser e a waitlist não valem mais."));
    const id = /^<#(\d{17,20})>$/.exec(args[0] ?? "")?.[1];
    const again = args[1]?.toLowerCase() === "confirmar";
    if (!id || args.length > (again ? 2 : 1)) return void (await fail("Mencione um canal só: `" + prefix + "teaser #canal`."));
    const channel = message.guild.channels.cache.get(id) ?? (await message.guild.channels.fetch(id).catch(() => null));
    if (!channel) return void (await fail("Não achei esse canal neste servidor."));
    if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) return void (await fail("Escolha um canal de texto ou de anúncios."));
    const role = message.guild.roles.cache.get(COMMUNITY_ROLE);
    const missing = missingPermissions(channel, message.guild, "avisos");
    const me = message.guild.members.me;
    if (role && !role.mentionable && !(me && channel.permissionsFor(me).has(PermissionFlagsBits.MentionEveryone))) missing.push("Mencionar @everyone, @here e todos os cargos");
    if (missing.length) return void (await fail("Não mandei nada. Falta ao bot em <#" + id + ">: **" + missing.join("**, **") + "**."));
    if (sending.has(id)) return;
    sending.add(id);
    try {
      const link = (messageId: string) => "https://discord.com/channels/" + message.guildId + "/" + id + "/" + messageId;
      const known = again ? undefined : await announcementIn(rooms, channel);
      if (known) return void (await fail("O teaser já está em <#" + id + ">: " + link(known) + "\nPara mandar outro mesmo assim: `" + prefix + "teaser` <#" + id + "> `confirmar`."));
      const card = announcementCard({ videoUrl: siteUrl(container, TRAILER), siteUrl: siteUrl(container, ""), total: await waitlistTotal(rooms), roleId: role?.id });
      container.quiet?.passOnce(id);
      const sent = await channel.send({ ...card, allowedMentions: { parse: [], roles: role ? [role.id] : [] } });
      await rememberAnnouncement(rooms, { channelId: id, messageId: sent.id });
      await message.reply(notice("Teaser enviado em <#" + id + ">" + (role ? ", mencionando **" + role.name + "**" : "") + ": " + link(sent.id)));
    } finally {
      sending.delete(id);
    }
  },
});
