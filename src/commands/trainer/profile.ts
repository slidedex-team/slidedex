import { gameOf } from "../../db/saves.js";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags, type MessageActionRowComponentBuilder } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { slashCommand } from "../../core/slash/build.js";
import { optionText } from "../../core/slash/options.js";
import { defineSlash } from "../../core/slash/types.js";
import { playerChoices } from "../slashChoices.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import type { Container } from "../../core/container.js";
import type { TrainerRow } from "../../db/schema.js";
import { formatClock, gameTime } from "../../domain/clock.js";
import { GENDER_LABELS, trainerGender } from "../../modules/registration/flow.js";
import { emeraldStars } from "../../modules/campaign/emerald/townsfolk.js";
import { hasAllHoennMons, hasAllKantoMons, hasAllMons, renderTrainerCard, trainerCardStars } from "../../modules/trainer-card-render/index.js";
import { attachment, COLORS, errorNotice, gallery, separator, text, v2, type V2Payload, ephemeral } from "../../modules/ui/v2.js";
import { withTabs } from "../../modules/ui/hub.js";
import { kantoCount, nationalCount, pokedexFlags } from "../../modules/pokedex/dex.js";
import { achievement, achievementEmoji } from "../../modules/missions/rules.js";
import { profileOf, UNOWN_OFFSET } from "../../modules/campaign/script.js";
import { UNOWN_FORMS } from "../../domain/personality.js";
import { lookSuffix } from "../../modules/look/catalog.js";
import { EGG_ICON } from "../../modules/trainers/presentParty.js";
import type { CampaignState } from "../../modules/campaign/state.js";
import type { TrainerCardBack, TrainerCardInput } from "../../modules/trainer-card-render/card.js";

const SPECIES_EGG = 412;

type Side = "front" | "back";

/**
 * O Cartão de Treinador. link: o cartão visto pela Union Room (Script_ShowLinkTrainerCard, ShowTrainerCardInLink), com
 * a frase do perfil do Easy Chat no lugar das insígnias (front_link.bin).
 */
export async function trainerCardInput(container: Container, trainer: TrainerRow, name: string, guildId: string | null, side: Side, link = false): Promise<{ input: TrainerCardInput; caughtCount: number }> {
  const gender = trainerGender(trainer.gender);
  const versionGroup = gameOf(trainer.userId);
  const dexFlags = await pokedexFlags(container, trainer.userId);
  const caught = dexFlags.caught;
  const regional = new Set<number>();
  for (const species of caught) {
    const dex = container.gameData.species(species)?.pokedex.hoenn;
    if (dex) regional.add(dex);
  }
  // SetPlayerCardData: a estrela do Hall da Fama vem de FLAG_SYS_GAME_CLEAR (EnterHallOfFame)
  const campaign = (await container.campaigns?.get(trainer.userId))?.state;
  const hallOfFame = Boolean(campaign?.flags.includes("FLAG_SYS_GAME_CLEAR"));
  // GAME_STAT_FIRST_HOF_PLAY_TIME: o tempo de jogo da primeira entrada no Hall da Fama
  const firstMs = campaign?.vars.SLIDEDEX_STAT_FIRST_HOF_PLAY_MS;
  const debutMs = firstMs !== undefined ? Number(firstMs) : campaign?.hallOfFame?.[0]?.playMs;
  const debutSeconds = debutMs === undefined ? undefined : Math.min(999 * 3600 + 59 * 60 + 59, Math.floor(debutMs / 1000));
  const stars =
    versionGroup === "firered-leafgreen"
      ? trainerCardStars({ versionGroup, hallOfFame, pokedexComplete: hasAllKantoMons(caught), nationalDexComplete: hasAllMons(caught), berriesPicked: campaign?.minigames?.dodrio?.berriesPicked ?? 0, jumpsInRow: campaign?.minigames?.pokemonJump?.jumpsInRow ?? 0 })
      : trainerCardStars({ versionGroup, hallOfFame, pokedexComplete: hasAllHoennMons(regional), ...(campaign ? emeraldStars(campaign) : {}) });
  // Tempo de jogo: só o tempo jogando (pausas longas não contam); o limite do jogo é 999:59
  const minutes = Math.min(999 * 60 + 59, Math.max(0, Math.floor(trainer.playMs / 60_000)));
  const look = lookSuffix(gender === "female", campaign?.look);
  return {
    caughtCount: caught.size,
    input: {
      versionGroup,
      side,
      gender,
      name,
      trainerId: trainer.trainerId,
      money: trainer.money,
      // GetCaughtMonsCount (FireRed): a contagem nacional só com a National Dex
      // PrintPokedexOnCard: no FireRed a linha da Pokédex só aparece depois do FLAG_SYS_POKEDEX_GET
      pokedex: !campaign?.flags.includes("FLAG_SYS_POKEDEX_GET") ? null : dexFlags.national ? nationalCount(caught) : versionGroup === "emerald" ? regional.size : kantoCount(caught),
      playTime: { hours: Math.floor(minutes / 60), minutes: minutes % 60 },
      stars,
      badges: (await container.campaigns?.badges(trainer.userId)) ?? Array<boolean>(8).fill(false),
      // o mesmo personagem nas duas regiões, com o visual escolhido no site
      ...(look || versionGroup === "emerald" ? { trainerPic: "assets/trainer-card/firered-leafgreen/trainer-" + (gender === "female" ? "female" : "male") + ".png" + look } : {}),
      ...(link && campaign ? { link: { profile: profileOf(campaign) } } : {}),
      back: {
        ...(debutSeconds !== undefined ? { hallOfFameDebut: { hours: Math.floor(debutSeconds / 3600), minutes: Math.floor(debutSeconds / 60) % 60, seconds: debutSeconds % 60 } } : {}),
        // GAME_STAT_LINK_BATTLE_WINS e _LOSSES: as batalhas no Colosseum contra outros jogadores
        linkBattles: { wins: trainer.linkWins, losses: trainer.linkLosses },
        // GetCappedGameStat(…, 0xFFFF): trocas por cabo, Union Room e partidas de Berry Crush (o desenho corta em 0xFFFF)
        trades: Number(campaign?.vars.SLIDEDEX_STAT_POKEMON_TRADES ?? 0) || 0,
        ...(versionGroup === "firered-leafgreen" ? { unionRoom: Number(campaign?.vars.SLIDEDEX_STAT_UNION_ROOM ?? 0) || 0, berryCrush: Number(campaign?.vars.SLIDEDEX_STAT_BERRY_CRUSH ?? 0) || 0 } : { pokeblocks: Number(campaign?.vars.SLIDEDEX_STAT_POKEBLOCKS_WITH_FRIENDS ?? 0) || 0, contests: Number(campaign?.vars.SLIDEDEX_STAT_WON_LINK_CONTEST ?? 0) || 0 }),
        ...(versionGroup === "firered-leafgreen" && campaign ? photoAndStickers(container, campaign) : {}),
      },
    },
  };
}

