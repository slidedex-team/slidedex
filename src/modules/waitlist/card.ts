import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type Client, type GuildTextBasedChannel, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import type { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { COLORS, ephemeral, errorNotice, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { joinWaitlist, LAUNCH_AT, waitlistTotal } from "./waitlist.js";

const PREFIX = "waitlist";
/** O id do texto com o total, para trocar só ele na mensagem. */
const COUNT_ID = 777;
/** Muita gente entrando junto: as mensagens são editadas no máximo uma vez a cada 5 s. */
const REFRESH_MS = 5_000;

const LAUNCH = Math.floor(LAUNCH_AT / 1000);

const countText = (total: number) => "-# " + (total === 0 ? "Seja o primeiro treinador da waitlist." : total === 1 ? "**1** treinador na waitlist." : "**" + total.toLocaleString("pt-BR") + "** treinadores na waitlist.");

/** O cargo Comunidade do servidor oficial, que o anúncio menciona. */
export const COMMUNITY_ROLE = "748912692177272875";

/** O anúncio do lançamento, como um teaser: o trailer, a data, uma pista do que é e um presente que ninguém conta o que é. Com roleId, a menção ao cargo vem antes do cartão. */
export function announcementCard(options: { videoUrl: string; siteUrl: string; total: number; roleId?: string | undefined }): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addMediaGalleryComponents(gallery({ url: options.videoUrl, description: "Trailer do SlideDex" }))
    .addTextDisplayComponents(text("## 10 de janeiro", "O SlideDex é uma Kanto inteira escondida dentro do Discord. Dá pra andar por ela, e você não vai estar sozinho no mapa.", "Como funciona, a gente conta no dia."))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("### 🎁 Tem um presente guardado pra quem entrar na waitlist", "O que tem dentro, só abrindo quando o jogo começar."))
    .addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId(PREFIX, "entrar")).setLabel("Entrar na waitlist").setStyle(ButtonStyle.Success),
        new ButtonBuilder().setLabel("slidedex.site").setStyle(ButtonStyle.Link).setURL(options.siteUrl),
      ),
    )
    .addTextDisplayComponents(text(countText(options.total)).setId(COUNT_ID));
  return options.roleId ? v2([text("<@&" + options.roleId + ">"), card]) : v2(card);
}

type Json = Record<string, unknown>;

/** Os componentes da mensagem com o total novo. O vídeo continua sendo o anexo que já está nela. */
export function withTotal(components: unknown[], total: number): unknown[] {
  return components.map((component) => {
    const next: Json = { ...(component as Json) };
    if (next.type === 10 && next.id === COUNT_ID) next.content = countText(total);
    if (Array.isArray(next.components)) next.components = withTotal(next.components, total);
    if (Array.isArray(next.items))
      next.items = (next.items as { media: { url: string }; description?: string | null; spoiler?: boolean }[]).map((item) => {
        const url = new URL(item.media.url);
        const own = /(^|\.)discordapp\.(com|net)$/.test(url.hostname) && url.pathname.includes("/attachments/");
        return { ...item, media: { url: own ? "attachment://" + url.pathname.split("/").at(-1) : item.media.url } };
      });
    return next;
  });
}

/** Onde o anúncio está: as mensagens que mostram o total. */
interface Announcement {
  channelId: string;
  messageId: string;
}

const ANNOUNCEMENTS = "waitlist-anuncios";
const MAX_ANNOUNCEMENTS = 5;
const FOREVER = 100 * 365 * 86_400_000;

/** O anúncio que já está no canal (o id da mensagem), se ninguém apagou. */
export async function announcementIn(rooms: RoomRepository, channel: GuildTextBasedChannel): Promise<string | undefined> {
  const known = (await rooms.get<Announcement[]>("config", ANNOUNCEMENTS)) ?? [];
  for (const { messageId } of known.filter((entry) => entry.channelId === channel.id)) if (await channel.messages.fetch(messageId).catch(() => undefined)) return messageId;
  return undefined;
}

