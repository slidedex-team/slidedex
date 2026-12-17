import { MessageFlags } from "discord.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import { defineButton, type ComponentInteraction } from "../../core/interactions/types.js";
import { giveHeldItem, HELD_PREFIX, heldChangeNotice, takeHeldItem } from "../../modules/items/heldItems.js";
import { pokemonSummaryCard } from "../../modules/pokemon/summary.js";
import { trainerGender } from "../../modules/registration/flow.js";
import { IN_BATTLE_MESSAGE, inBattle } from "../../modules/battle/BattleService.js";
import { pokemonName } from "../../modules/pokemon/presentPokemon.js";
import { heldBagCard, isPocket } from "../../modules/trainers/presentBag.js";
import { partyCard } from "../../modules/trainers/presentParty.js";
import { PARTY_SIZE } from "../../modules/trainers/TrainerService.js";
import { COLORS, errorNotice, notice, ephemeral, noticeCard } from "../../modules/ui/v2.js";

// o select da tela de Pokémon (party:<userId>, o valor é a posição) e os ▲▼ das mensagens antigas (party:<userId>:<cursor>)
export const partyButton = defineButton({
  prefix: "party",
  async execute(interaction, [userId, cursor], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Essa equipe não é sua.")));
      return;
    }
    const at = interaction.isStringSelectMenu() ? Number(interaction.values[0]) : Number(cursor);
    const payload = await partyCard(container, userId, interaction.user.username, interaction.guildId, at || 0);
    await interaction.update({ ...payload, attachments: [] });
  },
});

/** O Pokémon do dono (na equipe ou no PC), ou um aviso só para quem clicou. */
async function ownedBy(interaction: ComponentInteraction, container: Container, userId: string | undefined, pokemonId: string | undefined) {
  if (!userId || interaction.user.id !== userId) {
    await interaction.reply(ephemeral(errorNotice("Essa equipe não é sua.")));
    return undefined;
  }
  const owned = await container.pokemon.findById(Number(pokemonId));
  if (!owned || owned.ownerId !== userId) {
    await interaction.reply(ephemeral(errorNotice("Esse Pokémon não está mais com você.")));
    return undefined;
  }
  return owned;
}

async function partyAt(container: Container, interaction: ComponentInteraction, userId: string, pokemonId: number, notice?: string) {
  const party = await container.game.party(userId);
  return partyCard(container, userId, interaction.user.username, interaction.guildId, Math.max(0, party.findIndex((owned) => owned.id === pokemonId)), notice ? { notice } : {});
}

// Resumo, item e volta à equipe: partyact:<userId>:<pokemonId>:<info|item|party|pick>
export const partyActionButton = defineButton({
  prefix: "partyact",
  async execute(interaction, [userId, pokemonId, action], container) {
    if (action === "close") {
      if (interaction.user.id !== userId) {
        await interaction.reply(ephemeral(errorNotice("Essa equipe não é sua.")));
        return;
      }
      await interaction.update({ ...noticeCard("Equipe fechada."), attachments: [] });
      return;
    }
    const picked = action === "pick" && interaction.isStringSelectMenu() ? interaction.values[0] : pokemonId;
    const owned = await ownedBy(interaction, container, userId, picked);
    if (!owned) return;
    await interaction.deferUpdate();
    if (action === "item") {
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId)), attachments: [] });
      return;
    }
    if (action === "party") {
      await interaction.editReply({ ...(await partyAt(container, interaction, owned.ownerId, owned.id)), attachments: [] });
      return;
    }
    const trainer = await container.trainers.find(owned.ownerId);
    const payload = await pokemonSummaryCard(container, owned, { viewerId: owned.ownerId, ownerName: interaction.user.username, ownerGender: trainerGender(trainer?.gender ?? "male"), guildId: interaction.guildId });
    await interaction.editReply({ ...payload, attachments: [] });
  },
});

/**
 * ITEM da tela de equipe: held:<userId>:<pokemonId>:bag:<bolso>:<cursor> navega na mochila, give:<bolso>:<cursor>:<item> dá
 * (ou troca) e take tira; depois de dar ou tirar volta para a equipe com o aviso, como no jogo. party volta sem mudar nada.
 */
