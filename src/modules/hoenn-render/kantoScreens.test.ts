import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { composeBagScreen } from "../bag-render/index.js";
import { createImage, fillRect, type RgbaImage } from "../battle-render/image.js";
import { drawMessageWindow } from "../battle-render/dialogue.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";
import { composeWallClock } from "../clock-render/index.js";
import { composeCreditsFrames } from "../credits-render/index.js";
import { composeDiplomaScreen } from "../diploma-render/index.js";
import { renderHatchClip } from "../egg/hatchScene.js";
import { composeHofFrames, composeHofPcScreen, type HofMon } from "../hall-of-fame-render/index.js";
import { composeMailboxScreen, composeMailScreen, MAIL_ITEMS } from "../mail-render/index.js";
import { composePartyScreen } from "../party-render/index.js";
import { composePcScreen, type PcMon } from "../pc-render/index.js";
import { composeItemPcScreen, composePcFieldScreen, drawMultichoice } from "../pc-render/menus.js";
import { composeDexAreaScreen } from "../pokedex-render/area.js";
import { composeDexScreen } from "../pokedex-render/index.js";
import { composeRegionMap } from "../region-map-render/index.js";
import { composeShopScreen } from "../shop-render/index.js";
import { composeTradeScreen, type TradeMon } from "../trade-render/index.js";
import { sceneObjects } from "../campaign/script.js";
import { newGame } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";

/**
 * As telas de Kanto pixel a pixel: o sha256 de cada tela desenhada antes de existirem as do Emerald. As telas do
 * Emerald entram pelo versionGroup e não podem mudar nenhuma destas.
 */
const REFERENCE = JSON.parse(readFileSync(path.join(import.meta.dirname, "kantoScreens.reference.json"), "utf8")) as Record<string, string>;

const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const base = () => {
  const image = createImage(240, 160);
  fillRect(image, 0, 0, 240, 160, [10, 120, 60]);
  return image;
};
const icon = (dex: string) => "assets/pc/icons/" + dex + ".png";
const pcMon = (name: string, level: number, extra: Partial<PcMon> = {}): PcMon => ({ name, speciesName: name, level, gender: "male", icon: icon("0025"), ...extra });
const hofMon = (species: number, name: string): HofMon => ({ species, nickname: name, speciesName: name.toUpperCase(), gender: "female", level: 50 + species, otId: 12345 });
const tradeMon = (extra: Partial<TradeMon> = {}): TradeMon => ({ species: 6, name: "Charizard", level: 36, gender: "male", icon: icon("0006"), moves: ["Flamethrower", "Slash"], ...extra });
const world = loadWorld();

