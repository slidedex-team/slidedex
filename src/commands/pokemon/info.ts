import { defineCommand } from "../../core/commands/types.js";
import { pokemonInfoCard } from "../../modules/pokemon/presentPokemon.js";
import { errorNotice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "info",
  description: "Mostra os detalhes de um Pokémon seu (o selecionado, \"ultimo\" ou pelo número).",
  aliases: ["i"],
  usage: "[número|ultimo]",
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const arg = args[0]?.toLowerCase();
    const owned =
      arg === "ultimo" || arg === "último" || arg === "l"
        ? await container.pokemon.latest(trainer.userId)
        : arg
          ? await container.pokemon.findByIndex(trainer.userId, Number(arg))
          : trainer.selectedPokemonId
            ? await container.pokemon.findById(trainer.selectedPokemonId)
            : undefined;
    if (!owned || owned.ownerId !== trainer.userId) {
      await message.reply(errorNotice(arg ? `Você não tem um Pokémon #${arg}.` : "Você não tem nenhum Pokémon selecionado."));
      return;
    }
    await message.reply(await pokemonInfoCard(container, owned, message.author.displayName));
  },
});