export const heldItemButton = defineButton({
  prefix: HELD_PREFIX,
  async execute(interaction, [userId, pokemonId, action, pocket, cursor, itemName], container) {
    const owned = await ownedBy(interaction, container, userId, pokemonId);
    if (!owned) return;
    await interaction.deferUpdate();
    if (action === "party") {
      await interaction.editReply({ ...(await partyAt(container, interaction, owned.ownerId, owned.id)), attachments: [] });
      return;
    }
    // os selects da mochila: cat escolhe o bolso, pick o item do bolso (só mostra; o botão é que dá)
    if (action === "cat" || action === "pick") {
      const value = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
      const where = action === "cat" ? (isPocket(value) ? value : "items") : isPocket(pocket) ? pocket : "items";
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId, where, action === "pick" ? Number(value) || 0 : 0)), attachments: [] });
      return;
    }
    const where = isPocket(pocket) ? pocket : "items";
    if (action === "bag") {
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId, where, Number(cursor) || 0)), attachments: [] });
      return;
    }
    // mensagens antigas tinham um menu com o item escolhido
    const item = interaction.isStringSelectMenu() ? interaction.values[0] : itemName;
    const change = action === "give" && item ? await giveHeldItem(container, owned.ownerId, owned, item) : action === "take" ? await takeHeldItem(container, owned.ownerId, owned) : undefined;
    if (!change?.ok) {
      const notice = change ? "⚠️ " + change.reason : undefined;
      await interaction.editReply({ ...(await heldBagCard(container, owned, interaction.guildId, where, Number(cursor) || 0, notice)), attachments: [] });
      return;
    }
    await interaction.editReply({ ...(await partyAt(container, interaction, owned.ownerId, owned.id, heldChangeNotice(container, owned, change))), attachments: [] });
  },
});

const PARTY_ACTIONS = new Set(["adicionar", "add", "retirar", "remover", "depositar", "pc", "lider", "líder", "lead"]);

export default defineCommand({
  name: "pokemon",
  description: "Mostra sua equipe (até 6), como o POKéMON do menu do jogo. Para guardar ou tirar Pokémon do PC, use o PC do Centro Pokémon no jogo.",
  aliases: ["equipe", "party", "time"],
  usage: "[lider <número>]",
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}iniciar\`.`));
      return;
    }
    const [action, rawIndex] = args;
    // .pokemon era um atalho da Pokédex: quem digita um nome ou número de espécie ganha a dica do .dex
    if (action && !PARTY_ACTIONS.has(action.toLowerCase())) {
      await message.reply(errorNotice(`O \`${prefix}pokemon\` mostra a sua equipe. Para ver uma espécie na Pokédex, use \`${prefix}dex ${args.join(" ")}\`. Para trocar o primeiro da equipe: \`${prefix}pokemon lider <número>\`.`));
      return;
    }
    if (action) {
      if (await inBattle(container, trainer.userId)) {
        await message.reply(errorNotice(IN_BATTLE_MESSAGE));
        return;
      }
      const owned = await container.pokemon.findByIndex(trainer.userId, Number(rawIndex));
      if (!owned) {
        await message.reply(errorNotice(`Uso: \`${prefix}pokemon lider <número>\` com o número do Pokémon (aparece no \`${prefix}info\` e na página da espécie na \`${prefix}dex\`).`));
        return;
      }
      const name = `${container.emojis.pokemon(owned.data.species)} **${pokemonName(container, owned.data)}** (#${owned.index})`;
      switch (action.toLowerCase()) {
        case "adicionar":
        case "add":
        case "retirar":
        case "remover":
        case "depositar":
        case "pc":
          await message.reply(errorNotice(`Para guardar ou tirar Pokémon, use o PC do Centro Pokémon no jogo (\`${prefix}jogar\`).`));
          return;
        case "lider":
        case "líder":
        case "lead": {
          const result = await container.game.makeLead(trainer.userId, owned);
          await message.reply(
            result === "moved"
              ? notice(`${name} agora é o primeiro da equipe.`, COLORS.success)
              : errorNotice(result === "daycare" ? `${name} está na Day-Care da Route 5. Busque ele lá no jogo.` : `Sua equipe já tem ${PARTY_SIZE} Pokémon. Mande um para o PC antes.`),
          );
          return;
        }
        default:
          await message.reply(errorNotice(`Uso: \`${prefix}pokemon lider <número>\``));
          return;
      }
    }

    await message.reply(await partyCard(container, trainer.userId, message.author.username, message.guildId));
  },
});
