import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { advanceClock, clockOffsetFor, formatClock, gameTime, parseClock, START_CLOCK, type ClockTime } from "../../domain/clock.js";
import { inRegion, regionOf } from "../../db/saves.js";
import { REGIONS, type RegionId } from "../../domain/games.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import { renderWallClock, type ClockMode } from "../clock-render/index.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { attachment, COLORS, errorNotice, gallery, notice, text, v2, type V2Payload, ephemeral, noticeCard, errorCard } from "../ui/v2.js";
import { birchIntro, renderEmeraldBirchFarewell } from "../hoenn-render/birch.js";
import { renderGenderChoice, type TrainerGender } from "./render.js";

export const GENDER_LABELS: Record<TrainerGender, string> = { male: "Menino", female: "Menina" };

type ClockPurpose = "reg" | "set";
type ClockPhase = "adjust" | "confirm";

const STEPS: readonly [string, number][] = [
  ["−10 min", -10],
  ["−1 min", -1],
  ["+1 min", 1],
  ["+10 min", 10],
];

async function ownerOnly(interaction: ComponentInteraction, userId: string | undefined): Promise<boolean> {
  if (interaction.user.id === userId) return true;
  await interaction.reply(ephemeral(errorNotice("Isso não é seu. Use o comando você mesmo.")));
  return false;
}

function parseGender(value: string | undefined): TrainerGender | undefined {
  return value === "male" || value === "female" ? value : undefined;
}

export function trainerGender(value: string | null | undefined): TrainerGender {
  return value === "female" ? "female" : "male";
}

const minuteOf = (time: ClockTime) => time.hours * 60 + time.minutes;
const timeOf = (value: string | undefined): ClockTime => advanceClock({ hours: 0, minutes: 0 }, Number(value) || 0);

/** Passo 1: igual ao Prof. Oak/Birch, "você é menino ou menina?". */
export async function genderStep(container: Container, userId: string, name: string, region: RegionId): Promise<V2Payload> {
  const versionGroup = battleRenderVersionGroup(REGIONS[region].spritePriority[0]);
  const failed = (error: unknown) => {
    container.logger?.warn("Falha ao desenhar o cadastro", error);
    return undefined;
  };
  // Hoenn: a fala inteira do Birch, que toca uma vez e para na pergunta
  const opening = region === "hoenn" ? await birchIntro().catch(failed) : undefined;
  const png = opening ? undefined : await renderGenderChoice(versionGroup, "Agora me diga: você é\nmenino ou menina?").catch(failed);
  const image = opening ? attachment(opening.gif, "abertura.gif") : png ? attachment(png, "cadastro.png") : undefined;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text(`## Cadastro de treinador`, `Olá, **${name}**! Bem-vindo(a) ao mundo dos Pokémon. Seu nome de treinador é o seu nome aqui no Discord.`));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: "Menino ou menina?" }));
  card.addActionRowComponents(
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      new ButtonBuilder().setCustomId(customId("reg", userId, "male")).setLabel(GENDER_LABELS.male).setEmoji("♂️").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(customId("reg", userId, "female")).setLabel(GENDER_LABELS.female).setEmoji("♀️").setStyle(ButtonStyle.Danger),
    ),
  );
  return v2(card, image ? [image.file] : []);
}

async function clockImage(container: Container, time: ClockTime, gender: TrainerGender, mode: ClockMode) {
  const png = await renderWallClock({ ...time, gender, mode }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o relógio", error);
    return undefined;
  });
  return png ? attachment(png, "relogio.png") : undefined;
}

/** Task_SetClock_HandleInput / Task_SetClock_AskConfirm: acertar os ponteiros e confirmar "a hora está certa?". */
export async function clockCard(container: Container, userId: string, purpose: ClockPurpose, gender: TrainerGender, time: ClockTime, phase: ClockPhase): Promise<V2Payload> {
  const id = (action: string) => customId("clk", userId, purpose, gender, minuteOf(time), action);
  const image = await clockImage(container, time, gender, "start");
  const title = purpose === "reg" ? "## Cadastro de treinador" : "## Relógio";
  const body =
    phase === "adjust"
      ? `Acerte o relógio para a hora de agora: **${formatClock(time)}**\n-# Ajuste com os botões de hora e minuto, ou digite a hora.`
      : `**${formatClock(time)}**: essa é a hora certa?`;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(title, body));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: formatClock(time) }));
  const row = () => new ActionRowBuilder<MessageActionRowComponentBuilder>();
  const button = (label: string, action: string, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id(action)).setLabel(label).setStyle(style);
  if (phase === "adjust") {
    card.addActionRowComponents(
      row().addComponents(button("−1 h", "-60"), button("+1 h", "60"), button("Digitar hora", "type")),
      row().addComponents(...STEPS.map(([label, delta]) => button(label, String(delta)))),
      row().addComponents(button("Pronto", "ok", ButtonStyle.Success)),
    );
  } else {
    card.addActionRowComponents(row().addComponents(button("Sim", "yes", ButtonStyle.Success), button("Não", "no")));
  }
  return v2(card, image ? [image.file] : []);
}

/** CB2_ViewWallClock: o relógio da casa mostrando a hora do jogo. */
export async function viewClockCard(container: Container, userId: string, gender: TrainerGender, offset: number): Promise<V2Payload> {
  const time = gameTime(offset);
  const image = await clockImage(container, time, gender, "view");
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("## Relógio", `Agora são **${formatClock(time)}** no seu jogo.`));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: formatClock(time) }));
  return v2(card, image ? [image.file] : []);
}

