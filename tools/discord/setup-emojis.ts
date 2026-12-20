import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { REST, Routes } from "discord.js";
import { loadConfig } from "../../src/config/env.js";
import type { EmojiManifest } from "../../src/modules/emojis/EmojiRegistry.js";
import { paths } from "../../src/shared/paths.js";
import { writeFileAtomic } from "../scraper/lib/fs.js";
import { buildEmojiSet, pixelHash } from "./emojiImages.js";

interface AppEmoji {
  id: string;
  name: string;
  animated?: boolean;
}

/** O Discord deixa até 2000 emojis por app. */
const APP_EMOJI_LIMIT = 2000;
const GROUPS = ["pokemon", "items", "labels", "hp", "overworld", "pixel"];

const format = (emoji: AppEmoji) => "<" + (emoji.animated ? "a" : "") + ":" + emoji.name + ":" + emoji.id + ">";
const cdn = (emoji: AppEmoji) => "https://cdn.discordapp.com/emojis/" + emoji.id + (emoji.animated ? ".gif" : ".png");

/** Faz no máximo `limit` de cada vez. */
async function pool<T>(list: T[], limit: number, run: (entry: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (next < list.length) await run(list[next++]!);
  }));
}

/**
 * Gera todos os emojis do bot (Pokémon, itens, tipos, concursos, status, barra de HP, personagens, prédios e insígnias)
 * a partir dos gráficos do jogo e deixa os app emojis do bot iguais: cria os que faltam, troca os que mudaram (compara os
 * pixels com o que está no Discord) e escreve data/generated/emojis.json. Rodar de novo só mexe no que mudou.
 */
async function main() {
  const { values } = parseArgs({
    options: {
      "dry-run": { type: "boolean", default: false },
      preview: { type: "string" },
      only: { type: "string" },
      prune: { type: "boolean", default: false },
    },
  });
  const only = values.only ? new Set(values.only.split(",").map((group) => group.trim())) : undefined;
  for (const group of only ?? []) if (!GROUPS.includes(group)) throw new Error("Grupo desconhecido: " + group + " (use " + GROUPS.join(", ") + ")");
  const notes: string[] = [];
  const { images, layout } = await buildEmojiSet({ ...(only ? { only } : {}), log: (line) => notes.push(line) });
  for (const line of notes) console.log(line);
  console.log(images.size + " emojis gerados.");
  if (values.preview) for (const [name, png] of images) await writeFileAtomic(path.join(values.preview, name + ".png"), png);
  if (images.size > APP_EMOJI_LIMIT) throw new Error("São " + images.size + " emojis, mais que os " + APP_EMOJI_LIMIT + " que o Discord deixa por app.");

  const config = loadConfig();
  const rest = new REST().setToken(config.discord.token);
  const route = Routes.applicationEmojis(config.discord.clientId);
  const current = new Map(((await rest.get(route)) as { items: AppEmoji[] }).items.map((emoji) => [emoji.name, emoji]));

  // o que já existe com o mesmo nome: só troca se os pixels mudaram
  const create: string[] = [];
  const replace: AppEmoji[] = [];
  await pool([...images.keys()], 8, async (name) => {
    const existing = current.get(name);
    if (!existing) {
      create.push(name);
      return;
    }
    const response = await fetch(cdn(existing));
    const same = response.ok && (await pixelHash(Buffer.from(await response.arrayBuffer()))) === (await pixelHash(images.get(name)!));
    if (!same) replace.push(existing);
  });
  const wanted = new Set(images.keys());
  const stale = !only && values.prune ? [...current.values()].filter((emoji) => !wanted.has(emoji.name)) : [];
  console.log(create.length + " novos, " + replace.length + " mudaram, " + (images.size - create.length - replace.length) + " iguais" + (stale.length ? ", " + stale.length + " sobrando para apagar" : "") + ".");
  if (current.size - stale.length + create.length > APP_EMOJI_LIMIT) throw new Error("O app passaria de " + APP_EMOJI_LIMIT + " emojis. Use --prune para apagar os que sobram.");
  if (values["dry-run"]) {
    for (const name of create) console.log("[dry-run] + :" + name + ":");
    for (const emoji of replace) console.log("[dry-run] ~ :" + emoji.name + ":");
    for (const emoji of stale) console.log("[dry-run] - :" + emoji.name + ":");
    return;
  }

  const upload = async (name: string) => {
    const created = (await rest.post(route, { body: { name, image: "data:image/png;base64," + images.get(name)!.toString("base64") } })) as AppEmoji;
    current.set(name, created);
  };
  let done = 0;
  const progress = () => {
    done++;
    if (done % 50 === 0) console.log("  " + done + " de " + (create.length + replace.length + stale.length));
  };
  for (const emoji of stale) {
    await rest.delete(Routes.applicationEmoji(config.discord.clientId, emoji.id));
    current.delete(emoji.name);
    progress();
  }
  for (const emoji of replace) {
    await rest.delete(Routes.applicationEmoji(config.discord.clientId, emoji.id));
    await upload(emoji.name);
    progress();
  }
  for (const name of create) {
    await upload(name);
    progress();
  }

  // o manifesto: o que foi gerado agora com os ids do app; os grupos fora do --only continuam como estavam
  const previous = await readFile(paths.emojiManifest, "utf8").then((text) => JSON.parse(text) as EmojiManifest).catch(() => undefined);
  const ref = (name: string) => {
    const emoji = current.get(name);
    return emoji ? format(emoji) : undefined;
  };
  const table = <K extends string | number>(names: Partial<Record<K, string>>): Record<K, string> => {
    const out = {} as Record<K, string>;
    for (const [key, name] of Object.entries(names) as [K, string][]) {
      const value = ref(name);
      if (value) out[key] = value;
    }
    return out;
  };
  const keep = (group: string) => Boolean(only && !only.has(group) && previous);
  const manifest: EmojiManifest = {
    generatedAt: new Date().toISOString(),
    pokemon: keep("pokemon") ? previous!.pokemon : table(layout.pokemon),
    items: keep("items") ? previous!.items : table(layout.items),
    types: keep("labels") ? previous!.types : table(layout.types),
    contest: keep("labels") ? previous!.contest : table(layout.contest),
    status: keep("labels") ? (previous!.status ?? {}) : table(layout.status),
    ui: {
      ...(only && previous ? Object.fromEntries(Object.entries(previous.ui).filter(([name]) => !wanted.has(name))) : {}),
      ...table(Object.fromEntries(layout.ui.map((name) => [name, name]))),
    },
    missing: { pokemon: [], items: [] },
  };
  for (let dex = 1; dex <= 386; dex++) if (!manifest.pokemon[dex]) manifest.missing.pokemon.push(dex);
  manifest.missing.items = Object.keys(layout.items).filter((item) => !manifest.items[item]);
  await writeFileAtomic(paths.emojiManifest, JSON.stringify(manifest, null, 2) + "\n");
  console.log(
    "Pronto: " + Object.keys(manifest.pokemon).length + " Pokémon, " + Object.keys(manifest.items).length + " itens, " + Object.keys(manifest.types).length + " tipos, " +
      Object.keys(manifest.contest).length + " concursos, " + Object.keys(manifest.status ?? {}).length + " status e " + Object.keys(manifest.ui).length + " outros -> " +
      path.relative(paths.root, paths.emojiManifest) + " (" + current.size + " app emojis no total).",
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