/** Guarda a mensagem do botão, para o total dela mudar também com quem entra pelo site. */
export async function rememberAnnouncement(rooms: RoomRepository, { channelId, messageId }: Announcement): Promise<void> {
  const known = (await rooms.get<Announcement[]>("config", ANNOUNCEMENTS)) ?? [];
  if (known.some((entry) => entry.messageId === messageId)) return;
  await rooms.save("config", ANNOUNCEMENTS, [...known, { channelId, messageId }].slice(-MAX_ANNOUNCEMENTS), Date.now() + FOREVER);
}

async function editTotal(client: Client, { channelId, messageId }: Announcement, total: number): Promise<void> {
  const channel = await client.channels.fetch(channelId);
  if (!channel?.isTextBased()) return;
  const message = await channel.messages.fetch({ message: messageId, force: true });
  await message.edit({ components: withTotal(message.components.map((component) => component.toJSON()), total) as never, allowedMentions: { parse: [], roles: [COMMUNITY_ROLE] } });
}

let pending: NodeJS.Timeout | undefined;
let lastEdit = 0;

/** Atualiza o total em todos os anúncios; quem entra perto um do outro, pelo botão ou pelo site, vira uma edição só. */
export function refreshAnnouncements(client: Client, container: Container): void {
  if (pending || !container.rooms) return;
  const { rooms, logger } = container;
  pending = setTimeout(() => {
    pending = undefined;
    lastEdit = Date.now();
    void (async () => {
      const [known, total] = await Promise.all([rooms.get<Announcement[]>("config", ANNOUNCEMENTS), waitlistTotal(rooms)]);
      for (const entry of known ?? []) await editTotal(client, entry, total).catch((error: unknown) => logger.warn("Não consegui atualizar o total da waitlist na mensagem " + entry.messageId, error));
    })().catch((error: unknown) => logger.warn("Não consegui contar a waitlist", error));
  }, Math.max(0, lastEdit + REFRESH_MS - Date.now()));
  pending.unref?.();
}

export const waitlistButton = defineButton({
  prefix: PREFIX,
  busy: false,
  anyone: true,
  async execute(interaction, _args, container) {
    const result = container.rooms ? await joinWaitlist(container, container.rooms, interaction.user) : { kind: "closed" as const };
    if (result.kind === "closed") {
      await interaction.reply(ephemeral(errorNotice("O SlideDex já foi lançado e a waitlist fechou. Use `" + container.config.discord.prefix + "cadastro` para começar a jogar.")));
      return;
    }
    if (Date.now() >= LAUNCH_AT) {
      const { prefix } = container.config.discord;
      const launched = new ContainerBuilder().setAccentColor(COLORS.success).addTextDisplayComponents(text("### 🎉 O SlideDex já foi lançado!", "Você entrou na waitlist, e o seu presente é um só. Se ainda não retirou, ele espera por você no PC do jogo, em qualquer Centro Pokémon.", "Use `" + prefix + "cadastro` para criar o seu treinador e `" + prefix + "jogar` para abrir o jogo."));
      await interaction.reply(ephemeral(v2(launched)));
      return;
    }
    const joined = result.kind === "joined";
    const card = new ContainerBuilder().setAccentColor(COLORS.success).addTextDisplayComponents(
      text(
        joined ? "### 🎉 Você está na waitlist!" : "### ✅ Você já está na waitlist",
        result.number !== undefined && "A sua inscrição é a **nº " + result.number + "**.",
        joined ? "🎁 Um presente foi guardado no seu nome. O que tem dentro, você descobre quando o jogo começar." : "🎁 O seu presente já foi guardado. É um só por pessoa.",
        "-# O lançamento é <t:" + LAUNCH + ":R>.",
      ),
    );
    await interaction.reply(ephemeral(v2(card)));
    if (container.rooms) await rememberAnnouncement(container.rooms, { channelId: interaction.channelId, messageId: interaction.message.id });
    refreshAnnouncements(interaction.client, container);
  },
});
