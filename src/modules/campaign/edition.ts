import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { baseEdition, editionsOf, type EditionId, type RegionId } from "../../domain/games.js";
import { paths } from "../../shared/paths.js";
import { editionDetails, type EditionDetails } from "./editionDetails.js";
import { loadWorld, type World, type WorldMap } from "./world.js";

/** O que muda no mundo de uma versão (data/generated/editions.json, de tools/scraper/overworld/editions.ts). */
interface EditionDiff {
  encounters: Record<string, WorldMap["encounters"]>;
  scripts: World["scripts"]["scripts"];
}

let diffs: Partial<Record<EditionId, EditionDiff>> | undefined;
export const editionDiff = (edition: EditionId): EditionDiff | undefined =>
  (diffs ??= JSON.parse(readFileSync(path.join(paths.generatedData, "editions.json"), "utf8")) as Partial<Record<EditionId, EditionDiff>>)[edition];

/** A camada de Ruby e Sapphire (data/generated/hoenn/ruby-sapphire.json, de tools/scraper/overworld/rubySapphire.ts). */
interface EditionLayer {
  maps: Record<string, Omit<Partial<WorldMap>, "objects"> & { id: string; objects: (Omit<WorldMap["objects"][number], "id"> & { localId: string })[] }>;
  scripts: World["scripts"]["scripts"];
  texts: Record<string, string>;
  next: Record<string, string>;
  /** as falas do Emerald que nesta versão são outras: rótulo de lá -> rótulo da camada */
  lines: Record<string, string>;
}

/** Os nomes que o cartucho escreve no lugar dos códigos ({EVIL_TEAM} do charmap do pokeruby). */
const CARTRIDGE_NAMES: Partial<Record<EditionId, Record<string, string>>> = {
  ruby: { EVIL_TEAM: "Magma", GOOD_TEAM: "Aqua", EVIL_LEADER: "Maxie", GOOD_LEADER: "Archie", EVIL_LEGENDARY: "Groudon", GOOD_LEGENDARY: "Kyogre" },
  sapphire: { EVIL_TEAM: "Aqua", GOOD_TEAM: "Magma", EVIL_LEADER: "Archie", GOOD_LEADER: "Maxie", EVIL_LEGENDARY: "Kyogre", GOOD_LEGENDARY: "Groudon" },
};

const plain = (text: string) => text.replace(/\\[nlp]/g, " ").replace(/…/g, "...").replace(/--/g, " - ").replace(/\s+/g, " ").trim();

/** Os textos da camada em português: os de data/translations/pt-BR/ruby-sapphire, ou os do Emerald quando a fala é a mesma. */
function layerTexts(world: World, layer: EditionLayer, edition: EditionId): Record<string, string> {
  const folder = path.join(paths.translations, "pt-BR", "ruby-sapphire");
  const files = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith(".json")).sort() : [];
  const translated = Object.assign({}, ...files.map((file) => JSON.parse(readFileSync(path.join(folder, file), "utf8")))) as Record<string, { en: string; pt: string }>;
  const emerald = new Map(Object.entries(world.scripts.texts).map(([label, en]) => [plain(en), world.texts[label]!]));
  const names = CARTRIDGE_NAMES[edition] ?? {};
  const named = (text: string) => text.replace(/\{((?:EVIL|GOOD)_[A-Z]+)\}/g, (code, name: string) => names[name] ?? code);
  const known = (label: string, en: string) => translated[label.slice("RS_".length)]?.pt ?? emerald.get(plain(en));
  const texts = Object.fromEntries(Object.entries(layer.texts).map(([label, en]) => [label, named(known(label, en) ?? en)]));
  // sem tradução, a fala continua a do Emerald
  for (const [label, own] of Object.entries(layer.lines)) if (known(own, layer.texts[own]!)) texts[label] = texts[own]!;
  // as alunas que só o Emerald tem falam do líder de lá
  for (const [label, text] of Object.entries(world.texts)) if (label.startsWith("SootopolisCity_Gym_B1F_") && !texts[label]) texts[label] = text.replaceAll("Juan", "Wallace");
  if (edition === "ruby") texts.SlateportCity_Text_YouDroveTeamAquaAway = world.texts.SlateportCity_Text_YouDroveTeamAquaAway!.replace("Equipe Aqua", "Equipe Magma");
  return texts;
}

