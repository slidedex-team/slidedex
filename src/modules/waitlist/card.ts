import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type Message, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { COLORS, ephemeral, errorNotice, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { giftLines } from "../gifts/gifts.js";
import { joinWaitlist, LAUNCH_AT, WAITLIST_GIFT, waitlistTotal } from "./waitlist.js";

const PREFIX = "waitlist";
/** O id do texto com o total, para trocar só ele na mensagem. */
const COUNT_ID = 777;
/** Muita gente clicando junto: a mensagem é editada no máximo uma vez a cada 5 s. */
const REFRESH_MS = 5_000;

const LAUNCH = Math.floor(LAUNCH_AT / 1000);

const countText = (total: number) => "-# 👥 " + (total === 0 ? "Seja o primeiro treinador da waitlist." : total === 1 ? "**1** treinador na waitlist." : "**" + total.toLocaleString("pt-BR") + "** treinadores na waitlist.");

/** O anúncio do lançamento: o trailer, o que tem no jogo, o presente e o botão da waitlist. */
export function announcementCard(container: Pick<Container, "gameData" | "emojis">, options: { videoUrl: string; siteUrl: string; total: number }): V2Payload {
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(
      text("# " + container.emojis.item("poke-ball", "") + " O SlideDex chega dia 10 de janeiro", "O **Pokémon FireRed** inteiro dentro do Discord. Ande por Kanto, monte a sua equipe e viva a aventura com a galera do servidor, sem baixar nada."),
    )
    .addMediaGalleryComponents(gallery({ url: options.videoUrl, description: "Trailer do SlideDex" }))
    .addTextDisplayComponents(
      text(
        "### O que te espera",
        "🗺️ **Kanto de ponta a ponta:** os 8 ginásios, a Liga Pokémon e o Hall da Fama",
        "⚔️ **Batalhas e trocas** com os treinadores do servidor",
        "🌐 **O mapa no navegador:** escolha o destino e acompanhe a viagem pelo site",
        "🔥 **Raids, aparições e eventos** para jogar junto",
      ),
    )
    .addSeparatorComponents(separator({ large: true }))
    .addTextDisplayComponents(
      text("### 🎁 Entre na waitlist e comece com um presente", ...giftLines(container, WAITLIST_GIFT), "Fica tudo guardado no **PC do jogo**. Quando começar a jogar, abra o PC e retire."),
    )
    .addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId(PREFIX, "entrar")).setLabel("Entrar na waitlist").setStyle(ButtonStyle.Success).setEmoji("🎁"),
        new ButtonBuilder().setLabel("Conhecer o site").setStyle(ButtonStyle.Link).setURL(options.siteUrl),
      ),
    )
    .addTextDisplayComponents(text(countText(options.total)).setId(COUNT_ID))
    .addTextDisplayComponents(text("-# ⏰ O presente é de quem entrar antes do lançamento, <t:" + LAUNCH + ":R>."));
  return v2(card);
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

const pending = new Map<string, NodeJS.Timeout>();
const lastEdit = new Map<string, number>();

/** Atualiza o total na mensagem; os cliques perto um do outro viram uma edição só. */
function refreshTotal(message: Message, container: Container): void {
  if (pending.has(message.id)) return;
  const wait = Math.max(0, (lastEdit.get(message.id) ?? 0) + REFRESH_MS - Date.now());
  const timer = setTimeout(() => {
    pending.delete(message.id);
    lastEdit.set(message.id, Date.now());
    waitlistTotal(container.rooms!)
      .then((total) => message.edit({ components: withTotal(message.components.map((component) => component.toJSON()), total) as never, allowedMentions: { parse: [] } }))
      .catch((error: unknown) => container.logger.warn("Não consegui atualizar o total da waitlist", error));
  }, wait);
  timer.unref?.();
  pending.set(message.id, timer);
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
    const joined = result.kind === "joined";
    const card = new ContainerBuilder().setAccentColor(COLORS.success).addTextDisplayComponents(
      text(
        joined ? "### 🎉 Você está na waitlist!" : "### ✅ Você já está na waitlist",
        result.number !== undefined && "A sua inscrição é a **nº " + result.number + "**.",
        ...(joined ? ["Este presente já é seu:", ...giftLines(container, WAITLIST_GIFT)] : ["O seu presente é um só e já foi para o PC."]),
        "-# Para retirar, abra o PC do seu quarto ou de um Centro Pokémon no jogo. O lançamento é <t:" + LAUNCH + ":R>.",
      ),
    );
    await interaction.reply(ephemeral(v2(card)));
    if (joined) refreshTotal(interaction.message, container);
  },
});
