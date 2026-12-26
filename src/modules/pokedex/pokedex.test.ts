import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { GameData } from "../gamedata/GameData.js";
import { encodeText, measureText } from "../battle-render/font.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeDexScreen, dexListTop, wrapFlavor } from "../pokedex-render/index.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { dexCategory, formatHeight, formatWeight, habitatPages, hasPokedex, kantoCount, nationalCount, orderedRows, pokedexFlags } from "./dex.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { cardOptions } from "../battle/BattleService.js";
import type { BattleView } from "../../domain/battle/types.js";
import { DEX_TEXT, decodeView, dexMenu, dexSelection, dexSprite, encodeView, menuStep, pokedexCard, type DexView } from "./present.js";

const data = await GameData.load();
const species = (dex: number) => data.species(dex);
const flags = (seen: number[], caught: number[]) => ({ seen: new Set([...seen, ...caught]), caught: new Set(caught) });

test("Pokédex: visto na batalha, capturado ao entrar no time e continua capturado depois de evoluir", async () => {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const pokedex = new PokedexRepository(db);
  const game = new TrainerService(data, trainers, pokemon, new BagRepository(db));
  await game.register("a", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const { owned } = await game.addPokemon("a", createPokemon(data, { species: 10, level: 5, versionGroup: "firered-leafgreen", otId: 1, shiny: false }, seededRng(1)), null);
  const container = { pokemon, pokedex } as unknown as Container;
  await pokedex.markSeen("a", [16, 19, 16, 0]);
  let dex = await pokedexFlags(container, "a");
  assert.deepEqual([...dex.seen].sort((x, y) => x - y), [10, 16, 19]);
  assert.deepEqual([...dex.caught], [10]);
  assert.deepEqual([...(await pokedex.get("a")).caught], [10], "o capturado fica gravado na tabela");
  await pokemon.update(owned.id, { ...owned.data, species: 11 });
  dex = await pokedexFlags(container, "a");
  assert.deepEqual([...dex.caught].sort((x, y) => x - y), [10, 11]);
  await pokedex.markSeen("a", [11]);
  assert.equal((await pokedex.get("a")).caught.has(11), true, "ver de novo não apaga o capturado");
  assert.equal(kantoCount(new Set([1, 151, 152, 386])), 2);
});

test("HandleSetPokedexFlag: o Unown e o Spinda guardam a personalidade do primeiro visto, e a primeira captura troca pela do capturado", async () => {
  const db = await openDatabase("file::memory:");
  await new TrainerService(data, new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db)).register("a", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const pokedex = new PokedexRepository(db);
  // FLAG_SET_SEEN (battle_main.c:2611): o primeiro visto fica; ver outro depois não troca
  await pokedex.markSeen("a", [{ species: 327, personality: 0xfedcba98 }, { species: 201, personality: 0x01 }, { species: 16, personality: 0x1234 }]);
  await pokedex.markSeen("a", [{ species: 327, personality: 0x11111111 }, 201]);
  let flags = await pokedex.get("a");
  assert.deepEqual([...flags.personalities!].sort(([x], [y]) => x - y), [[201, 0x01], [327, 0xfedcba98]], "só o Unown e o Spinda guardam, e a u32 volta sem sinal");
  // FLAG_SET_CAUGHT (battle_script_commands.c:9657): a primeira captura troca; a segunda não
  await pokedex.markCaught("a", [{ species: 327, personality: 0x22222222 }]);
  await pokedex.markCaught("a", [{ species: 327, personality: 0x33333333 }]);
  // GetSetPokedexFlag sem personalidade (ovo, evolução, presente): a guardada fica
  await pokedex.markCaught("a", [201]);
  flags = await pokedex.get("a");
  assert.equal(flags.personalities!.get(327), 0x22222222);
  assert.equal(flags.personalities!.get(201), 0x01);
  assert.deepEqual([...flags.caught].sort((x, y) => x - y), [201, 327]);
});

test("batalha: o Spinda que aparece registra a personalidade dele na Pokédex (FLAG_SET_SEEN, battle_main.c:2611)", async () => {
  const db = await openDatabase("file::memory:");
  await new TrainerService(data, new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db)).register("a", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const pokedex = new PokedexRepository(db);
  const container = { pokedex, pokemon: { ownedSpecies: async () => new Set<number>() } } as unknown as Container;
  const view = { foe: { species: 327, personality: 0x0badcafe }, safari: undefined } as unknown as BattleView;
  await cardOptions(container, "a", JSON.stringify({ versionGroup: "firered-leafgreen" }), view);
  assert.equal((await pokedex.get("a")).personalities?.get(327), 0x0badcafe);
});

test("pic da Pokédex (DexScreen_GetDefaultPersonality): Unown na letra e Spinda com as manchas guardadas; sem o dado, o sprite padrão", async () => {
  const container = { sprites: await SpriteRepository.load() } as unknown as Container;
  const stored = { seen: new Set([201, 327]), caught: new Set<number>(), personalities: new Map([[201, 0x01], [327, 0x89abcdef]]) };
  const unown = dexSprite(container, stored, 201);
  assert.match(unown.pic ?? "", /0201-unown[\\/]b[\\/]firered-leafgreen[\\/]front\.png$/);
  assert.match(unown.icon ?? "", /0201-unown[\\/]b[\\/]icon\.png$/, "o ícone da página ÁREA também (ListMenu_DrawMonIconGraphics)");
  assert.match(dexSprite(container, stored, 327).pic ?? "", /0327-spinda[\\/]default[\\/]firered-leafgreen[\\/]front\.png#spinda=89abcdef$/);
  const old = { seen: new Set([201, 327]), caught: new Set<number>() };
  assert.match(dexSprite(container, old, 201).pic ?? "", /0201-unown[\\/]a[\\/]firered-leafgreen[\\/]front\.png$/);
  assert.match(dexSprite(container, old, 327).pic ?? "", /0327-spinda[\\/]default[\\/]firered-leafgreen[\\/]front\.png$/);
});

test("pic da Pokédex: o Deoxys é Attack no FireRed e Defense no LeafGreen", async () => {
  const container = { sprites: await SpriteRepository.load() } as unknown as Container;
  const seen = flags([386], []);
  assert.match(dexSprite(container, seen, 386, "firered-leafgreen", "firered").pic ?? "", /0386-deoxys[\\/]attack[\\/]firered-leafgreen[\\/]front\.png$/);
  const leafGreen = dexSprite(container, seen, 386, "firered-leafgreen", "leafgreen");
  assert.match(leafGreen.pic ?? "", /0386-deoxys[\\/]defense[\\/]firered-leafgreen[\\/]front\.png$/);
  assert.match(leafGreen.icon ?? "", /0386-deoxys[\\/]defense[\\/]icon\.png$/);
});

test("os textos do FireRed e do LeafGreen cabem todos nas 4 linhas de 232 pixels da página", async () => {
  const text = await Translations.load();
  const fonts = await (await loadDefaultBattleAssets()).fontSet("firered-leafgreen");
  const fits = (line: string) => measureText(encodeText(line, fonts.charmap), fonts.faces, "normal") <= 232;
  const cut = (edition: "firered" | "leafgreen") =>
    data.allSpecies.filter((entry) => {
      const lines = wrapFlavor(text.speciesFlavor(entry, "kanto", edition) ?? "", fits);
      return !lines.length || lines.length > 4 || !lines.every(fits);
    });
  assert.equal(data.allSpecies.length, 386);
  for (const edition of ["firered", "leafgreen"] as const) assert.deepEqual(cut(edition).map((entry) => entry.dex + " " + entry.name), [], edition);
});

test("listas: numérica até o último visto, A a Z dos vistos, tipo/leves/menores só capturados", () => {
  const f = flags([4, 16, 25], [1, 129]);
  const numerical = orderedRows("numerical", f, species);
  assert.equal(numerical.length, 129);
  assert.deepEqual(numerical.slice(0, 4).map((row) => [row.dex, row.seen, row.caught]), [[1, true, true], [2, false, false], [3, false, false], [4, true, false]]);
  assert.deepEqual(orderedRows("atoz", f, species).map((row) => row.dex), [1, 4, 129, 16, 25]);
  assert.deepEqual(orderedRows("type", f, species).map((row) => row.dex), [129, 1]);
  assert.deepEqual(orderedRows("lightest", f, species).map((row) => row.dex), [1, 129]);
  assert.deepEqual(orderedRows("smallest", f, species).map((row) => row.dex), [1, 129]);
  assert.deepEqual(orderedRows("numerical", flags([], []), species), []);
});

test("mais leves e menores: empates na ordem de gPokedexOrder_Weight e gPokedexOrder_Height (pokedex_orders.h), não na do número", () => {
  const national = { ...flags([], [10, 13, 172, 188, 200, 358]), national: true };
  assert.deepEqual(orderedRows("lightest", national, species).map((row) => row.dex).filter((dex) => [188, 200, 358].includes(dex)), [200, 358, 188], "Misdreavus, Chimecho e Skiploom, os três com 1,0 kg");
  assert.deepEqual(orderedRows("smallest", national, species).map((row) => row.dex).filter((dex) => [10, 13, 172].includes(dex)), [13, 172, 10], "Weedle, Pichu e Caterpie, os três com 0,3 m");
  assert.deepEqual(orderedRows("smallest", flags([], [10, 13]), species).map((row) => row.dex), [13, 10]);
});

test("habitats: só as páginas com algum visto e só os de Kanto", () => {
  const forest = habitatPages(1, flags([10, 12], []));
  assert.deepEqual(forest.map((page) => page.mons), [[10, 12]]);
  assert.deepEqual(habitatPages(0, flags([], [])), []);
  const menu = dexMenu(flags([10], []));
  assert.equal(menu.find((item) => item.label === "Florestas")?.locked, false);
  assert.equal(menu.find((item) => item.label === "Campos")?.locked, true);
});

test("página da espécie: metros e quilos, categoria e ????? sem capturar", () => {
  assert.equal(formatHeight(7, true), "0,7 m");
  assert.equal(formatWeight(69, true), "6,9 kg");
  assert.equal(formatHeight(7, false), "??,? m");
  assert.equal(formatWeight(69, false), "???,? kg");
  assert.equal(dexCategory("Pokémon Semente", true), "POKéMON SEMENTE");
  assert.equal(dexCategory("Pokémon Semente", false), "POKéMON ?????");
  assert.deepEqual(wrapFlavor("um dois tres quatro", (line) => line.length <= 8), ["um dois", "tres", "quatro"]);
});

test("índice: o cursor pula cabeçalhos e a tela volta igual pelo customId", () => {
  const menu = dexMenu(flags([], []));
  assert.equal(menuStep(menu, 1, -1), 1);
  assert.equal(menuStep(menu, 1, 1), 3);
  assert.equal(dexListTop(0, 151), 0);
  assert.equal(dexListTop(150, 151), 142);
  for (const view of [
    { screen: "menu", cursor: 5 },
    { screen: "list", order: "type", cursor: 12 },
    { screen: "habitat", habitat: 3, page: 4, slot: 2 },
    { screen: "entry", dex: 25, from: { screen: "list", order: "numerical", cursor: 24 } },
    { screen: "entry", dex: 10, from: { screen: "habitat", habitat: 1, page: 0, slot: 0 } },
    { screen: "entry", dex: 7, from: null },
  ] as const) {
    assert.deepEqual(decodeView(encodeView(view).map(String)), view);
  }
});

test("tela da Pokédex: 240x160 com a página da espécie", async () => {
  const image = await composeDexScreen({
    mode: "entry",
    labels: { height: "ALT.", weight: "PESO" },
    mon: { dex: 25, name: "PIKACHU", caught: true, category: "POKéMON RATO", height: "0,4 m", weight: "6,0 kg", flavor: "Tem pequenas bolsas elétricas nas duas bochechas." },
  });
  assert.equal(image.width, 240);
  assert.equal(image.height, 160);
});

test("Pokédex sem as dicas do GBA: a barra de baixo fica só na cor dela em todas as telas", async () => {
  assert.doesNotMatch(JSON.stringify(DEX_TEXT), /\{(A|B|START|SELECT|UPDOWN|LEFTRIGHT|DPAD)\}/);
  const mon = { dex: 25, name: "PIKACHU", caught: true };
  const screens = await Promise.all([
    composeDexScreen({ mode: "menu", title: DEX_TEXT.title, items: dexMenu({ seen: new Set([25]), caught: new Set([25]), national: false }), cursor: 1, seen: 1, owned: 1, labels: { seen: DEX_TEXT.seen, owned: DEX_TEXT.owned } }),
    composeDexScreen({ mode: "list", title: DEX_TEXT.list, cursor: 0, rows: [{ dex: 25, name: "PIKACHU", caught: true, types: ["electric"] }] }),
    composeDexScreen({ mode: "habitat", title: "POKéMON dos campos", pageLabel: DEX_TEXT.page(1, 2), cursor: 0, previous: false, next: true, mons: [mon] }),
    composeDexScreen({ mode: "entry", labels: { height: DEX_TEXT.height, weight: DEX_TEXT.weight }, mon: { ...mon, category: "POKéMON RATO", height: "0,4 m", weight: "6,0 kg" } }),
  ]);
  for (const image of screens) {
    // as dicas ficavam em y 146-158 (keypad_icons de 12 px); a seta de rolar da lista (200,141) passa um pouco da linha 144
    const bar = [...image.data.subarray(150 * 240 * 4, 150 * 240 * 4 + 3)];
    for (let y = 150; y < 160; y++) for (let x = 0; x < 240; x++) assert.deepEqual([...image.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 3)], bar, "dica desenhada em " + x + "," + y);
  }
});

test("cartão da Pokédex: nenhum customId repetido em nenhuma tela (o Discord recusa)", async () => {
  const seen = new Set([1, 10, 11, 12, 16, 25, 151]);
  const caught = new Set([10, 25]);
  const container = {
    gameData: data,
    text: await Translations.load(),
    sprites: await SpriteRepository.load(),
    config: { discord: { prefix: "." } },
    pokedex: { get: async () => ({ seen, caught }), markCaught: async () => {} },
    pokemon: { ownedSpecies: async () => caught, page: async () => ({ items: [], total: 0 }) },
  } as unknown as Container;
  const views: DexView[] = [
    { screen: "menu", cursor: 1 },
    { screen: "list", order: "numerical", cursor: 0 },
    { screen: "list", order: "numerical", cursor: 150 },
    { screen: "list", order: "type", cursor: 0 },
    { screen: "habitat", habitat: 1, page: 0, slot: 0 },
    { screen: "habitat", habitat: 8, page: 7, slot: 0 },
    { screen: "entry", dex: 25, from: { screen: "list", order: "type", cursor: 1 } },
    { screen: "entry", dex: 151, from: null },
  ];
  for (const view of views) {
    const card = await pokedexCard(container, "u", "Treinador", view);
    const json = JSON.stringify(card.components.map((component) => component.toJSON()));
    const ids = [...json.matchAll(/"custom_id":"([^"]+)"/g)].map((match) => match[1]!);
    assert.equal(new Set(ids).size, ids.length, JSON.stringify(view) + ": " + ids.join(" "));
    for (const id of ids) {
      assert.ok(id.length <= 100, id);
      const args = id.split(":").slice(2);
      if (args[0] !== "s" && args[0] !== "noop") assert.ok(decodeView(args), id);
    }
  }
});

test("habitat dos campos com a Pokédex completa: são 27 páginas, e o Ver mais do select leva às que passam de 25", async () => {
  const all = new Set(Array.from({ length: 386 }, (_, index) => index + 1));
  const container = {
    gameData: data,
    text: await Translations.load(),
    sprites: await SpriteRepository.load(),
    config: { discord: { prefix: "." } },
    pokedex: { get: async () => ({ seen: all, caught: all }), markCaught: async () => {} },
    pokemon: { ownedSpecies: async () => all, page: async () => ({ items: [], total: 0 }) },
    campaigns: { get: async () => ({ state: { flags: ["FLAG_SYS_NATIONAL_DEX"] } }) },
  } as unknown as Container;
  const fields = await pokedexFlags(container, "u");
  const pages = habitatPages(0, fields).map((page) => String(page.index));
  assert.ok(pages.length > 25);
  const turn = async (view: DexView) => {
    type Node = { custom_id?: string; options?: { value: string; default?: boolean }[]; components?: Node[] };
    const find = (nodes: Node[]): Node | undefined => nodes.map((node) => (node.custom_id?.startsWith("dex:u:s:hpage") ? node : find(node.components ?? []))).find(Boolean);
    const menu = find((await pokedexCard(container, "u", "Treinador", view)).components.map((component) => component.toJSON() as Node))!;
    return { kind: menu.custom_id!.slice("dex:u:s:".length), options: menu.options! };
  };
  const first = await turn({ screen: "habitat", habitat: 0, page: 3, slot: 1 });
  assert.equal(first.options.length, 25);
  const more = await dexSelection(container, "u", first.kind, first.options.at(-1)!.value);
  assert.deepEqual(more, { screen: "habitat", habitat: 0, page: 3, slot: 1, part: 1 }, "o Ver mais não sai da página aberta");
  const second = await turn(more);
  assert.deepEqual([...first.options.slice(0, -1), ...second.options.slice(0, -1)].map((option) => option.value), pages);
  const last = await turn({ screen: "habitat", habitat: 0, page: Number(pages.at(-1)), slot: 0 });
  assert.equal(last.options.find((option) => option.default)?.value, pages.at(-1), "na última página o select já abre nela");
});

test("National Dex: a ordem nacional vai até o 386, as buscas incluem Johto e Hoenn e sem ela tudo para no 151", () => {
  const kanto = flags([1, 152, 250], [1, 152, 250]);
  const national = { ...kanto, national: true };
  assert.deepEqual(orderedRows("numerical", kanto, species).length, 1);
  assert.deepEqual(orderedRows("national", national, species).length, 250);
  assert.deepEqual(orderedRows("numerical", national, species).length, 1, "a ordem de Kanto continua nos 151");
  assert.deepEqual(orderedRows("type", kanto, species).map((row) => row.dex), [1]);
  assert.deepEqual(orderedRows("type", national, species).map((row) => row.dex).sort((a, b) => a - b), [1, 152, 250]);
  assert.deepEqual(orderedRows("atoz", national, species).map((row) => row.dex), [1, 152, 250]);
  assert.equal(nationalCount(new Set([1, 151, 152, 386, 387])), 4);
  const habitat = (set: typeof kanto) => dexMenu(set).filter((item) => item.action?.kind === "habitat" && !item.locked).length;
  assert.ok(habitat(national) >= habitat(kanto));
  assert.ok(habitatPages(8, { ...flags([250], []), national: true }).some((page) => page.mons.includes(250)), "Ho-Oh nos raros");
  assert.equal(habitatPages(8, flags([250], [])).length, 0);
  assert.deepEqual(dexMenu(national).filter((item) => item.action?.kind === "order").map((item) => item.label).slice(0, 2), ["NUMÉRICA: KANTO", "NUMÉRICA: NACIONAL"]);
});

test("Pokédex trancada: só abre depois que o Prof. Oak entrega (FLAG_SYS_POKEDEX_GET)", async () => {
  const flags: string[] = [];
  const container = { campaigns: { get: async (userId: string) => (userId === "ash" ? { state: { flags } } : undefined) } } as unknown as Container;
  assert.equal(await hasPokedex(container, "ash"), false, "começou a campanha mas ainda não levou o Oak's Parcel");
  assert.equal(await hasPokedex(container, "misty"), false, "sem campanha também não tem");
  flags.push("FLAG_SYS_POKEDEX_GET");
  assert.equal(await hasPokedex(container, "ash"), true);
});
