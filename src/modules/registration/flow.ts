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
import { REGIONS } from "../../domain/games.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import { renderWallClock, type ClockMode } from "../clock-render/index.js";
import { cryptoRng } from "../../domain/pokemon/rng.js";
import { attachment, COLORS, errorNotice, gallery, notice, text, v2, type V2Payload, ephemeral, noticeCard, errorCard } from "../ui/v2.js";
import { renderGenderChoice, type TrainerGender } from "./render.js";
import { withCampaignLock } from "../campaign/lock.js";
import { pauseBlock } from "../ops/pause.js";
import { editionCard } from "../edition/card.js";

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

/** O personagem é um só: em Hoenn vale o que a pessoa criou em Kanto. */
const kantoTrainer = (container: Container, userId: string) => inRegion("kanto", () => container.trainers.find(userId));

/** O cadastro no save que vale agora: em Kanto, menino ou menina e depois o relógio; nas outras regiões, só o relógio. */
export async function registrationStep(container: Container, userId: string, name: string): Promise<V2Payload> {
  const paused = await pauseBlock(container, "cadastro", userId);
  if (paused) return errorCard(paused);
  if (regionOf(userId) === "kanto") return genderStep(container, userId, name);
  const hero = await kantoTrainer(container, userId);
  if (hero?.clockOffset == null) return errorCard(needsKanto(container.config.discord.prefix));
  return clockCard(container, userId, "reg", trainerGender(hero.gender), gameTime(hero.clockOffset), "adjust");
}

/** Quem ainda não criou o personagem em Kanto não começa em outra região. */
export const needsKanto = (prefix: string): string => "O seu personagem é o mesmo em todas as regiões. Crie o seu em Kanto primeiro: `" + prefix + "regiao kanto` e depois `" + prefix + "cadastro`.";

/** Passo 1: igual ao Prof. Oak, "você é menino ou menina?". */
async function genderStep(container: Container, userId: string, name: string): Promise<V2Payload> {
  const versionGroup = battleRenderVersionGroup(REGIONS.kanto.spritePriority[0]);
  const png = await renderGenderChoice(versionGroup, "Agora me diga: você é\nmenino ou menina?").catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o cadastro", error);
    return undefined;
  });
  const image = png ? attachment(png, "cadastro.png") : undefined;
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
  const title = regionOf(userId) !== "kanto" ? "## Começo em " + REGIONS[regionOf(userId)].label : purpose === "reg" ? "## Cadastro de treinador" : "## Relógio";
  const body =
    phase === "adjust"
      ? (regionOf(userId) !== "kanto" ? "O seu personagem é o mesmo de Kanto, com o mesmo visual. Só falta o relógio.\n" : "") + `Acerte o relógio para a hora de agora: **${formatClock(time)}**\n-# Ajuste com os botões de hora e minuto, ou digite a hora.`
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
    await interaction.deferUpdate();
    const kanto = regionOf(userId!) === "kanto";
    await interaction.editReply({ ...(kanto ? await clockCard(container, userId!, "reg", gender, START_CLOCK, "adjust") : await registrationStep(container, userId!, interaction.user.username)), attachments: [] });
  },
});

async function finishClock(interaction: ComponentInteraction, container: Container, userId: string, purpose: ClockPurpose, picked: TrainerGender, time: ClockTime): Promise<void> {
  const clockOffset = clockOffsetFor(time);
  const hoenn = regionOf(userId) === "hoenn";
  const trainer = await container.trainers.find(userId);
  // o Sim de outra mensagem de cadastro chegou antes, enquanto este esperava a vez
  if (purpose === "reg" && trainer?.clockOffset != null) {
    await interaction.reply(ephemeral(errorNotice("Você já está cadastrado(a).")));
    return;
  }
  if (purpose === "set") {
    await interaction.update({ ...errorCard("O relógio só pode ser acertado uma vez, no cadastro."), attachments: [] });
    return;
  }
  const paused = trainer ? undefined : await pauseBlock(container, "cadastro", userId);
  if (paused) {
    await interaction.update({ ...errorCard(paused), attachments: [] });
    return;
  }
  const hero = hoenn ? await kantoTrainer(container, userId) : undefined;
  if (hoenn && hero?.clockOffset == null) {
    await interaction.update({ ...errorCard(needsKanto(container.config.discord.prefix)), attachments: [] });
    return;
  }
  const gender = hero ? trainerGender(hero.gender) : picked;
  if (trainer) await container.trainers.setProfile(userId, { gender, clockOffset });
  else {
    await container.game.register(userId, { trainerId: cryptoRng.next32() & 0xffff, secretId: cryptoRng.next32() & 0xffff }, { gender, clockOffset });
    if (!hoenn) container.activity?.({ kind: "registered", userId, female: gender === "female" });
  }
  const intro = hoenn
    ? "**" + interaction.user.username + "** chegou a Hoenn! O seu personagem é o mesmo de Kanto, com o mesmo visual · relógio em **" + formatClock(time) + "**. Falta escolher a versão: depois você começa no caminhão da mudança, a caminho de Littleroot Town."
    : `Cadastro completo! **${interaction.user.username}** · ${GENDER_LABELS[gender]} · relógio em **${formatClock(time)}**. Falta escolher a versão: depois você acorda no seu quarto em Pallet Town.`;
  await interaction.deferUpdate();
  await interaction.editReply({ ...(await editionCard(container, userId, { intro })), attachments: [] });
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
    if (action === "yes") return withCampaignLock(userId, () => finishClock(interaction, container, userId, purpose, gender, time));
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
