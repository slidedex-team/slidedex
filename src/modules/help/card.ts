import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import type { CampaignState } from "../campaign/state.js";
import { kantoCount, pokedexFlags } from "../pokedex/dex.js";
import { attachment, COLORS, componentEmoji, ephemeral, errorNotice, gallery, noticeCard, text, v2, type V2Payload } from "../ui/v2.js";
import { BOT_HELP, BOT_HELP_TOPIC, type BotHelpGroup } from "./bot.js";
import { helpItems, helpTopics, progressOf, type HelpContext, type HelpProgress } from "./context.js";
import { helpSystem, helpText, type HelpTopic } from "./data.js";
import { renderHelpScreen, type HelpScreen } from "./render.js";
import { clip } from "../../shared/text.js";

export const HELP_PREFIX = "ajd";
const PAGE = 25;

/** Os contextos que o "Ajuda de:" oferece (o atual entra mesmo fora da lista). */
export const HELP_CONTEXTS: { id: HelpContext; label: string; emoji: string }[] = [
  { id: "OVERWORLD", label: "Campo (rotas e cidades)", emoji: "🌳" },
  { id: "DUNGEON", label: "Cavernas e florestas", emoji: "🪨" },
  { id: "SURFING", label: "Surfando", emoji: "🌊" },
  { id: "INDOORS", label: "Dentro de construções", emoji: "🏠" },
  { id: "PLAYERS_HOUSE", label: "Sua casa", emoji: "🛏️" },
  { id: "OAKS_LAB", label: "Laboratório do Prof. Oak", emoji: "🔬" },
  { id: "POKECENTER", label: "Centro Pokémon", emoji: "🏥" },
  { id: "MART", label: "Poké Mart", emoji: "🛒" },
  { id: "GYM", label: "Ginásio", emoji: "🏟️" },
  { id: "WILD_BATTLE", label: "Batalha contra Pokémon selvagem", emoji: "🌿" },
  { id: "TRAINER_BATTLE_SINGLE", label: "Batalha contra Treinador", emoji: "⚔️" },
  { id: "TRAINER_BATTLE_DOUBLE", label: "Batalha dupla", emoji: "⚔️" },
  { id: "SAFARI_BATTLE", label: "Batalha na Safari Zone", emoji: "🎯" },
  { id: "PARTY_MENU", label: "Equipe", emoji: "🔄" },
  { id: "POKEMON_INFO", label: "Resumo: informações", emoji: "📋" },
  { id: "POKEMON_SKILLS", label: "Resumo: atributos", emoji: "📊" },
  { id: "POKEMON_MOVES", label: "Resumo: golpes", emoji: "💥" },
  { id: "BAG", label: "Mochila", emoji: "🎒" },
  { id: "POKEDEX", label: "Pokédex", emoji: "📕" },
  { id: "TRAINER_CARD_FRONT", label: "Cartão de Treinador", emoji: "🪪" },
  { id: "OPTIONS", label: "Opções", emoji: "⚙️" },
  { id: "PC", label: "PC do Centro Pokémon", emoji: "💻" },
  { id: "BEDROOM_PC", label: "PC do seu quarto", emoji: "🖥️" },
];

export type HelpTopicKey = HelpTopic | "bot";

export interface HelpView {
  context: HelpContext;
  topic?: HelpTopicKey;
  page?: number;
  item?: string;
  /** Help_Text_Greetings: a primeira vez (FLAG_SYS_SAW_HELP_SYSTEM_INTRO). */
  greeting?: boolean;
}

function botGroup(context: HelpContext): BotHelpGroup {
  if (context.endsWith("_BATTLE") || context.startsWith("TRAINER_BATTLE")) return "battle";
  if (["PARTY_MENU", "POKEMON_INFO", "POKEMON_SKILLS", "POKEMON_MOVES", "BAG", "POKEDEX", "TRAINER_CARD_FRONT", "TRAINER_CARD_BACK", "OPTIONS", "SAVE", "PC", "BEDROOM_PC", "BILLS_PC", "PLAYERS_PC_ITEMS", "PLAYERS_PC_MAILBOX", "PC_MISC", "BEDROOM_PC_ITEMS", "BEDROOM_PC_MAILBOX"].includes(context)) return "menu";
  return "field";
}

interface Entry {
  id: string;
  title: string;
  body: string;
}

/** {PLAYER} e {STR_VAR_1} (o PC do Bill ou o "de alguém", FLAG_SYS_NOT_SOMEONES_PC) como o HelpSystemRenderText; {P} é o prefixo. */
function fill(raw: string, names: { player: string; bill: boolean; prefix: string }): string {
  return raw
    .replace(/\{PLAYER\}/g, names.player)
    .replace(/\{STR_VAR_1\}/g, names.bill ? "PC DO BILL" : "PC DE ALGUÉM")
    .replace(/\{P\}/g, names.prefix);
}