export async function profileCard(container: Container, trainer: TrainerRow, name: string, guildId: string | null, side: Side, viewerId: string, link = false): Promise<V2Payload> {
  const gender = trainerGender(trainer.gender);
  const { input, caughtCount } = await trainerCardInput(container, trainer, name, guildId, side, link);
  const png = await renderTrainerCard(input, { scale: 3 }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o Cartão de Treinador", error);
    return undefined;
  });
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const files = [];
  const title = achievement(trainer.title);
  if (title) card.addTextDisplayComponents(text("### " + achievementEmoji(container.emojis, title) + " " + title.title));
  if (png) {
    const image = attachment(png, "cartao.png");
    files.push(image.file);
    card.addMediaGalleryComponents(gallery({ url: image.url, description: "Cartão de Treinador de " + name }));
  } else {
    card.addTextDisplayComponents(
      text(
        "## Cartão de Treinador",
        "**" + name + "** · " + GENDER_LABELS[gender] + " · ID Nº **" + String(trainer.trainerId).padStart(5, "0") + "**",
        "💰 Dinheiro: **₽" + trainer.money.toLocaleString("pt-BR") + "**",
        "📕 Pokédex: **" + caughtCount + "**",
      ),
    );
  }
  const clock =
    trainer.clockOffset != null ? "🕒 Relógio do jogo: **" + formatClock(gameTime(trainer.clockOffset)) + "**" : "🕒 Relógio ainda não acertado.";
  const started = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" }).format(trainer.createdAt);
  card.addSeparatorComponents(separator()).addTextDisplayComponents(text("-# " + clock + " · começou a jornada em " + started + "."));
  const flip = new ButtonBuilder()
    .setCustomId(customId("tcard", trainer.userId, side === "front" ? "back" : "front", ...(link ? ["link"] : [])))
    .setLabel(side === "front" ? "Ver o verso" : "Ver a frente")
    .setEmoji("🔄")
    .setStyle(ButtonStyle.Secondary);
  card.addActionRowComponents(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(flip));
  return v2(card, files);
}

const ICON_TINTS = ["normal", "black", "pink", "sepia"] as const;

