import { defineCommand } from "../../core/commands/types.js";
import { DEFAULT_REGION, REGIONS } from "../../domain/games.js";
import { battleCard, cardOptions, currentBattleView, expireIfIdle, scheduleStillSwap, withBattleLock } from "../../modules/battle/BattleService.js";
import { findTrainers, pickTrainerVariant, startNpcBattle, trainerCatalog, trainerName, trainerVersionGroup } from "../../modules/battle/npcBattle.js";
import { activeTeamBattle } from "../../modules/multibattle/MultiBattleService.js";
import { hpOf } from "../../modules/trainers/presentParty.js";
import { errorNotice, notice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "npc",
  description: "Começa uma batalha contra um treinador do jogo (teste, só dono do bot).",
  usage: "<treinador> (nome ou TRAINER_*, ex.: brock, TRAINER_LEADER_ROXANNE)",
  async execute({ message, args, prefix, container }) {
    if (!container.permissions.isOwner(message.author.id)) {
      await message.reply(errorNotice("Só o dono do bot pode usar esse comando."));
      return;
    }
    const query = args.join(" ").trim();
    if (!query) {
      await message.reply(errorNotice("Use \`" + prefix + "npc <treinador>\`, ex.: \`" + prefix + "npc brock\`."));
      return;
    }
    const userId = message.author.id;
    const settings = await container.guildSettings.get(message.guildId);
    const spriteVg = REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0];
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
        .map((trainer) => "\`" + trainer.id + "\` " + catalog.className(vg, trainer) + " " + trainerName(vg, trainer) + (trainer.locations[0] ? " · " + trainer.locations[0].name : ""));
      await message.reply(notice("Achei " + found.length + " treinadores. Use o id:\n" + list.join("\n")));
      return;
    }
    const trainer = await pickTrainerVariant(container, userId, found);
    await withBattleLock(userId, async () => {
      if (!(await container.trainers.find(userId))) {
        await message.reply(errorNotice("Você ainda não começou! Use \`" + prefix + "cadastro\`."));
        return;
      }
      await expireIfIdle(container, userId);
      if ((await container.battles.get(userId)) || (await activeTeamBattle(container, userId))) {
        await message.reply(errorNotice("Você já está numa batalha. Use \`" + prefix + "batalha\` para voltar a ela."));
        return;
      }
      const party = await container.game.party(userId);
      if (!party.some((owned) => hpOf(container, owned.data).hp > 0)) {
        await message.reply(errorNotice("Seus Pokémon não têm energia para lutar. Vá ao \`" + prefix + "centro\`."));
        return;
      }
      const started = await startNpcBattle(container, {
        userId,
        playerName: message.author.username,
        guildId: message.guildId,
        channelId: message.channelId,
        versionGroup: spriteVg,
        trainer,
      });
      if ("error" in started) {
        await message.reply(errorNotice(started.error));
        return;
      }
      const { view, npc } = currentBattleView(container, started.row);
      const payload = await battleCard(container, userId, view, started.row.log, await cardOptions(container, userId, started.row.state, view, npc));
      const sent = await message.reply(payload);
      await container.battles.save({ ...started.row, messageId: sent.id });
      scheduleStillSwap(userId, payload, (still) => sent.edit(still));
    });
  },
});
