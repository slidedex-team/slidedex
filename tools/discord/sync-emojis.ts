import { readFile } from "node:fs/promises";
import path from "node:path";
import { REST, Routes } from "discord.js";
import { loadConfig } from "../../src/config/env.js";
import type { ItemData, MachineData, MoveData } from "../../src/domain/gamedata.js";
import type { EmojiManifest } from "../../src/modules/emojis/EmojiRegistry.js";
import { POKEMON_TYPES } from "../../src/domain/types.js";
import { paths } from "../../src/shared/paths.js";
import { writeFileAtomic } from "../scraper/lib/fs.js";
import { ITEM_EMOJI_ALIASES } from "./emojiNames.js";

interface ApiEmoji {
  id: string;
  name: string;
  animated?: boolean;
}

const HOST_GUILD_PATTERN = /slidedex emojis host/i;
const TYPE_EMOJI_ALIASES: Record<string, string> = { fighting: "fighttype", mystery: "unknowntype" };
const CONTEST_TYPES = ["cool", "beauty", "cute", "smart", "tough"];

const format = (emoji: ApiEmoji) => `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
const readJson = async <T>(file: string) => JSON.parse(await readFile(path.join(paths.generatedData, file), "utf8")) as T;

async function main() {
  const config = loadConfig();
  const rest = new REST().setToken(config.discord.token);

  const guilds = (await rest.get(Routes.userGuilds())) as { id: string; name: string }[];
  const hosts = guilds.filter((guild) => HOST_GUILD_PATTERN.test(guild.name)).sort((a, b) => a.name.localeCompare(b.name));
  const hostEmojis = new Map<string, ApiEmoji>();
  for (const guild of hosts) {
    for (const emoji of (await rest.get(Routes.guildEmojis(guild.id))) as ApiEmoji[]) {
      if (!hostEmojis.has(emoji.name)) hostEmojis.set(emoji.name, emoji);
    }
  }
  const appEmojis = ((await rest.get(Routes.applicationEmojis(config.discord.clientId))) as { items: ApiEmoji[] }).items;

  const [items, moves, machines] = await Promise.all([
    readJson<ItemData[]>("gen3/items.json"),
    readJson<MoveData[]>("gen3/moves.json"),
    readJson<Partial<Record<string, MachineData[]>>>("gen3/machines.json"),
  ]);

  const used = new Set<string>();
  const take = (name: string) => {
    const emoji = hostEmojis.get(name);
    if (!emoji) return undefined;
    used.add(name);
    return format(emoji);
  };

  const manifest: EmojiManifest = {
    generatedAt: new Date().toISOString(),
    pokemon: {},
    items: {},
    types: {},
    contest: {},
    ui: {},
    missing: { pokemon: [], items: [] },
  };

  for (const emoji of appEmojis) {
    const match = /^p_(\d+)$/.exec(emoji.name);
    if (match) manifest.pokemon[Number(match[1])] = format(emoji);
    else manifest.ui[emoji.name] = format(emoji);
  }
  for (let dex = 1; dex <= 386; dex++) if (!manifest.pokemon[dex]) manifest.missing.pokemon.push(dex);

  for (const type of POKEMON_TYPES) {
    const emoji = take(TYPE_EMOJI_ALIASES[type] ?? `${type}type`);
    if (emoji) manifest.types[type] = emoji;
  }
  for (const contest of CONTEST_TYPES) {
    const emoji = take(`${contest}contest`);
    if (emoji) manifest.contest[contest] = emoji;
  }

  const moveType = new Map(moves.map((move) => [move.name, move.type]));
  const machineMove = new Map((machines["firered-leafgreen"] ?? machines.emerald ?? []).map((m) => [m.item, m.move]));
  for (const item of items) {
    const machine = machineMove.get(item.name);
    const emoji =
      take(ITEM_EMOJI_ALIASES[item.name] ?? item.name.replace(/-/g, "")) ?? (machine ? take(`tm${moveType.get(machine)}`) : undefined);
    if (emoji) manifest.items[item.name] = emoji;
    else manifest.missing.items.push(item.name);
  }

  for (const [name, emoji] of hostEmojis) {
    if (!used.has(name) && !manifest.ui[name]) manifest.ui[name] = format(emoji);
  }

  await writeFileAtomic(paths.emojiManifest, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(
    `Emojis: ${hosts.length} servidores host, ${Object.keys(manifest.pokemon).length}/386 Pokémon, ${Object.keys(manifest.items).length}/${items.length} itens, ${Object.keys(manifest.types).length} tipos, ${Object.keys(manifest.contest).length} concursos, ${Object.keys(manifest.ui).length} outros -> ${path.relative(paths.root, paths.emojiManifest)}`,
  );
  if (manifest.missing.items.length) console.log(`Itens sem emoji (${manifest.missing.items.length}): ${manifest.missing.items.join(", ")}`);
  if (manifest.missing.pokemon.length) console.log(`Pokémon sem emoji: ${manifest.missing.pokemon.join(", ")}`);
  console.log(`Sem uso definido (ficam em "ui"): ${Object.keys(manifest.ui).join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
