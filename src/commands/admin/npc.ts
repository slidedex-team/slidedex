import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { DEFAULT_REGION, REGIONS, type SpriteVersionGroup } from "../../domain/games.js";
import { battleCard, cardOptions, currentBattleView, expireIfIdle, scheduleStillSwap, withBattleLock } from "../../modules/battle/BattleService.js";
import { backgroundFor, findTrainers, pickTrainerVariant, startNpcBattle, trainerCatalog, trainerName, trainerTitle, trainerVersionGroup } from "../../modules/battle/npcBattle.js";
import type { TrainerData } from "../../domain/trainers/index.js";
import { battleRenderVersionGroup, renderBattleScene } from "../../modules/battle-render/index.js";
import { activeTeamBattle } from "../../modules/multibattle/MultiBattleService.js";
import { hpOf } from "../../modules/trainers/presentParty.js";
import { attachment, COLORS, errorNotice, gallery, notice, separator, text, v2, type V2Payload } from "../../modules/ui/v2.js";

const SPAWN_PREFIX = "npc-spawn";
/** Quanto tempo o treinador fica esperando alguém aceitar o desafio. */
const SPAWN_TTL_MS = 15 * 60_000;
/** Desafios já aceitos (id da mensagem): o primeiro clique leva, os outros recebem aviso. */
const claimed = new Set<string>();

const ephemeral = (payload: V2Payload) => ({ ...payload, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral }) as const;

async function spriteVersionGroup(container: Container, guildId: string | null): Promise<SpriteVersionGroup> {
  const settings = guildId ? await container.guildSettings.get(guildId) : undefined;
  return REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0];
}

/** O treinador parado no campo de batalha dele, esperando um desafiante. */
async function spawnCard(container: Container, spriteVg: SpriteVersionGroup, trainer: TrainerData, query: string): Promise<V2Payload> {
  const vg = trainerVersionGroup(spriteVg);
  const title = await trainerTitle(vg, trainer);
  const challenge = title + " quer batalhar!";
  const png = await renderBattleScene(
    {
      versionGroup: battleRenderVersionGroup(spriteVg),
      environment: backgroundFor(vg, trainer),
      player: null,
      foe: null,
      wild: false,
      healthboxes: { player: false, foe: false },
      foeTrainer: trainer.picFile ? { pic: trainer.picFile } : null,
      textbox: { mode: "message", text: challenge },
    },
    { scale: 3 },
  ).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar o desafio do treinador", error);
    return undefined;
  });
  const image = png ? attachment(png, "desafio.png") : undefined;
  const place = trainer.locations[0]?.name;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("## ⚔️ " + challenge, (place ? "-# 📍 " + place + " · " : "-# ") + trainer.party.length + " Pokémon" + (trainer.doubleBattle ? " · batalha dupla" : "")));
  if (image) card.addMediaGalleryComponents(gallery({ url: image.url, description: challenge }));
  card
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text("Quem clicar primeiro em **Batalhar** enfrenta o treinador."))
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder().setCustomId(customId(SPAWN_PREFIX, query).slice(0, 100)).setLabel("Batalhar").setEmoji("⚔️").setStyle(ButtonStyle.Danger),
      ),
    );
  return v2(card, image ? [image.file] : []);
}

function closedCard(title: string, message: string): V2Payload {
  return v2(new ContainerBuilder().setAccentColor(COLORS.neutral).addTextDisplayComponents(text("### ⚔️ " + title, message)));
}