/** O mundo do Emerald com os mapas, os scripts e as falas da história de Ruby ou Sapphire por cima. */
function withLayer(world: World, layer: EditionLayer, edition: EditionId): World {
  const maps = { ...world.maps };
  for (const [id, { objects, ...map }] of Object.entries(layer.maps)) maps[id] = { ...maps[id], ...map, objects: objects.map(({ localId, ...object }) => ({ ...object, id: localId })) } as WorldMap;
  const { scripts } = world;
  return {
    ...world,
    maps,
    scripts: { ...scripts, scripts: { ...scripts.scripts, ...layer.scripts }, texts: { ...scripts.texts, ...layer.texts }, next: { ...scripts.next, ...layer.next } },
    texts: { ...world.texts, ...layerTexts(world, layer, edition) },
  };
}

/** Os itens do chão e os escondidos de Ruby e Sapphire nos mapas do Emerald. */
function withItems(world: World, { items, scripts }: EditionDetails): World {
  const maps = { ...world.maps };
  for (const [id, { drop, add = [] }] of Object.entries(items)) {
    const map = maps[id]!;
    maps[id] = { ...map, objects: [...map.objects.filter((object) => !drop.includes(object.script)), ...add.map((object) => ({ ...object, id: object.script }))], bgs: map.bgs.filter((bg) => !bg.flag || !drop.includes(bg.flag)) };
  }
  return { ...world, maps, scripts: { ...world.scripts, scripts: { ...world.scripts.scripts, ...scripts } } };
}

let layers: Partial<Record<EditionId, EditionLayer>> | undefined;
const editionLayer = (edition: EditionId): EditionLayer | undefined =>
  (layers ??= JSON.parse(readFileSync(path.join(paths.generatedData, "hoenn", "ruby-sapphire.json"), "utf8")) as Partial<Record<EditionId, EditionLayer>>)[edition];

const built = new WeakMap<World, Map<EditionId, World>>();

/**
 * O mundo na versão do save: os mesmos mapas e scripts do jogo de base, com os Pokémon selvagens e os scripts que mudam
 * trocados. O mundo de base nunca é mexido, e o de cada versão é montado uma vez.
 */
export function withEdition(world: World, edition: EditionId): World {
  if (edition === baseEdition(world.region)) return world;
  let versions = built.get(world);
  if (!versions) built.set(world, (versions = new Map()));
  let own = versions.get(edition);
  if (!own) {
    const diff = editionDiff(edition);
    const layer = world.region === "hoenn" ? editionLayer(edition) : undefined;
    const details = editionDetails(edition);
    const story = layer ? withLayer(world, layer, edition) : world;
    const base = details ? withItems(story, details) : story;
    // com os descritores: a caverna do Belial fica fora das listas (não é enumerável), e o { ...maps } a perderia
    const maps = Object.defineProperties({}, Object.getOwnPropertyDescriptors(base.maps)) as World["maps"];
    for (const [id, encounters] of Object.entries(diff?.encounters ?? {})) if (maps[id]) maps[id] = { ...maps[id]!, encounters };
    own = { ...base, edition, maps, scripts: { ...base.scripts, scripts: { ...base.scripts.scripts, ...diff?.scripts } } };
    versions.set(edition, own);
  }
  return own;
}

/** O mundo da região em cada versão, para o que é de todos (os selvagens do chat, por exemplo) não deixar nenhuma de fora. */
export const editionWorlds = (region: RegionId): World[] => editionsOf(region).map((edition) => withEdition(loadWorld(region), edition));