export function adjustClockRow(userId: string, gender: TrainerGender, offset: number): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(customId("clk", userId, "set", gender, minuteOf(gameTime(offset)), "adjust")).setLabel("Acertar relógio").setEmoji("🕒").setStyle(ButtonStyle.Secondary),
  );
}

/** No Emerald o relógio se acerta no quarto (StartWallClock): até lá ele anda com a hora do save de Kanto. */
async function startHoenn(interaction: ComponentInteraction, container: Container, userId: string, gender: TrainerGender): Promise<void> {
  const clockOffset = (await inRegion("kanto", () => container.trainers.find(userId)))?.clockOffset ?? 0;
  await container.game.register(userId, { trainerId: cryptoRng.next32() & 0xffff, secretId: cryptoRng.next32() & 0xffff }, { gender, clockOffset });
  await interaction.deferUpdate();
  const farewell = await renderEmeraldBirchFarewell({ gender, name: interaction.user.username }, { sprites: container.sprites }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a despedida do Birch", error);
    return undefined;
  });
  const image = farewell ? attachment(farewell.gif, "abertura.gif") : undefined;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.success)
    .addTextDisplayComponents(text("Cadastro completo! **" + interaction.user.username + "** · " + GENDER_LABELS[gender] + ".\nUse `" + container.config.discord.prefix + "jogar` para começar: você está no caminhão da mudança, a caminho de Littleroot Town."));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: "O Prof. Birch se despede" }));
  await interaction.editReply({ ...v2(card, image ? [image.file] : []), attachments: [] });
}

export const registerGenderButton = defineButton({
  prefix: "reg",
  async execute(interaction, [userId, genderText], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    const gender = parseGender(genderText);
    if (!gender) return;
    if ((await container.trainers.find(userId!))?.clockOffset != null) {
      await interaction.reply(ephemeral(errorNotice("Você já está cadastrado(a).")));
      return;
    }
    if (regionOf(userId!) === "hoenn") return startHoenn(interaction, container, userId!, gender);
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await clockCard(container, userId!, "reg", gender, START_CLOCK, "adjust")), attachments: [] });
  },
});

async function finishClock(interaction: ComponentInteraction, container: Container, userId: string, purpose: ClockPurpose, gender: TrainerGender, time: ClockTime): Promise<void> {
  const clockOffset = clockOffsetFor(time);
  const trainer = await container.trainers.find(userId);
  if (purpose === "set") {
    await interaction.update({ ...errorCard("O relógio só pode ser acertado uma vez, no cadastro."), attachments: [] });
    return;
  }
  if (trainer) await container.trainers.setProfile(userId, { gender, clockOffset });
  else {
    await container.game.register(userId, { trainerId: cryptoRng.next32() & 0xffff, secretId: cryptoRng.next32() & 0xffff }, { gender, clockOffset });
    container.activity?.({ kind: "registered", userId, female: gender === "female" });
  }
  const prefix = container.config.discord.prefix;
  await interaction.update({
    ...noticeCard(
      `Cadastro completo! **${interaction.user.username}** · ${GENDER_LABELS[gender]} · relógio em **${formatClock(time)}**.\nUse \`${prefix}jogar\` para começar: você acorda no seu quarto em Pallet Town.`,
      COLORS.success,
    ),
    attachments: [],
  });
}

export const clockButton = defineButton({
  prefix: "clk",
  async execute(interaction, [userId, purposeText, genderText, minuteText, action], container) {
    if (!(await ownerOnly(interaction, userId))) return;
    const purpose: ClockPurpose = purposeText === "set" ? "set" : "reg";
    const gender = parseGender(genderText);
    if (!gender || !userId) return;
    if (purpose === "set") {
      await interaction.reply(ephemeral(errorNotice("O relógio só pode ser acertado uma vez, no cadastro.")));
      return;
    }
    if (purpose === "reg" && (await container.trainers.find(userId))?.clockOffset != null) {
      await interaction.reply(ephemeral(errorNotice("Você já está cadastrado(a).")));
      return;
    }
    const time = timeOf(minuteText);
    if (action === "type") {
      const input = new TextInputBuilder().setCustomId("time").setLabel("Que horas são? (ex.: 20:37)").setStyle(TextInputStyle.Short).setMinLength(1).setMaxLength(5).setRequired(true).setValue(formatClock(time));
      await interaction.showModal(
        new ModalBuilder()
          .setCustomId(customId("clk", userId, purpose, gender, minuteOf(time), "typed"))
          .setTitle("Acertar relógio")
          .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input)),
      );
      return;
    }
    if (action === "yes") return finishClock(interaction, container, userId, purpose, gender, time);
    const phase: ClockPhase = action === "ok" ? "confirm" : "adjust";
    const next = /^-?\d+$/.test(action ?? "") ? advanceClock(time, Number(action)) : time;
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await clockCard(container, userId, purpose, gender, next, phase)), attachments: [] });
  },
  async modal(interaction, [userId, purposeText, genderText], container) {
    const gender = parseGender(genderText);
    if (interaction.user.id !== userId || !gender || !interaction.isFromMessage()) return;
    const time = parseClock(interaction.fields.getTextInputValue("time"));
    if (!time) {
      await interaction.reply(ephemeral(errorNotice("Hora inválida. Use o formato 20:37 (0:00 a 23:59).")));
      return;
    }
    await interaction.deferUpdate();
    await interaction.editReply({ ...(await clockCard(container, userId, purposeText === "set" ? "set" : "reg", gender, time, "confirm")), attachments: [] });
  },
});
