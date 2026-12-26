import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { createImage } from "../battle-render/image.js";
import { loadWorld } from "../campaign/world.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { composeDexAreaScreen, drawScaledSilhouette, kantoMapOffset, type DexAreaScreen } from "../pokedex-render/area.js";
import { areaMarkers, sizeComparison, speciesAreas, unlockedSeviiAreas, type AreaContext } from "./dex.js";
import { decodeView, dexCryPayload, encodeView, pokedexCard, type DexView } from "./present.js";
import { paths } from "../../shared/paths.js";

const data = await GameData.load();
const maps = loadWorld().maps as unknown as AreaContext["maps"];
const dexOf = (name: string) => data.species(name.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"))?.dex;
const context = (flags: string[] = [], roamer?: AreaContext["roamer"]): AreaContext => ({ flags, maps, dexOf, roamer });

test("ÁREA: as áreas saem das tabelas de encontro do bot (GetSpeciesPokedexAreaMarkers)", () => {
  const pidgey = speciesAreas(16, context());
  assert.ok(pidgey.includes("DEX_AREA_ROUTE_1") && pidgey.includes("DEX_AREA_ROUTE_2"));
  assert.ok(!pidgey.includes("DEX_AREA_PALLET_TOWN"));
  assert.deepEqual(speciesAreas(151, context()), [], "Mew não aparece na natureza: ÁREA DESCONHECIDA");
  assert.deepEqual(speciesAreas(143, context()), [], "os Snorlax são encontros fixos, não da tabela");
  // as Sevii só contam depois de visitar a ilha (GetUnlockedSeviiAreas)
  assert.ok(!speciesAreas(95, context()).includes("DEX_AREA_SEVAULT_CANYON"));
  assert.ok(speciesAreas(95, context(["FLAG_WORLD_MAP_SEVEN_ISLAND"])).includes("DEX_AREA_SEVAULT_CANYON"));
  assert.deepEqual(unlockedSeviiAreas(["FLAG_WORLD_MAP_TWO_ISLAND"]), [false, true, false, false, false, false, false]);
  // os cães lendários: só o do jogador, ativo, onde está agora
  assert.deepEqual(speciesAreas(243, context([], { species: 243, active: true, map: "MAP_ROUTE1" })), ["DEX_AREA_ROUTE_1"]);
  assert.deepEqual(speciesAreas(244, context([], { species: 243, active: true, map: "MAP_ROUTE1" })), []);
  assert.deepEqual(speciesAreas(243, context([], { species: 243, active: false, map: "MAP_ROUTE1" })), []);
  // sAreaMarkers: sem repetir a mesma área
  assert.deepEqual(areaMarkers(["DEX_AREA_PALLET_TOWN", "DEX_AREA_PALLET_TOWN", "DEX_AREA_ROUTE_1"]), [[0, 54, 44], [2, 54, 32]]);
});

test("TAMANHO: escala e deslocamento de gPokedexEntries e a silhueta reduzida pela matriz afim", () => {
  assert.deepEqual(sizeComparison(1), { pokemonScale: 356, pokemonOffset: 16, trainerScale: 256, trainerOffset: -2 });
  assert.ok(sizeComparison(95).trainerScale > 256, "o treinador fica menor que o Onix");
  const pic = createImage(64, 64);
  pic.data.fill(255);
  const widthAt = (scale: number) => {
    const target = createImage(240, 160);
    drawScaledSilhouette(target, pic, 100, 80, scale, [82, 82, 82]);
    let count = 0;
    for (let x = 0; x < 240; x++) if (target.data[(80 * 240 + x) * 4 + 3]) count++;
    return count;
  };
  assert.equal(widthAt(256), 64);
  assert.equal(widthAt(512), 32);
  assert.equal(kantoMapOffset([true, true, true, false, false, false, false]), 4);
  assert.equal(kantoMapOffset([true, true, true, true, false, false, false]), 0);
});

const areaScreen = (extra: Partial<DexAreaScreen> = {}): DexAreaScreen => ({
  labels: { size: "TAMANHO", area: "ÁREA", unknown: "ÁREA DESCONHECIDA" },
  mon: { dex: 16, name: "PIDGEY", caught: true, types: ["normal", "flying"] },
  trainerPic: "assets/battle/firered-leafgreen/trainers/front/red.png",
  size: sizeComparison(16),
  islands: [false, false, false, false, false, false, false],
  markers: [],
  ...extra,
});

test("página ÁREA: 240x160, marcadores no mapa ou a elipse do ÁREA DESCONHECIDA", async () => {
  const unknown = await composeDexAreaScreen(areaScreen());
  assert.equal(unknown.width, 240);
  assert.equal(unknown.height, 160);
  const marked = await composeDexAreaScreen(areaScreen({ markers: areaMarkers(["DEX_AREA_PALLET_TOWN"]) }));
  // o marcador de Pallet Town: sprite em (104, 32 + 4 * 8) + (54, 44)
  const at = ((32 + 32 + 44 + 3) * 240 + 104 + 54 + 3) * 4;
  assert.notDeepEqual([...marked.data.subarray(at, at + 3)], [...unknown.data.subarray(at, at + 3)]);
  // a elipse em (136 + 4, 64 + 28) só aparece sem área
  const ellipse = ((64 + 36) * 240 + 136 + 8) * 4;
  assert.notDeepEqual([...marked.data.subarray(ellipse, ellipse + 3)], [...unknown.data.subarray(ellipse, ellipse + 3)]);
  // sem o {START}GRITO nem o {B}VOLTAR: a barra de baixo fica toda na cor dela (os botões Grito e Ficha da mensagem)
  const bar = [...unknown.data.subarray(144 * 240 * 4, 144 * 240 * 4 + 3)];
  for (let y = 144; y < 160; y++) for (let x = 0; x < 240; x++) assert.deepEqual([...unknown.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 3)], bar, "dica desenhada em " + x + "," + y);
});