/**
 * TrainerCard_GenerateCardForLinkPlayer (trainer_card.c:895-905): os adesivos do Sticker Man (VAR_HOF_BRAG_STATE,
 * VAR_EGG_BRAG_STATE e VAR_LINK_WIN_BRAG_STATE) e a foto do Game Corner (VAR_TRAINER_CARD_MON_ICON_1..6 e o tom).
 */
function photoAndStickers(container: Container, campaign: CampaignState): Pick<TrainerCardBack, "stickers" | "icons" | "iconTint"> {
  const vars = campaign.vars;
  const level = (name: string) => Math.max(0, Math.min(4, Number(vars[name] ?? 0) || 0));
  const icons = [1, 2, 3, 4, 5, 6].map((slot) => {
    const dex = Number(vars["VAR_TRAINER_CARD_MON_ICON_" + slot] ?? 0) || 0;
    if (!dex) return null;
    if (dex === SPECIES_EGG) return EGG_ICON;
    // MailSpeciesToIconSpecies (pokemon_icon.c:1088): UNOWN_OFFSET + a letra vira o ícone dessa forma do Unown
    const letter = dex - UNOWN_OFFSET;
    const form = letter > 0 && letter < UNOWN_FORMS.length ? UNOWN_FORMS[letter] : undefined;
    const ref = letter >= 0 && letter < UNOWN_FORMS.length ? (form ? container.sprites.find("201", form) : undefined) ?? container.sprites.find("201") : container.sprites.find(String(dex));
    return ref ? (container.sprites.iconPath(ref) ?? null) : null;
  });
  return {
    stickers: [level("VAR_HOF_BRAG_STATE"), level("VAR_EGG_BRAG_STATE"), level("VAR_LINK_WIN_BRAG_STATE")],
    ...(icons.some(Boolean) ? { icons, iconTint: ICON_TINTS[Number(vars.VAR_TRAINER_CARD_MON_ICON_TINT_IDX ?? 0)] ?? "normal" } : {}),
  };
}

export const trainerCardButton = defineButton({
  prefix: "tcard",
  async execute(interaction, [userId, side, link], container) {
    if (!interaction.isButton() || !userId) return;
    const trainer = await container.trainers.find(userId);
    if (!trainer) {
      await interaction.reply(ephemeral(errorNotice("Esse treinador não existe mais.")));
      return;
    }
    const user = await interaction.client.users.fetch(userId).catch(() => undefined);
    const name = user?.username ?? "?";
    const card = await profileCard(container, trainer, name, interaction.guildId, side === "back" ? "back" : "front", interaction.user.id, link === "link");
    // o próprio cartão fica com as abas do Treinador; o de outra pessoa (ou o da Union Room) não
    const payload = link !== "link" && interaction.user.id === userId ? withTabs(card, userId, "perfil") : card;
    await interaction.update({ ...payload, attachments: [] });
  },
});

export default defineCommand({
  name: "perfil",
  description: "Mostra o seu Cartão de Treinador (ou o de outra pessoa).",
  aliases: ["treinador", "trainer", "card"],
  usage: "[@usuário]",
  slash: defineSlash({
    data: slashCommand("perfil", "Mostra o seu Cartão de Treinador ou o de outro jogador").addStringOption((option) =>
      option.setName("jogador").setDescription("O treinador (escolha da lista); vazio mostra o seu").setAutocomplete(true).setMaxLength(100),
    ),
    args: (options) => {
      const picked = optionText(options, "jogador");
      if (!picked) return [];
      return [/^\d{17,20}$/.test(picked) ? "<@" + picked + ">" : picked];
    },
    defer: true,
    autocomplete: (focus, { guild, container }) => playerChoices(container, guild, focus.value),
  }),
  async execute({ message, args, prefix, container, interaction }) {
    // no /perfil, um nome digitado sem escolher da lista não vira o próprio cartão
    if (interaction && args.length && !message.mentions.users.size) {
      await message.reply(errorNotice("Não achei esse jogador. Escolha um treinador da lista do /perfil."));
      return;
    }
    const user = message.mentions.users.first() ?? message.author;
    const own = user.id === message.author.id;
    const trainer = await container.trainers.find(user.id);
    if (!trainer) {
      await message.reply(errorNotice(own ? "Você ainda não começou! Use \`" + prefix + "cadastro\`." : "<@" + user.id + "> ainda não tem cadastro."));
      return;
    }
    const name = user.username;
    const card = await profileCard(container, trainer, name, message.guildId, "front", message.author.id);
    await message.reply(own ? withTabs(card, message.author.id, "perfil") : card);
  },
});