/** O texto da imagem no Discord: os símbolos viram os parecidos do Unicode. */
function discord(raw: string): string {
  return raw
    .replace(/\{CIRCLE_(\d)\}/g, (_, n: string) => String.fromCodePoint(0x245f + Number(n)))
    .replace(/\{CIRCLE_DOT\}/g, "◎")
    .replace(/\{TRIANGLE\}/g, "△")
    .replace(/\{BIG_MULT_X\}/g, "✕")
    .replace(/\{PLUS\}/g, "✚")
    .split("\n")
    .map((line) => line.trim())
    .join("\n");
}

function topicTitle(topic: HelpTopicKey): string {
  return topic === "bot" ? BOT_HELP_TOPIC.title : helpText(helpSystem().data.topics[topic].title);
}

function topicDescription(topic: HelpTopicKey): string {
  return topic === "bot" ? BOT_HELP_TOPIC.description : helpText(helpSystem().data.topics[topic].description);
}

/** Os itens do tópico neste contexto, já com o progresso do jogador. */
export function topicEntries(context: HelpContext, topic: HelpTopicKey, progress: HelpProgress): Entry[] {
  if (topic === "bot") return BOT_HELP.filter((item) => item.groups.includes(botGroup(context)));
  const items = helpSystem().data.items[topic];
  return helpItems(context, topic, progress).map((id) => ({ id, title: helpText(items[id]!.title), body: helpText(items[id]!.body) }));
}

export function contextTopics(context: HelpContext, progress: HelpProgress): HelpTopicKey[] {
  return [...helpTopics(context, progress), "bot"];
}

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId(HELP_PREFIX, userId, ...args)).setLabel(label).setStyle(style);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...components: (ButtonBuilder | StringSelectMenuBuilder)[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

/** O botão "❓ Ajuda" das outras telas (batalha, Poké Mart, PC): abre a AJUDA daquele contexto numa mensagem só sua. */
export function helpOpenButton(userId: string, context: HelpContext): ButtonBuilder {
  return button(userId, "Ajuda", ["o", context], ButtonStyle.Secondary, "❓");
}

async function progressFor(container: Container, userId: string, state: CampaignState | undefined): Promise<HelpProgress> {
  const bag = await container.bag.get(userId).catch(() => ({}) as Record<string, number>);
  const caught = await pokedexFlags(container, userId).then((flags) => kantoCount(flags.caught)).catch(() => 0);
  return progressOf(state, bag, caught);
}

/**
 * A AJUDA (help_system.c): o menu de tópicos do contexto, a lista de perguntas do tópico e a resposta, cada uma na tela do
 * jogo; no Discord, os selects escolhem o contexto, o tópico e a pergunta, e Voltar/Fechar fazem o papel do B.
 */
export async function helpCard(container: Container, userId: string, playerName: string, view: HelpView): Promise<V2Payload> {
  const state = (await container.campaigns?.get(userId).catch(() => undefined))?.state;
  const progress = await progressFor(container, userId, state);
  const names = { player: playerName, bill: progress.flags.has("FLAG_SYS_NOT_SOMEONES_PC"), prefix: container.config?.discord.prefix ?? "." };
  const context = view.context;
  const contextLabel = HELP_CONTEXTS.find((entry) => entry.id === context)?.label ?? "Ajuda";
  const topics = contextTopics(context, progress);
  const topic = view.topic && topics.includes(view.topic) ? view.topic : undefined;
  const entries = topic ? topicEntries(context, topic, progress) : [];
  const pages = Math.max(1, Math.ceil(entries.length / PAGE));
  const page = Math.max(0, Math.min(pages - 1, Math.trunc(view.page ?? 0) || 0));
  const entry = view.item ? entries.find((candidate) => candidate.id === view.item) : undefined;

  let screen: HelpScreen;
  const body: string[] = [];
  if (view.greeting) {
    const greeting = fill(helpText(helpSystem().data.greeting), names);
    screen = { mode: "greeting", text: greeting };
    body.push(discord(greeting));
  } else if (entry && topic) {
    const title = fill(entry.title, names);
    const answer = fill(entry.body, names);
    screen = { mode: "answer", title, body: answer };
    body.push("**" + discord(title) + "**", discord(answer));
  } else if (topic) {
    const cursor = page * PAGE;
    screen = { mode: "list", title: topicTitle(topic), items: entries.map((item) => fill(item.title, names)), cursor };
    body.push("**" + topicTitle(topic) + "**", "-# " + discord(topicDescription(topic)).replace(/\n/g, " "));
  } else {
    screen = { mode: "topics", items: topics.map(topicTitle), cursor: 0, description: topicDescription(topics[0]!) };
    body.push(...topics.map((key) => "**" + topicTitle(key) + "**\n-# " + discord(topicDescription(key)).replace(/\n/g, " ")));
  }

  const image = attachment(await renderHelpScreen(screen), "ajuda.png");
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.neutral)
    .addTextDisplayComponents(text("### ❓ Ajuda · " + contextLabel))
    .addMediaGalleryComponents(gallery({ url: image.url, description: "Ajuda" }))
    .addTextDisplayComponents(text(...body));

  if (view.greeting) {
    card.addActionRowComponents(row(button(userId, "Continuar", ["b", context], ButtonStyle.Primary, "▶️"), button(userId, "Fechar", ["x"], ButtonStyle.Secondary, "✖️")));
    return v2(card, [image.file]);
  }
  const listed = HELP_CONTEXTS.some((option) => option.id === context) ? HELP_CONTEXTS : [{ id: context, label: contextLabel, emoji: "❓" }, ...HELP_CONTEXTS];
  card.addActionRowComponents(
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId(HELP_PREFIX, userId, "c"))
        .setPlaceholder("Ajuda de…")
        .addOptions(listed.slice(0, 25).map((option) => ({ label: "Ajuda de: " + option.label, value: option.id, emoji: componentEmoji(option.emoji)!, default: option.id === context }))),
    ),
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId(HELP_PREFIX, userId, "t", context))
        .setPlaceholder("Escolha um tópico")
        .addOptions(topics.map((key) => ({ label: topicTitle(key).slice(0, 100), value: key, description: clip(discord(topicDescription(key)).replace(/\n/g, " ")), default: key === topic }))),
    ),
  );
  if (topic && entries.length) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(HELP_PREFIX, userId, "i", context, topic, page))
          .setPlaceholder(pages > 1 ? "Escolha (" + (page + 1) + "/" + pages + ")" : "Escolha")
          .addOptions(entries.slice(page * PAGE, page * PAGE + PAGE).map((item) => ({ label: discord(fill(item.title, names)).slice(0, 100), value: item.id, default: item.id === entry?.id }))),
      ),
    );
  }
  const controls: ButtonBuilder[] = [];
  if (topic) controls.push(button(userId, "Voltar", entry ? ["b", context, topic, page] : ["b", context], ButtonStyle.Secondary, "↩️"));
  if (pages > 1) {
    controls.push(button(userId, "Anteriores", ["p", context, topic!, page - 1], ButtonStyle.Secondary, "◀️").setDisabled(page === 0));
    controls.push(button(userId, "Próximas", ["p", context, topic!, page + 1], ButtonStyle.Secondary, "▶️").setDisabled(page >= pages - 1));
  }
  controls.push(button(userId, "Fechar", ["x"], ButtonStyle.Secondary, "✖️"));
  card.addActionRowComponents(row(...controls));
  return v2(card, [image.file]);
}