const SCREENS: Record<string, () => Promise<RgbaImage | RgbaImage[]>> = {
  message: async () => {
    const assets = await loadDefaultBattleAssets();
    const image = base();
    await drawMessageWindow(image, assets, await assets.fontSet("firered-leafgreen"), "Uma fala de duas\nlinhas no campo.");
    return image;
  },
  multichoice: async () => {
    const image = base();
    await drawMultichoice(image, { x: 19, y: 6, options: ["SIM", "NÃO", "TALVEZ"], cursor: 1 });
    return image;
  },
  shop: () => {
    const state = newGame();
    state.map = "MAP_PEWTER_CITY_MART";
    state.player = { x: 4, y: 3, facing: "left", elevation: 3 };
    const items = ["poke-ball", "potion", "antidote", "repel", "awakening", "burn-heal", "ice-heal"].map((name, index) => ({ name, displayName: name, price: 200 + index * 100, description: "A descrição do item " + name + "." }));
    return composeShopScreen({ world, scene: { map: state.map, player: { x: 4, y: 3, facing: "left" }, objects: sceneObjects(world, state) }, female: true, money: 3075, items, cursor: 5 });
  },
  "bag-items": () => composeBagScreen({ versionGroup: "firered-leafgreen", gender: "female", pocket: "items", items: [{ name: "potion", displayName: "Potion", quantity: 5 }], cursor: 0, scroll: 0, description: "Recupera 20 PS." }),
  party: () => composePartyScreen({ versionGroup: "firered-leafgreen", party: [{ species: 25, name: "Pikachu", level: 20, gender: "male", hp: 20, maxHp: 40, status: null }, { species: 1, name: "Bulbasaur", level: 9, gender: "female", hp: 0, maxHp: 30, status: null }], cursor: 1 }),
  "pc-box": () => composePcScreen({ box: { name: "CAIXA 1", wallpaper: 5, mons: [pcMon("Pidgey", 3, { heldItem: "Potion", pic: "assets/egg/front.png" }), null, pcMon("Rattata", 4)] }, party: [pcMon("Charmander", 7)], showParty: false, cursor: { area: "box", index: 0 } }),
  "pc-party": () => composePcScreen({ box: { name: "KANTO", wallpaper: 13, mons: [] }, party: [pcMon("Charmander", 7), pcMon("Pidgey", 9)], showParty: true, cursor: { area: "party", index: 1 } }),
  "pc-field": () => composePcFieldScreen({ base: base(), message: "Acessar qual PC?", menu: { left: 1, top: 1, minWidth: 13, options: ["PC DE ALGUÉM", "PC DE ASH", "DESLIGAR"], cursor: 1 } }),
  "item-pc": () => composeItemPcScreen({ items: ["potion", "antidote", "repel"].map((name, index) => ({ name, displayName: name, quantity: index + 1, description: "Descrição." })), cursor: 1, submenu: { options: ["RETIRAR", "DAR"], cursor: 0 }, message: "ANTIDOTE\nselecionado." }),
  ...Object.fromEntries(MAIL_ITEMS.map((item) => [item, () => composeMailScreen({ item, gender: "male", icon: icon("0025"), message: { words: ["OLÁ", "AMIGO", "VAMOS", "BATALHAR", "", "", "HOJE", "", "SIM"], author: "RED" } })])),
  mailbox: () => composeMailboxScreen({ base: base(), authors: ["RED", "BLUE", "LEAF"], cursor: 2 }),
  "hof-pc": () => composeHofPcScreen({ team: [hofMon(6, "Charizard"), hofMon(25, "Pikachu")], number: 3, selected: 1 }),
  "hof-frames": async () => (await composeHofFrames({ team: [hofMon(6, "Charizard"), hofMon(25, "Pikachu"), hofMon(9, "Blastoise"), hofMon(3, "Venusaur")], player: { name: "RED", female: false, trainerId: 1234, playMinutes: 754 } })).map((frame) => frame.image),
  "diploma-kanto": () => composeDiplomaScreen({ playerName: "RED" }),
  "diploma-national": () => composeDiplomaScreen({ playerName: "LEAF", national: true }),
  credits: async () => (await composeCreditsFrames(world, true)).filter((_, index) => index % 9 === 0).map((frame) => frame.image),
  trade: () => composeTradeScreen({ sides: [{ name: "Red", party: [tradeMon(), tradeMon({ level: 5, heldItem: "potion" })] }, { name: "Blue", party: [tradeMon({ gender: "female" })], selected: 0 }], message: "Escolha um POKéMON." }),
  "dex-menu": () => composeDexScreen({ mode: "menu", title: "POKéDEX", items: [{ label: "LISTA", header: true }, { label: "NUMÉRICA", icon: "numerical" }], cursor: 1, seen: 12, owned: 3, labels: { seen: "Vistos:", owned: "Capturados:" } }),
  "dex-list": () => composeDexScreen({ mode: "list", title: "NUMÉRICA", rows: [{ dex: 1, name: "BULBASAUR", caught: true, types: ["grass", "poison"] }, { dex: 2, name: "-----", caught: false, types: [] }], cursor: 0 }),
  "dex-habitat": () => composeDexScreen({ mode: "habitat", title: "CAMPOS", pageLabel: "1/2", mons: [{ dex: 1, name: "BULBASAUR", caught: true }, { dex: 4, name: "CHARMANDER", caught: false }], cursor: 1, previous: true, next: true }),
  "dex-entry": () => composeDexScreen({ mode: "entry", mon: { dex: 25, name: "PIKACHU", caught: true, category: "POKéMON RATO", height: "0,4 m", weight: "6,0 kg", flavor: "Quando vários destes Pokémon se juntam, a eletricidade deles pode criar tempestades." }, labels: { height: "ALT.", weight: "PESO" } }),
  "dex-area": () => composeDexAreaScreen({ labels: { size: "TAMANHO", area: "ÁREA", unknown: "ÁREA DESCONHECIDA" }, mon: { dex: 16, name: "PIDGEY", caught: true, types: ["normal", "flying"] }, trainerPic: "assets/battle/firered-leafgreen/trainers/front/red.png", size: { pokemonScale: 508, pokemonOffset: -3, trainerScale: 256, trainerOffset: 0 }, islands: [true, false, false, true, false, false, false], markers: [[0, 54, 44]] }),
  "region-map": () => composeRegionMap({ mode: "town", region: "kanto", cursor: { x: 4, y: 8 }, player: { x: 4, y: 11 }, gender: "male", flags: ["FLAG_WORLD_MAP_PALLET_TOWN"], switchButton: true }),
  "region-map-fly": () => composeRegionMap({ mode: "fly", region: "kanto", cursor: { x: 4, y: 8 }, gender: "female", flags: ["FLAG_WORLD_MAP_PALLET_TOWN", "FLAG_WORLD_MAP_VIRIDIAN_CITY"], switchButton: false }),
  clock: () => composeWallClock({ hours: 10, minutes: 20, gender: "female", mode: "view" }),
};

test("telas de Kanto: iguais pixel a pixel às de antes do Emerald", async () => {
  const actual: Record<string, string> = {};
  for (const [name, compose] of Object.entries(SCREENS)) {
    const result = await compose();
    actual[name] = sha(Buffer.concat((Array.isArray(result) ? result : [result]).map((image) => Buffer.from(image.data))));
  }
  const clip = await renderHatchClip({ species: 25, gender: "male" }, { hatched: "PIKACHU nasceu do OVO!", prompt: "Dar um apelido?" }, { scale: 1, seed: 7 });
  actual["egg-hatch"] = sha(clip.gif);
  assert.deepEqual(actual, REFERENCE);
});
