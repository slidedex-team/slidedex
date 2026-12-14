import { defineCommand } from "../../core/commands/types.js";
import { pokemonName } from "../../modules/pokemon/presentPokemon.js";
import { errorNotice, notice } from "../../modules/ui/v2.js";

export default defineCommand({
  name: "selecionar",
  description: "Escolhe o Pokémon que anda com você.",
  aliases: ["sel", "select"],
  usage: "<número>",
  async execute({ message, args, prefix, container }) {
    const trainer = await container.trainers.find(message.author.id);
    if (!trainer) {
      await message.reply(errorNotice(`Você ainda não começou! Use \`${prefix}cadastro\`.`));
      return;
    }
    const index = Number(args[0]);
    const owned = Number.isInteger(index) ? await container.pokemon.findByIndex(trainer.userId, index) : undefined;
    if (!owned) {
      await message.reply(errorNotice(`Uso: \`${prefix}selecionar <número>\` com um número da sua lista.`));
      return;
    }
    await container.trainers.select(trainer.userId, owned.id);
    await message.reply(notice(`${container.emojis.pokemon(owned.data.species)} **${pokemonName(container, owned.data)}** (#${owned.index}) agora é o seu Pokémon selecionado.`));
  },
});