/** Desafio aceito: quem clicou batalha contra o treinador (a batalha vai numa mensagem nova, como no spawn selvagem). */
export const npcSpawnButton = defineButton({
  prefix: SPAWN_PREFIX,
  async execute(interaction, args, container) {
    const userId = interaction.user.id;
    const prefix = container.config.discord.prefix;
    const query = args.join(":");
    const spriteVg = await spriteVersionGroup(container, interaction.guildId);
    const vg = trainerVersionGroup(spriteVg);
    const found = await findTrainers(vg, query);
    if (!found.length) {
      await interaction.reply(ephemeral(errorNotice("Esse treinador não existe nesta região.")));
      return;
    }
    const title = await trainerTitle(vg, found[0]!);
    if (Date.now() - interaction.message.createdTimestamp > SPAWN_TTL_MS && !claimed.has(interaction.message.id)) {
      claimed.add(interaction.message.id);
      await interaction.update({ ...closedCard(title, "Ninguém aceitou o desafio a tempo e o treinador foi embora."), attachments: [] });
      return;
    }
    // o primeiro clique reserva o desafio na hora (antes de qualquer await) e devolve se não puder batalhar
    const messageId = interaction.message.id;
    if (claimed.has(messageId)) {
      await interaction.reply(ephemeral(errorNotice("Outra pessoa já aceitou esse desafio.")));
      return;
    }
    claimed.add(messageId);
    const refuse = async (reason: string) => {
      claimed.delete(messageId);
      await interaction.reply(ephemeral(errorNotice(reason)));
    };
    await withBattleLock(userId, async () => {
      if (!(await container.trainers.find(userId))) {
        await refuse("Você ainda não começou! Use `" + prefix + "cadastro`.");
        return;
      }
      await expireIfIdle(container, userId);
      if ((await container.battles.get(userId)) || (await activeTeamBattle(container, userId))) {
        await refuse("Você já está numa batalha. Use `" + prefix + "batalha` para voltar a ela.");
        return;
      }
      const party = await container.game.party(userId);
      if (!party.some((owned) => hpOf(container, owned.data).hp > 0)) {
        await refuse("Seus Pokémon não têm energia para lutar. Vá ao `" + prefix + "centro`.");
        return;
      }
      await interaction.deferUpdate();
      const trainer = await pickTrainerVariant(container, userId, found);
      const started = await startNpcBattle(container, {
        userId,
        playerName: interaction.user.username,
        guildId: interaction.guildId ?? "",
        channelId: interaction.channelId,
        versionGroup: spriteVg,
        trainer,
      });
      if ("error" in started) {
        claimed.delete(messageId);
        await interaction.followUp(ephemeral(errorNotice(started.error)));
        return;
      }
      await interaction.editReply({ ...closedCard(title, "<@" + userId + "> aceitou o desafio e está batalhando!"), attachments: [] });
      // a abertura vira GIF (pode levar alguns segundos): a batalha vai numa mensagem nova
      const { view, npc } = currentBattleView(container, started.row);
      const payload = await battleCard(container, userId, view, started.row.log, await cardOptions(container, userId, started.row.state, view, npc));
      const sent = await interaction.followUp({ ...payload, flags: MessageFlags.IsComponentsV2 });
      await container.battles.save({ ...started.row, messageId: sent.id });
      scheduleStillSwap(userId, payload, (still) => interaction.webhook.editMessage(sent.id, still));
    });
  },
});

export default defineCommand({
  name: "npc",
  description: "Chama um treinador do jogo para o canal: quem clicar primeiro em Batalhar enfrenta ele (só dono do bot).",
  usage: "<treinador> (nome ou TRAINER_*, ex.: brock, TRAINER_LEADER_ROXANNE)",
  async execute({ message, args, prefix, container }) {
    if (!container.permissions.isOwner(message.author.id)) {
      await message.reply(errorNotice("Só o dono do bot pode usar esse comando."));
      return;
    }
    const query = args.join(" ").trim();
    if (!query) {
      await message.reply(errorNotice("Use `" + prefix + "npc <treinador>`, ex.: `" + prefix + "npc brock`."));
      return;
    }
    const spriteVg = await spriteVersionGroup(container, message.guildId);
    const vg = trainerVersionGroup(spriteVg);
    const found = await findTrainers(vg, query);
    if (!found.length) {
      await message.reply(errorNotice("Nenhum treinador do " + (vg === "emerald" ? "Emerald" : "FireRed/LeafGreen") + " com esse nome."));
      return;
    }
    const catalog = await trainerCatalog();
    const names = new Set(found.map((trainer) => trainerName(vg, trainer).toLowerCase()));
    if (found.length > 1 && names.size > 1) {
      const list = found
        .slice(0, 12)
        .map((trainer) => "`" + trainer.id + "` " + catalog.className(vg, trainer) + " " + trainerName(vg, trainer) + (trainer.locations[0] ? " · " + trainer.locations[0].name : ""));
      await message.reply(notice("Achei " + found.length + " treinadores. Use o id:\n" + list.join("\n")));
      return;
    }
    // o botão guarda a busca: as variantes (ex.: o rival com o inicial de quem aceitar) são escolhidas no clique
    const key = found.length === 1 ? found[0]!.id : query;
    if (customId(SPAWN_PREFIX, key).length > 100) {
      await message.reply(errorNotice("Nome grande demais. Use o id do treinador (TRAINER_*)."));
      return;
    }
    const display = found.find((trainer) => !trainer.id.includes("_REMATCH")) ?? found[0]!;
    await message.channel.send(await spawnCard(container, spriteVg, display, key));
  },
});
