import { REGIONS } from "../../domain/games.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { defineCommand } from "../../core/commands/types.js";
import { COLORS, errorNotice, notice } from "../../modules/ui/v2.js";

const USAGE = "pokemon|item|dinheiro @usuário ...";

export function parsePokemonSpec(args: string[]): { query: string; level?: number; shiny?: boolean } {
  const rest: string[] = [];
  let level: number | undefined;
  let shiny: boolean | undefined;
  for (const arg of args) {
    const lower = arg.toLowerCase();
    if (lower === "shiny") shiny = true;
    else if (/^(nv|lv|n)?\d{1,3}$/.test(lower) && Number(lower.replace(/\D/g, "")) >= 1 && Number(lower.replace(/\D/g, "")) <= 100 && rest.length > 0) level = Number(lower.replace(/\D/g, ""));
    else rest.push(arg);
  }
  return { query: rest.join(" "), level, shiny };
}

export default defineCommand({
  name: "dar",
  description: "Dá Pokémon, itens ou dinheiro para um treinador (só dono do bot).",
  aliases: ["give"],
  usage: "pokemon @usuário <pokémon> [nível] [shiny] · item @usuário <item> [qtd] · dinheiro @usuário <valor>",
  async execute({ message, args, prefix, container }) {
    if (!container.permissions.isOwner(message.author.id)) {
      await message.reply(errorNotice("Só o dono do bot pode usar esse comando."));
      return;
    }
    const target = message.mentions.users.first();
    const [kind] = args;
    const rest = args.slice(1).filter((arg) => !/^<@!?\d+>$/.test(arg));
    if (!target || !kind) {
      await message.reply(errorNotice(`Uso: \`${prefix}dar ${USAGE}\``));
      return;
    }
    const trainer = await container.trainers.find(target.id);
    if (!trainer) {
      await message.reply(errorNotice(`<@${target.id}> ainda não começou a jornada (\`${prefix}cadastro\`).`));
      return;
    }

    switch (kind.toLowerCase()) {
      case "pokemon":
      case "pokémon": {
        const spec = parsePokemonSpec(rest);
        const species = container.gameData.species(spec.query);
        if (!species) {
          await message.reply(errorNotice(`Não encontrei **${spec.query}**.`));
          return;
        }
        const settings = await container.guildSettings.get(message.guildId);
        const pokemon = createPokemon(container.gameData, {
          species: species.dex,
          level: spec.level ?? 5,
          versionGroup: REGIONS[settings.region].spritePriority[0],
          otId: container.game.otId(trainer),
          shiny: spec.shiny ?? "roll",
          ball: "poke-ball",
          metLocation: "Presente",
          heldItem: null,
        });
        const { owned, location } = await container.game.addPokemon(target.id, pokemon, message.guildId);
        await message.reply(
          notice(
            `🎁 <@${target.id}> recebeu ${container.emojis.pokemon(species.dex)} **${species.displayName}**${pokemon.shiny ? " ✨" : ""} nv. ${pokemon.level} (#${owned.index}, ${location === "party" ? "na equipe" : "no PC"}).`,
            COLORS.success,
          ),
        );
        return;
      }
      case "item": {
        const quantity = Number(rest.at(-1));
        const itemQuery = Number.isInteger(quantity) && quantity > 0 ? rest.slice(0, -1).join(" ") : rest.join(" ");
        const item = container.gameData.item(itemQuery);
        if (!item) {
          await message.reply(errorNotice(`Não encontrei o item **${itemQuery}**.`));
          return;
        }
        const amount = Number.isInteger(quantity) && quantity > 0 ? quantity : 1;
        await container.bag.add(target.id, item.name, amount);
        await message.reply(notice(`🎁 <@${target.id}> recebeu ${amount}× ${container.emojis.item(item.name)} **${item.displayName}**.`, COLORS.success));
        return;
      }
      case "dinheiro":
      case "money": {
        const amount = Number(rest[0]);
        if (!Number.isInteger(amount) || amount <= 0) {
          await message.reply(errorNotice("Informe um valor inteiro positivo."));
          return;
        }
        await container.trainers.earn(target.id, amount);
        await message.reply(notice(`🎁 <@${target.id}> recebeu ₽${amount.toLocaleString("pt-BR")}.`, COLORS.success));
        return;
      }
      default:
        await message.reply(errorNotice(`Uso: \`${prefix}dar ${USAGE}\``));
    }
  },
});