const isContext = (value: string | undefined): value is HelpContext => Boolean(value && helpSystem().data.contexts["HELPCONTEXT_" + value]);
const isTopic = (value: string | undefined): value is HelpTopicKey => value === "bot" || Boolean(value && value in helpSystem().data.topics);

/**
 * ajd:<userId>:o:<contexto> (abre, numa mensagem só sua) | c (select do contexto) | t:<contexto> (select do tópico) |
 * i:<contexto>:<tópico>:<página> (select da pergunta) | p:<contexto>:<tópico>:<página> | b:<contexto>[:<tópico>:<página>] | x.
 */
export const helpButton = defineButton({
  prefix: HELP_PREFIX,
  async execute(interaction, [userId, action, first, second, third], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa ajuda não é sua. Abra a sua pelo Menu do jogo.")));
      return;
    }
    const name = interaction.user.username;
    if (action === "x") {
      await interaction.update({ ...noticeCard("❓ Ajuda fechada."), attachments: [] });
      return;
    }
    if (action === "o") {
      await interaction.reply(ephemeral(await helpCard(container, userId, name, { context: isContext(first) ? first : "OVERWORLD" })));
      return;
    }
    const value = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
    let view: HelpView;
    if (action === "c") view = { context: isContext(value) ? value : "OVERWORLD" };
    else {
      const context = isContext(first) ? first : "OVERWORLD";
      if (action === "t") view = { context, ...(isTopic(value) ? { topic: value } : {}) };
      else if (action === "i") view = { context, ...(isTopic(second) ? { topic: second } : {}), page: Number(third) || 0, ...(value ? { item: value } : {}) };
      else if (action === "p" || action === "b") view = { context, ...(isTopic(second) ? { topic: second, page: Number(third) || 0 } : {}) };
      else return;
    }
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await helpCard(container, userId, name, view)), attachments: [] });
  },
});