test("grito: um .wav do decomp para cada um dos 386, só de quem já foi visto", async () => {
  for (const dex of [1, 122, 201, 386]) {
    const file = paths.resolve("assets/pokedex/cries/" + String(dex).padStart(3, "0") + ".wav");
    assert.ok(existsSync(file), file);
    assert.equal(readFileSync(file).subarray(0, 4).toString("ascii"), "RIFF");
  }
  const container = {
    gameData: data,
    pokedex: { get: async () => ({ seen: new Set([25]), caught: new Set<number>() }), markCaught: async () => {} },
    pokemon: { ownedSpecies: async () => new Set<number>() },
  } as unknown as Container;
  const cry = await dexCryPayload(container, "u", 25);
  assert.equal(cry.files.length, 1);
  assert.match(cry.content, /Pikachu/);
  assert.equal((await dexCryPayload(container, "u", 26)).files.length, 0);
});

test("página da espécie: quem joga LeafGreen lê o texto do LeafGreen", async () => {
  const text = await Translations.load();
  const read: (string | undefined)[] = [];
  const speciesFlavor = text.speciesFlavor.bind(text);
  text.speciesFlavor = (...args) => {
    const flavor = speciesFlavor(...args);
    read.push(flavor);
    return flavor;
  };
  const sprites = await SpriteRepository.load();
  const open = async (state: { edition?: string }) => {
    const container = {
      gameData: data, text, sprites, config: { discord: { prefix: "." } }, campaigns: { get: async () => ({ state: { flags: [], ...state } }) },
      pokedex: { get: async () => ({ seen: new Set([1]), caught: new Set([1]) }), markCaught: async () => {} },
      pokemon: { ownedSpecies: async () => new Set([1]), page: async () => ({ items: [], total: 0 }) },
    } as unknown as Container;
    await pokedexCard(container, "u", "Treinador", { screen: "entry", dex: 1, from: null });
    return read.pop();
  };
  assert.match((await open({ edition: "leafgreen" }))!, /semente estranha/);
  assert.match((await open({ edition: "firered" }))!, /Desde o dia em que este Pokémon nasce/);
  assert.equal(await open({}), await open({ edition: "firered" }), "quem ainda não escolheu lê o do FireRed");
});

test("página da espécie: Ficha, Área e tamanho e Grito, e a página ÁREA volta pelo customId", async () => {
  const views: DexView[] = [
    { screen: "area", dex: 25, from: { screen: "list", order: "numerical", cursor: 24 } },
    { screen: "area", dex: 151, from: null },
  ];
  for (const view of views) assert.deepEqual(decodeView(encodeView(view).map(String)), view);
  const seen = new Set([1, 16, 25, 151]);
  const caught = new Set([16, 25]);
  const container = {
    gameData: data,
    text: await Translations.load(),
    sprites: await SpriteRepository.load(),
    config: { discord: { prefix: "." } },
    pokedex: { get: async () => ({ seen, caught }), markCaught: async () => {} },
    pokemon: { ownedSpecies: async () => caught, page: async () => ({ items: [], total: 0 }) },
  } as unknown as Container;
  for (const view of [...views, { screen: "entry", dex: 25, from: null } as DexView]) {
    const card = await pokedexCard(container, "u", "Treinador", view);
    const json = JSON.stringify(card.components.map((component) => component.toJSON()));
    for (const label of ["Ficha", "Área e tamanho", "Grito"]) assert.match(json, new RegExp(label));
    assert.match(json, /"custom_id":"dex:u:cry:\d+"/);
    const ids = [...json.matchAll(/"custom_id":"([^"]+)"/g)].map((match) => match[1]!);
    assert.equal(new Set(ids).size, ids.length, ids.join(" "));
  }
});
