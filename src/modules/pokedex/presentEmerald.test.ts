import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import type { EditionId } from "../../domain/games.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { inDex, shownNumber } from "./dex.js";
import { decodeEmeraldView, emeraldDexCard, emeraldDexSelection, emeraldFilter, encodeEmeraldView, type EmeraldDexView } from "./presentEmerald.js";

const data = await GameData.load();
const [text, sprites] = await Promise.all([Translations.load(), SpriteRepository.load()]);
const [TREECKO, TORCHIC, PIKACHU, BULBASAUR] = [252, 255, 25, 1] as const;

const container = (seen: number[], caught: number[], national = false) =>
  ({
    gameData: data,
    text,
    sprites,
    config: { discord: { prefix: "." } },
    campaigns: { get: async () => ({ state: { flags: national ? ["FLAG_SYS_NATIONAL_DEX"] : [], vars: {}, map: "MAP_LITTLEROOT_TOWN", player: { x: 5, y: 5 } } }) },
    trainers: { find: async () => ({ gender: "female" }) },
    pokedex: { get: async () => ({ seen: new Set([...seen, ...caught]), caught: new Set(caught) }), markCaught: async () => {} },
    pokemon: { ownedSpecies: async () => new Set(caught), page: async () => ({ items: [], total: 0 }) },
  }) as unknown as Container;
const flags = (national = false) => ({ seen: new Set<number>(), caught: new Set<number>(), national });
const open = async (box: Container, view: EmeraldDexView) => JSON.stringify((await emeraldDexCard(box, "123456789012345678", "MAY", view)).components.map((component) => component.toJSON()));
const ids = (json: string) => [...json.matchAll(/"custom_id":"([^"]+)"/g)].map((match) => match[1]!);

test("Pokédex do Emerald: cada tela abre, sem customId repetido nem longo, e volta pelo customId", async () => {
  const filter = emeraldFilter(flags(true));
  const search = { screen: "search", filter: { ...filter, type1: 10 }, back: filter, backCursor: 385 } as const;
  const views: EmeraldDexView[] = [
    { screen: "list", filter, cursor: 0 },
    { screen: "list", filter: { ...filter, results: true, name: 7 }, cursor: 1 },
    ...(["entry", "area", "cry", "size"] as const).map((screen): EmeraldDexView => ({ screen, dex: TREECKO, filter })),
    { ...search, tab: "search", field: "type1" },
    { ...search, tab: "shift", field: "order" },
  ];
  for (const view of views) {
    assert.deepEqual(decodeEmeraldView(encodeEmeraldView(view).map(String), flags(true)), view);
    const found = ids(await open(container([PIKACHU, TORCHIC], [TREECKO], true), view));
    assert.equal(new Set(found).size, found.length, found.join(" "));
    for (const id of found) assert.ok(id.length <= 100, id);
  }
  assert.equal(decodeEmeraldView(["l", "0", "3"], flags()).screen, "list", "o botão de uma Pokédex de Kanto abre a lista");
});

test("Pokédex do Emerald: os selects guardam a lista de onde saíram", () => {
  const filter = { ...emeraldFilter(flags()), order: 3 };
  const list = encodeEmeraldView({ screen: "list", filter, cursor: 4 }).join(":");
  assert.deepEqual(emeraldDexSelection("mon:" + list, "255", flags()), { screen: "entry", dex: TORCHIC, filter });
  assert.deepEqual(emeraldDexSelection("page:" + list, "20", flags()), { screen: "list", filter, cursor: 20 });
  const search: EmeraldDexView = { screen: "search", tab: "search", field: "color", filter, back: filter, backCursor: 0 };
  const state = encodeEmeraldView(search).join(":");
  assert.deepEqual(emeraldDexSelection("option:" + state, "2", flags()), { ...search, filter: { ...filter, color: 2 } });
  assert.deepEqual(emeraldDexSelection("field:" + state, "4", flags()), { ...search, field: "type1" });
});

test("Pokédex do Emerald: a busca sem resultado fica na tela dela, e o TAMANHO só abre para quem foi capturado", async () => {
  const filter = emeraldFilter(flags());
  const empty = await open(container([TORCHIC], [TREECKO]), { screen: "list", filter: { ...filter, results: true, name: 9 }, cursor: 0 });
  assert.match(empty, /Fazer a busca/);
  const some = await open(container([TORCHIC], [TREECKO]), { screen: "list", filter: { ...filter, results: true, name: 7 }, cursor: 0 });
  assert.match(some, /Nº 001 Treecko.*Nº 004 Torchic/);
  assert.match(some, /Lista completa/);
  const size = (json: string) => (JSON.parse(json) as { components?: { components?: { label?: string; disabled?: boolean }[] }[] }[]).flatMap((card) => card.components ?? []).flatMap((line) => line.components ?? []).find((item) => item.label === "Tamanho")?.disabled;
  assert.equal(size(await open(container([TORCHIC], [TREECKO]), { screen: "entry", dex: TORCHIC, filter })), true);
  assert.equal(size(await open(container([TORCHIC], [TREECKO]), { screen: "entry", dex: TREECKO, filter })), false);
});

test("Pokédex do Emerald: cada versão lê o seu texto, e quem ainda não escolheu lê o do Emerald", async () => {
  const read = async (edition?: EditionId) => {
    const shown: (string | undefined)[] = [];
    const own = Object.assign(Object.create(text) as Translations, {
      speciesFlavor: (...args: Parameters<Translations["speciesFlavor"]>) => {
        shown.push(text.speciesFlavor(...args));
        return shown.at(-1);
      },
    });
    const state = { region: "hoenn", flags: [], vars: {}, map: "MAP_LITTLEROOT_TOWN", player: { x: 5, y: 5 }, ...(edition ? { edition } : {}) };
    const box = { ...container([], [PIKACHU]), text: own, campaigns: { get: async () => ({ state }) } } as unknown as Container;
    await open(box, { screen: "entry", dex: PIKACHU, filter: emeraldFilter(flags()) });
    assert.equal(shown.length, 1);
    return shown[0]!;
  };
  assert.match(await read("ruby"), /Berry escurecida/);
  assert.match(await read("sapphire"), /acorda sonolento/);
  assert.match(await read("emerald"), /equivale à de um raio/);
  assert.equal(await read(), await read("emerald"));
});

test("Pokédex do Emerald: sem a National Dex só as de Hoenn, com o número de lá", () => {
  const species = (dex: number) => data.species(dex)!;
  assert.deepEqual([TREECKO, PIKACHU, BULBASAUR].map((dex) => inDex(flags(), species(dex), "emerald")), [true, true, false]);
  assert.deepEqual([TREECKO, PIKACHU, BULBASAUR].map((dex) => inDex(flags(), species(dex), "firered-leafgreen")), [false, true, true]);
  assert.ok(inDex(flags(true), species(BULBASAUR), "emerald"));
  assert.equal(shownNumber(flags(), species(TREECKO), "emerald"), 1);
  assert.equal(shownNumber(flags(true), species(TREECKO), "emerald"), TREECKO);
  assert.equal(shownNumber(flags(), species(PIKACHU), "firered-leafgreen"), PIKACHU);
});
