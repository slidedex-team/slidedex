import { defineCommand } from "../../core/commands/types.js";
import { spawnCard } from "../../modules/spawns/presentSpawn.js";
import { errorNotice } from "../../modules/ui/v2.js";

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
  name: "spawn",
  description: "Faz um Pokémon aparecer neste canal (Gerenciar Servidor ou dono do bot).",
  usage: "[pokémon] [nível] [shiny]",
  async execute({ message, args, container }) {
    if (!container.permissions.canManage(message)) {
      await message.reply(errorNotice("Você precisa da permissão **Gerenciar Servidor** (ou ser dono do bot) para isso."));
      return;
    }
    const spec = parsePokemonSpec(args);
    const species = spec.query ? container.gameData.species(spec.query) : undefined;
    if (spec.query && !species) {
      await message.reply(errorNotice(`Não encontrei **${spec.query}**.`));
      return;
    }
    const settings = await container.guildSettings.get(message.guildId);
    const spawn = container.spawns.spawn(message.guildId, message.channelId, settings.region, { species, level: spec.level, shiny: spec.shiny });
    const sent = await message.channel.send(await spawnCard(container, spawn));
    spawn.messageId = sent.id;
  },
});
