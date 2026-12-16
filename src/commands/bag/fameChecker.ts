import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { RIVAL_NAME } from "../../modules/battle/npcBattle.js";
import { FAME_CHECKER_ITEM, fameCheckerList, fameCheckerOf, fameCheckerPersons, hasFameCheckerFact, knowsEverything } from "../../modules/campaign/fameChecker.js";
import { hasFlag, trainerFlag } from "../../modules/campaign/script.js";
import { newGame, type CampaignState } from "../../modules/campaign/state.js";
import { loadWorld } from "../../modules/campaign/world.js";
import { renderFameChecker } from "../../modules/fame-checker-render/index.js";
import { bagCard } from "../../modules/trainers/presentBag.js";
import { attachment, COLORS, ephemeral, errorCard, errorNotice, gallery, text, v2, type V2Payload } from "../../modules/ui/v2.js";

export { FAME_CHECKER_ITEM };

export type FameCheckerView = { mode: "main" | "pick"; cursor: number } | { mode: "reading"; cursor: number; fact: number };

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string, disabled = false): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId("fc", userId, ...args)).setLabel(label).setStyle(style).setDisabled(disabled);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...components: (ButtonBuilder | StringSelectMenuBuilder)[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

/** {PLAYER}, {RIVAL}; \p vira parágrafo e \n, \l viram espaço (a caixa do jogo quebra a linha sozinha). */
function speech(raw: string, playerName: string): string[] {
  return raw
    .replace(/\{PLAYER\}/g, playerName)
    .replace(/\{RIVAL\}/g, RIVAL_NAME)
    .split("\\p")
    .map((part) => part.replace(/\\[nl]/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** A primeira caixa de um texto com quebras do jogo (\n e \l viram linha nova). */
function firstBox(raw: string, playerName: string): string {
  return (raw.split("\\p")[0] ?? "").replace(/\{PLAYER\}/g, playerName).replace(/\{RIVAL\}/g, RIVAL_NAME).replace(/\\[nl]/g, "\n");
}

/**
 * O Fame Checker (fame_checker.c) aberto pela mochila: a lista de quem você já conhece ou de quem ouviu falar, os 6 fatos
 * de cada um (o ícone de quem contou ou "?") e o modo de ver a pessoa (START), com a fala dela quando os 6 fatos estão
 * descobertos.
 */
export async function fameCheckerCard(container: Container, userId: string, playerName: string, view: FameCheckerView = { mode: "main", cursor: 0 }): Promise<V2Payload> {
  const state: CampaignState = (await container.campaigns.get(userId))?.state ?? newGame();
  const entries = fameCheckerOf(state);
  const persons = fameCheckerPersons();
  const list = fameCheckerList(state, hasFlag(state, trainerFlag("TRAINER_LEADER_GIOVANNI")));
  const cursor = Math.max(0, Math.min(list.length - 1, Math.trunc(view.cursor) || 0));
  const person = persons[list[cursor]!]!;
  const entry = entries[person.index]!;
  const known = person.facts.map((_, i) => hasFameCheckerFact(entry, i));
  const fact = view.mode === "reading" && known[view.fact] ? view.fact : undefined;
  const mode = view.mode === "reading" && fact === undefined ? "main" : view.mode;
  const colored = entry.pick === 2;
  const complete = knowsEverything(entry);

  let body: string;
  let message = "";
  if (mode === "pick") {
    if (!colored) body = "Você ainda não conheceu **" + person.name + "** pessoalmente, só ouviu falar. O retrato fica como sombra até vocês se encontrarem.";
    else if (complete) {
      const [head = "", ...rest] = person.quote.split("\\p");
      body = ["> " + firstBox(head, playerName).replace(/\n/g, "\n> "), ...speech(rest.join("\\p"), playerName).map((line) => "> " + line)].join("\n> \n");
      message = firstBox(person.quote, playerName);
    } else {
      body = "Descubra os 6 fatos sobre **" + person.name + "** para ler a mensagem deixada para você.";
      message = person.name;
    }
  } else if (fact !== undefined) {
    const chosen = person.facts[fact]!;
    body = "**" + speech(chosen.question, playerName).join(" ") + "**\n" + speech(chosen.text, playerName).map((line) => "> " + line).join("\n> \n") + "\n-# " + chosen.location + " · " + speech(chosen.object, playerName).join(" ");
    message = firstBox(chosen.question, playerName);
  } else {
    const count = known.filter(Boolean).length;
    body = count ? "**" + person.name + "**: " + count + " de 6 fatos descobertos. Escolha um fato para ler." : "**" + person.name + "**: nenhum fato descoberto ainda. Converse com as pessoas e leia placas e revistas pelo caminho.";
  }

  const image = attachment(
    await renderFameChecker(loadWorld(), {
      mode: fact !== undefined ? "reading" : mode === "pick" ? "pick" : "main",
      persons: list.map((index) => ({ key: persons[index]!.key, name: persons[index]!.name, silhouette: entries[index]!.pick !== 2 })),
      cursor,
      icons: person.facts.map((item, i) => (known[i] ? item.icon : null)),
      ...(fact !== undefined ? { fact, location: person.facts[fact]!.location, object: speech(person.facts[fact]!.object, playerName).join(" ") } : {}),
      message,
    }),
    "fame-checker.png",
  );
  const icon = container.emojis.item(FAME_CHECKER_ITEM, "📇");
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("### " + icon + " Fame Checker", body))
    .addMediaGalleryComponents(gallery({ url: image.url, description: "Fame Checker: " + person.name }));

  const knownFacts = known.flatMap((isKnown, i) => (isKnown ? [i] : []));
  if (fact !== undefined) {
    const at = knownFacts.indexOf(fact);
    card.addActionRowComponents(
      row(
        button(userId, "◀", ["f", cursor, knownFacts[at - 1] ?? fact, "prev"], ButtonStyle.Secondary, undefined, at <= 0),
        button(userId, "▶", ["f", cursor, knownFacts[at + 1] ?? fact, "next"], ButtonStyle.Secondary, undefined, at >= knownFacts.length - 1),
        button(userId, "Voltar", ["p", cursor, "main"], ButtonStyle.Primary, "↩️"),
        button(userId, "Fechar", ["off"], ButtonStyle.Secondary, "✖️"),
      ),
    );
  } else {
    card.addActionRowComponents(
      row(
        button(userId, "▲", ["p", cursor - 1, mode], ButtonStyle.Secondary, undefined, cursor === 0),
        button(userId, "▼", ["p", cursor + 1, mode], ButtonStyle.Secondary, undefined, cursor === list.length - 1),
        mode === "pick" ? button(userId, "Fatos", ["p", cursor, "main"], ButtonStyle.Primary, "📋") : button(userId, "Ver pessoa", ["p", cursor, "pick"], ButtonStyle.Primary, "👤"),
        // o "Cancelar" do fim da lista
        button(userId, "Cancelar", ["off"], ButtonStyle.Secondary, "✖️"),
      ),
    );
  }
  card.addActionRowComponents(
    row(
      new StringSelectMenuBuilder()
        .setCustomId(customId("fc", userId, "person", mode))
        .setPlaceholder("Escolha uma pessoa")
        .addOptions(list.slice(0, 25).map((index, i) => ({ label: persons[index]!.name, value: String(i), description: entries[index]!.pick === 2 ? knownCount(entries[index]!.facts) + " de 6 fatos" : "Ainda não se conheceram", default: i === cursor }))),
    ),
  );
  if (knownFacts.length && mode !== "pick") {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId("fc", userId, "fact", cursor))
          .setPlaceholder("Escolha um fato para ler")
          .addOptions(knownFacts.map((i) => ({ label: speech(person.facts[i]!.question, playerName).join(" ").slice(0, 100), value: String(i), description: (person.facts[i]!.location + " · " + speech(person.facts[i]!.object, playerName).join(" ")).slice(0, 100), default: i === fact }))),
      ),
    );
  }
  return v2(card, [image.file]);
}

