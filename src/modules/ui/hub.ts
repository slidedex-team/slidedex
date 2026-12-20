import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, SectionBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { separator, text, type V2Payload } from "./v2.js";

/**
 * As abas: os comandos parecidos viram um lugar só, com uma fileira de abas embaixo do cartão. Cada comando de antes
 * continua abrindo direto na aba dele (o .temporada abre Servidor na aba Temporada), e trocar de aba é um clique, na
 * mesma mensagem.
 */
export const HUBS = {
  servidor: [
    { id: "ranking", label: "Ranking", emoji: "📊" },
    { id: "temporada", label: "Temporada", emoji: "🏆" },
    { id: "torneio", label: "Torneio", emoji: "⚔️" },
    { id: "eventos", label: "Eventos", emoji: "🎉" },
    { id: "conversa", label: "Conversa", emoji: "💬" },
  ],
  treinador: [
    { id: "perfil", label: "Cartão", emoji: "🪪" },
    { id: "agora", label: "Agora", emoji: "🧭" },
    { id: "missoes", label: "Missões", emoji: "📋" },
    { id: "conquistas", label: "Conquistas", emoji: "🏅" },
  ],
} as const;

export type HubId = keyof typeof HUBS;
export type HubTab = (typeof HUBS)[HubId][number]["id"];

export const HUB_PREFIX = "hub";
export const INFO_PREFIX = "info";

export function hubOf(tab: string): HubId | undefined {
  return (Object.keys(HUBS) as HubId[]).find((hub) => HUBS[hub].some((entry) => entry.id === tab));
}

/** A fileira de abas: a aberta em destaque; clicar troca o cartão na mesma mensagem. */
export function hubTabs(userId: string, tab: HubTab): ActionRowBuilder<MessageActionRowComponentBuilder> {
  const hub = hubOf(tab)!;
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    HUBS[hub].map((entry) =>
      new ButtonBuilder()
        .setCustomId([HUB_PREFIX, userId, entry.id].join(":"))
        .setLabel(entry.label)
        .setEmoji(entry.emoji)
        .setStyle(entry.id === tab ? ButtonStyle.Primary : ButtonStyle.Secondary),
    ),
  );
}

/** O cartão com as abas no fim (dentro do mesmo quadro, depois de uma linha). */
export function withTabs(payload: V2Payload, userId: string, tab: HubTab): V2Payload {
  const card = payload.components.find((component): component is ContainerBuilder => component instanceof ContainerBuilder);
  if (card) card.addSeparatorComponents(separator()).addActionRowComponents(hubTabs(userId, tab));
  else payload.components.push(hubTabs(userId, tab));
  return payload;
}

/**
 * O topo de todo cartão: o título, uma linha cinza de resumo e, quando a tela tem regras para explicar, o botão
 * Como funciona ao lado (abre só para quem clicou). Assim o cartão mostra só o que importa agora.
 */
export function heading(title: string, summary?: string | null, info?: string): SectionBuilder | ReturnType<typeof text> {
  const content = text("## " + title, summary ? "-# " + summary : null);
  if (!info) return content;
  return new SectionBuilder()
    .addTextDisplayComponents(content)
    .setButtonAccessory(new ButtonBuilder().setCustomId(INFO_PREFIX + ":" + info).setLabel("Como funciona").setEmoji("❓").setStyle(ButtonStyle.Secondary));
}

/** Põe o topo no cartão (texto ou seção com o botão). */
export function addHeading(card: ContainerBuilder, title: string, summary?: string | null, info?: string): ContainerBuilder {
  const top = heading(title, summary, info);
  return top instanceof SectionBuilder ? card.addSectionComponents(top) : card.addTextDisplayComponents(top);
}
