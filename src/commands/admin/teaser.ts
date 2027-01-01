import { ChannelType, PermissionFlagsBits, type Guild, type GuildTextBasedChannel, type Role } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { noteAdmin } from "../../modules/ops/adminLog.js";
import { missingPermissions } from "../../modules/playerThreads/channels.js";
import { siteUrl } from "../../modules/ui/siteLink.js";
import { errorNotice, notice } from "../../modules/ui/v2.js";
import { announcementCard, announcementIn, COMMUNITY_ROLE, rememberAnnouncement } from "../../modules/waitlist/card.js";
import { LAUNCH_AT, waitlistTotal } from "../../modules/waitlist/waitlist.js";

/** O trailer que vai no anúncio (assets/trailer, fora do git: um vídeo novo sobe com outro nome). */
export const TRAILER = "/trailer/slidedex-trailer-cae25892.mp4";

/** Os canais com um envio em andamento: o comando repetido na pressa não manda dois. */
const sending = new Set<string>();

export type TeaserPlan = { channel: GuildTextBasedChannel; role: Role | undefined; known: string | undefined } | { error: string };

/** Confere se o teaser pode sair neste canal: o prazo, o canal, as permissões do bot e se ele já está lá (known: o link). */
export async function planTeaser(container: Container, guild: Guild, channelId: string, now = Date.now()): Promise<TeaserPlan> {
  if (!container.rooms) return { error: "A waitlist não está ligada neste bot." };
  if (now >= LAUNCH_AT) return { error: "O SlideDex já foi lançado: o teaser e a waitlist não valem mais." };
  const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  if (!channel) return { error: "Não achei esse canal neste servidor." };
  if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) return { error: "Escolha um canal de texto ou de anúncios." };
  const role = guild.roles.cache.get(COMMUNITY_ROLE);
  const missing = missingPermissions(channel, guild, "avisos");
  const me = guild.members.me;
  if (role && !role.mentionable && !(me && channel.permissionsFor(me).has(PermissionFlagsBits.MentionEveryone))) missing.push("Mencionar @everyone, @here e todos os cargos");
  if (missing.length) return { error: "Não mandei nada. Falta ao bot em <#" + channelId + ">: **" + missing.join("**, **") + "**." };
  const known = await announcementIn(container.rooms, channel);
  return { channel, role, known: known && linkTo(guild, channelId, known) };
}

const linkTo = (guild: Guild, channelId: string, messageId: string) => "https://discord.com/channels/" + guild.id + "/" + channelId + "/" + messageId;

/** Manda o teaser no canal do plano, e só nele. Devolve o link (undefined: outro envio nesse canal ainda está saindo). */
export async function sendTeaser(container: Container, guild: Guild, { channel, role }: Exclude<TeaserPlan, { error: string }>): Promise<string | undefined> {
  if (sending.has(channel.id)) return undefined;
  sending.add(channel.id);
  try {
    const rooms = container.rooms!;
    const card = announcementCard({ videoUrl: siteUrl(container, TRAILER), siteUrl: siteUrl(container, ""), total: await waitlistTotal(rooms), roleId: role?.id });
    container.quiet?.passOnce(channel.id);
    const sent = await channel.send({ ...card, allowedMentions: { parse: [], roles: role ? [role.id] : [] } });
    await rememberAnnouncement(rooms, { channelId: channel.id, messageId: sent.id });
    return linkTo(guild, channel.id, sent.id);
  } finally {
    sending.delete(channel.id);
  }
}

/** .teaser #canal: o dono do bot manda o anúncio do lançamento, só no canal mencionado. No servidor oficial ele menciona o cargo Comunidade e mais ninguém. */
export default defineCommand({
  name: "teaser",
  description: "Manda o anúncio do lançamento, com o trailer e o botão da waitlist, no canal mencionado.",
  usage: "teaser #canal",
  async execute({ message, args, prefix, container }) {
    const fail = (text: string) => message.reply(errorNotice(text));
    if (!container.permissions.isOwner(message.author.id)) return void (await fail("Só o dono do bot pode usar esse comando."));
    const id = /^<#(\d{17,20})>$/.exec(args[0] ?? "")?.[1];
    const again = args[1]?.toLowerCase() === "confirmar";
    if (!id || args.length > (again ? 2 : 1)) return void (await fail("Mencione um canal só: `" + prefix + "teaser #canal`."));
    if (sending.has(id)) return;
    const plan = await planTeaser(container, message.guild, id);
    if ("error" in plan) return void (await fail(plan.error));
    if (plan.known && !again) return void (await fail("O teaser já está em <#" + id + ">: " + plan.known + "\nPara mandar outro mesmo assim: `" + prefix + "teaser` <#" + id + "> `confirmar`."));
    const link = await sendTeaser(container, message.guild, plan);
    if (!link) return;
    await noteAdmin(container, message.author.id, "Mandei o teaser em <#" + id + ">: " + link);
    await message.reply(notice("Teaser enviado em <#" + id + ">" + (plan.role ? ", mencionando **" + plan.role.name + "**" : "") + ": " + link));
  },
});
