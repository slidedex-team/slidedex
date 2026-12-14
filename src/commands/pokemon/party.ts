import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import { defineButton } from "../../core/interactions/types.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../../modules/battle/BattleService.js";
import { pokemonName } from "../../modules/pokemon/presentPokemon.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
import { PARTY_SIZE } from "../../modules/trainers/TrainerService.js";
import { COLORS, errorNotice, notice } from "../../modules/ui/v2.js";

// ▲▼ da tela de Pokémon: party:<userId>:<cursor>:<rótulo>
export const partyButton = defineButton({
  prefix: "party",
  async execute(interaction, [userId, cursor], container) {
    if (!interaction.isButton()) return;
    if (interaction.user.id !== userId) {
      await interaction.reply({ ...errorNotice("Essa equipe não é sua."), flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
      return;
    }
    const payload = await partyCard(container, userId, interaction.user.displayName, interaction.guildId, Number(cursor) || 0);
    await interaction.update({ ...payload, attachments: [] });
  },
});

export default defineCommand({
  name: "equipe",
  description: "Mostra sua equipe (até 6) e move Pokémon entre a equipe e o PC.",
  aliases: ["party", "time"],
  usage: "[adicionar|remover|lider <número>]",
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}iniciar\`.`));
      return;
    }
    const [action, rawIndex] = args;
    if (action) {
      if (await inBattle(container, trainer.userId)) {
        await message.reply(errorNotice(IN_BATTLE_MESSAGE));
        return;
      }
      const owned = await container.pokemon.findByIndex(trainer.userId, Number(rawIndex));
      if (!owned) {
        await message.reply(errorNotice(`Uso: \`${prefix}equipe adicionar|remover|lider <número>\` com um número da sua lista (\`${prefix}pokemon\`).`));
        return;
      }
      const name = `${container.emojis.pokemon(owned.data.species)} **${pokemonName(container, owned.data)}** (#${owned.index})`;
      switch (action.toLowerCase()) {
        case "adicionar":
        case "add":
        case "retirar": {
          const result = await container.game.withdraw(trainer.userId, owned);
          const replies = { added: `${name} entrou na equipe.`, "party-full": `Sua equipe já tem ${PARTY_SIZE} Pokémon. Mande um para o PC antes.`, already: `${name} já está na equipe.` };
          await message.reply(result === "added" ? notice(replies[result], COLORS.success) : errorNotice(replies[result]));
          return;
        }
        case "remover":
        case "depositar":
        case "pc": {
          const result = await container.game.deposit(trainer.userId, owned);
          const replies = { deposited: `${name} foi para o PC.`, last: "Você não pode ficar sem nenhum Pokémon na equipe.", "not-in-party": `${name} já está no PC.` };
          await message.reply(result === "deposited" ? notice(replies[result], COLORS.success) : errorNotice(replies[result]));
          return;
        }
        case "lider":
        case "líder":
        case "lead": {
          const result = await container.game.makeLead(trainer.userId, owned);
          await message.reply(result === "moved" ? notice(`${name} agora é o primeiro da equipe.`, COLORS.success) : errorNotice(`Sua equipe já tem ${PARTY_SIZE} Pokémon. Mande um para o PC antes.`));
          return;
        }
        default:
          await message.reply(errorNotice(`Uso: \`${prefix}equipe adicionar|remover|lider <número>\``));
          return;
      }
    }

    await message.reply(await partyCard(container, trainer.userId, message.member?.displayName ?? message.author.username, message.guildId));
  },
});