function knownCount(bits: number): number {
  let count = 0;
  for (let i = 0; i < 6; i++) if (bits & (1 << i)) count++;
  return count;
}

/** fc:<userId>:p:<cursor>:<main|pick> | f:<cursor>:<fato> | person:<modo> (select) | fact:<cursor> (select) | off (volta para a mochila). */
export const fameCheckerButton = defineButton({
  prefix: "fc",
  async execute(interaction, [userId, action, first, second], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Esse Fame Checker não é seu.")));
      return;
    }
    if (!(await container.bag.get(userId))[FAME_CHECKER_ITEM]) {
      await interaction.update({ ...errorCard("Você não tem mais o Fame Checker."), attachments: [] });
      return;
    }
    if (action === "off") {
      await interaction.update({ ...(await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", "key-items")), attachments: [] });
      return;
    }
    await interaction.deferUpdate();
    const picked = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : undefined;
    const view: FameCheckerView =
      action === "person"
        ? { mode: first === "pick" ? "pick" : "main", cursor: picked ?? 0 }
        : action === "fact"
          ? { mode: "reading", cursor: Number(first) || 0, fact: picked ?? 0 }
          : action === "f"
            ? { mode: "reading", cursor: Number(first) || 0, fact: Number(second) || 0 }
            : { mode: second === "pick" ? "pick" : "main", cursor: Number(first) || 0 };
    await interaction.editReply({ ...(await fameCheckerCard(container, userId, interaction.user.username, view)), attachments: [] });
  },
});
