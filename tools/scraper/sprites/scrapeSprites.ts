import path from "node:path";
import pLimit from "p-limit";
import { SPRITE_VERSION_GROUPS } from "../../../src/domain/games.js";
import {
  iconRelativePath,
  spriteRelativePath,
  type SpriteFormEntry,
  type SpriteManifest,
  type SpritePokemonEntry,
} from "../../../src/domain/sprites.js";
import { paths } from "../../../src/shared/paths.js";
import { fileExists, readJson, writeFileAtomic } from "../lib/fs.js";
import { fetchWithRetry, HttpError } from "../lib/http.js";
import { createProgress } from "../lib/progress.js";
import type { PokeApiClient } from "../pokeapi/client.js";
import { collectSpecies, type CollectedSpecies } from "./collect.js";
import { ICON_SOURCE_DIR, spriteTargetsFor } from "./sources.js";

export interface ScrapeSpritesOptions {
  dexRange: [number, number];
  concurrency: number;
  force: boolean;
  animated: boolean;
}

interface DownloadJob {
  url: string;
  destination: string;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function download(job: DownloadJob, force: boolean): Promise<"downloaded" | "cached" | "missing"> {
  if (!force && (await fileExists(job.destination))) return "cached";
  try {
    const response = await fetchWithRetry(job.url);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error(`Arquivo não é PNG: ${job.url}`);
    await writeFileAtomic(job.destination, bytes);
    return "downloaded";
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return "missing";
    throw error;
  }
}

function jobsFor(species: CollectedSpecies, options: ScrapeSpritesOptions): DownloadJob[] {
  const jobs: DownloadJob[] = [];
  for (const form of species.forms) {
    for (const target of spriteTargetsFor(form.fileKey, SPRITE_VERSION_GROUPS, options)) {
      jobs.push({
        url: target.url,
        destination: paths.resolve(spriteRelativePath(species.slug, form.key, target.versionGroup, target.stem)),
      });
    }
    jobs.push({
      url: `${ICON_SOURCE_DIR}/${form.fileKey}.png`,
      destination: paths.resolve(iconRelativePath(species.slug, form.key)),
    });
  }
  return jobs;
}

async function manifestEntryFor(species: CollectedSpecies): Promise<SpritePokemonEntry> {
  const forms: SpriteFormEntry[] = [];
  for (const form of species.forms) {
    const sprites: SpriteFormEntry["sprites"] = {};
    for (const versionGroup of SPRITE_VERSION_GROUPS) {
      const stems: string[] = [];
      for (const target of spriteTargetsFor(form.fileKey, [versionGroup], { animated: true })) {
        const file = paths.resolve(spriteRelativePath(species.slug, form.key, versionGroup, target.stem));
        if (await fileExists(file)) stems.push(target.stem);
      }
      if (stems.length > 0) sprites[versionGroup] = stems;
    }
    forms.push({
      key: form.key,
      pokemonId: form.pokemonId,
      name: form.name,
      isDefault: form.isDefault,
      introducedIn: form.introducedIn,
      hasIcon: await fileExists(paths.resolve(iconRelativePath(species.slug, form.key))),
      sprites,
    });
  }
  return {
    dex: species.dex,
    species: species.species,
    displayName: species.displayName,
    slug: species.slug,
    genderRate: species.genderRate,
    forms,
  };
}

export async function scrapeSprites(api: PokeApiClient, options: ScrapeSpritesOptions): Promise<SpriteManifest> {
  const [from, to] = options.dexRange;
  const dexNumbers = Array.from({ length: to - from + 1 }, (_, i) => from + i);

  const metaProgress = createProgress("Metadados (PokéAPI)", dexNumbers.length);
  const species = await Promise.all(
    dexNumbers.map(async (dex) => {
      const result = await collectSpecies(api, dex);
      metaProgress.tick();
      return result;
    }),
  );

  const jobs = species.flatMap((s) => jobsFor(s, options));
  const limit = pLimit(options.concurrency);
  const progress = createProgress("Sprites", jobs.length);
  const stats = { downloaded: 0, cached: 0, missing: 0 };
  const missing: string[] = [];
  await Promise.all(
    jobs.map((job) =>
      limit(async () => {
        const result = await download(job, options.force);
        stats[result]++;
        if (result === "missing") missing.push(path.relative(paths.root, job.destination));
        progress.tick();
      }),
    ),
  );

  const entries = await Promise.all(species.map(manifestEntryFor));
  const previous = await readJson<SpriteManifest>(paths.spriteManifest);
  const byDex = new Map(previous?.pokemon.map((p) => [p.dex, p]) ?? []);
  for (const entry of entries) byDex.set(entry.dex, entry);

  const manifest: SpriteManifest = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    source: "https://github.com/PokeAPI/sprites",
    versionGroups: [...SPRITE_VERSION_GROUPS],
    pokemon: [...byDex.values()].sort((a, b) => a.dex - b.dex),
  };
  await writeFileAtomic(paths.spriteManifest, `${JSON.stringify(manifest, null, 2)}\n`);

  console.log(
    `Baixados: ${stats.downloaded} | Em cache: ${stats.cached} | Indisponíveis na fonte: ${stats.missing}`,
  );
  if (missing.length > 0) {
    console.log("Indisponíveis:");
    for (const file of missing.sort()) console.log(`  - ${file}`);
  }
  return manifest;
}
