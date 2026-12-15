import path from "node:path";
import { paths } from "../../../src/shared/paths.js";
import { stripComments } from "../decomp/cparse.js";
import type { DecompRepo, DecompSource } from "../decomp/source.js";
import { writeFileAtomic } from "../lib/fs.js";
import { AssetWriter } from "./assetWriter.js";
import { crop, decodeIndexedPng, fillBackdrop, parseJascPalette, renderSprite, renderTilemap, sliceTiles, tilesToImage, type IndexedImage, type Palette, type Rgb } from "./gba.js";

export type PartySlotState = "default" | "selected" | "fainted" | "fainted-selected";

export interface PartySheet {
  file: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
}

export interface PartyAssetSet {
  source: { repo: DecompRepo; commit: string };
  // BG1 (bg.bin) com o botão CANCEL na paleta 1
  background: string;
  // AnimatePartySlot(SLOT_CANCEL, 1): SetBgTilemapPalette(1, 23, 17, 7, 2, 2) — recorte do fundo com a paleta 2
  cancelSelected: { file: string; x: number; y: number };
  // BlitBitmapToPartyWindow: tiles de bg.png pelos mapas slot_*.bin pintados na paleta da janela em cada estado
  slots: { main: Record<PartySlotState, string>; wide: Record<PartySlotState, string>; wideEmpty: string; mainNoHp?: Record<"default" | "selected", string>; wideNoHp?: Record<"default" | "selected", string> };
  // paleta da janela (cópia do banco 3 + LoadPartyBoxPalette); "empty" = slot vazio
  slotPalettes: Record<PartySlotState | "empty", Rgb[]>;
  // cores 11/12 da janela (TEXT_DYNAMIC_COLOR_2/3) para ♂/♀ e 9/10 para a barra de HP
  gender: Record<"male" | "female", [Rgb, Rgb]>;
  hpBar: Record<"green" | "yellow" | "red", [Rgb, Rgb]>;
  // sSpriteTemplate_MenuPokeball: quadro 0 = fechada, 1 = aberta (32x32)
  pokeball: PartySheet;
  // sSpriteTemplate_StatusIcons: 32x8 por quadro, PSN PAR SLP FRZ BRN PKRS FNT vazio
  statusIcons: PartySheet;
  // sSpriteTemplate_HeldItem: 8x8 item / carta
  heldItem: { item: string; mail: string };
  // DrawStdFrameWithCustomTileAndPalette: moldura 3x3 tiles e paleta do texto da mensagem
  messageBox: { frame: string; palette: Rgb[] };
}

export interface PartyAssetManifest {
  generatedAt: string;
  versionGroups: Record<"firered-leafgreen" | "emerald", PartyAssetSet>;
}

interface PartyGame {
  versionGroup: "firered-leafgreen" | "emerald";
  messageFrame: { png: string; palette: { png: string } | { pal: string } };
  messageTextPalette: string;
  // Emerald: LoadPartyBoxPalette(PARTY_PAL_NO_MON) nos slots vazios
  noMonPalette: boolean;
}

const PARTY_GAMES: Record<DecompRepo, PartyGame> = {
  // InitPartyMenuWindows: LoadStdWindowGfx(0, 0x58, BG_PLTT_ID(15)) = std.png + stdpal_3; a mensagem usa o quadro 0x58 na paleta 15
  pokefirered: {
    versionGroup: "firered-leafgreen",
    messageFrame: { png: "graphics/text_window/std.png", palette: { pal: "graphics/text_window/stdpal_3.pal" } },
    messageTextPalette: "graphics/text_window/stdpal_3.pal",
    noMonPalette: false,
  },
  // LoadUserWindowBorderGfx(0, 0x4F, 13) = moldura do usuário (tipo 0 = text_window/1.png) e gStandardMenuPalette na 15
  pokeemerald: {
    versionGroup: "emerald",
    messageFrame: { png: "graphics/text_window/1.png", palette: { png: "graphics/text_window/1.png" } },
    messageTextPalette: "graphics/interface/std_menu.pal",
    noMonPalette: true,
  },
};

const FILES = {
  data: "src/data/party_menu.h",
  bgTiles: "graphics/party_menu/bg.png",
  bgTilemap: "graphics/party_menu/bg.bin",
  slotMain: "graphics/party_menu/slot_main.bin",
  slotWide: "graphics/party_menu/slot_wide.bin",
  slotWideEmpty: "graphics/party_menu/slot_wide_empty.bin",
  slotMainNoHp: "graphics/party_menu/slot_main_no_hp.bin",
  slotWideNoHp: "graphics/party_menu/slot_wide_no_hp.bin",
  pokeball: "graphics/party_menu/pokeball.png",
  holdIcons: "graphics/party_menu/hold_icons.png",
  statusIcons: "graphics/interface/status_icons.png",
} as const;

// static const u8 sNome[] = {1, 2, 3};
export function parseU8Arrays(source: string): Map<string, number[]> {
  const arrays = new Map<string, number[]>();
  for (const [, name, body] of stripComments(source).matchAll(/static\s+const\s+u8\s+(\w+)\[\]\s*=\s*\{([^{}]*)\};/g)) {
    const values = body!.split(",").map((value) => value.trim()).filter(Boolean).map(Number);
    if (values.every(Number.isInteger)) arrays.set(name!, values);
  }
  return arrays;
}

// LOAD_PARTY_BOX_PAL: palBuffer[ids[i]] -> cor offsets[i] da janela.
export function applyPartyPalette(base: readonly Rgb[], palBuffer: readonly Rgb[], ...pairs: [number[], number[]][]): Rgb[] {
  const out = base.map((color) => [...color] as Rgb);
  for (const [ids, offsets] of pairs) ids.forEach((id, i) => (out[offsets[i]!] = [...palBuffer[id]!] as Rgb));
  return out;
}

// Folha de sprite no mapeamento 1D do OAM: quadro n = tiles [n * frameTiles, (n + 1) * frameTiles), framesWide tiles por linha.
function sheetFromTiles(image: IndexedImage, frameTiles: number, framesWide: number): IndexedImage {
  const tiles = sliceTiles(image);
  const frames = Math.floor(tiles.length / frameTiles);
  return tilesToImage(tiles, Array.from({ length: frames * frameTiles }, (_, i) => i), framesWide);
}

export async function scrapePartyAssets(source: DecompSource, commit: string): Promise<{ set: PartyAssetSet; files: string[] }> {
  const game = PARTY_GAMES[source.repo];
  const out = new AssetWriter(path.join(paths.assets, "party", game.versionGroup));
  const png = async (file: string) => decodeIndexedPng(await source.readBinary(file));
  const pal = async (file: string) => parseJascPalette(await source.read(file));
  const arrays = parseU8Arrays(await source.read(FILES.data));
  const array = (name: string) => {
    const values = arrays.get(name);
    if (!values) throw new Error(`${source.repo}: ${name} ausente de ${FILES.data}`);
    return values;
  };

  // AllocPartyMenuBgGfx: gPartyMenuBg_Gfx/Tilemap no BG1 e 11 bancos de paleta (palBuffer)
  const bgImage = await png(FILES.bgTiles);
  const tiles = sliceTiles(bgImage);
  const palBuffer = bgImage.palette.slice(0, 11 * 16);
  const banks: Palette[] = [];
  for (let i = 0; i < palBuffer.length; i += 16) banks.push(palBuffer.slice(i, i + 16));
  const tilemap = await source.readBinary(FILES.bgTilemap);
  const renderBg = (map: Uint8Array) => fillBackdrop(crop(renderTilemap({ tiles, tilemap: map, widthTiles: 32, heightTiles: 32, palettes: (slot) => banks[slot] }), 0, 0, 240, 160), banks[0]![0]!);
  const background = await out.write("background.png", renderBg(tilemap));
  const cancelMap = new Uint8Array(tilemap);
  for (let y = 17; y < 19; y++) {
    for (let x = 23; x < 30; x++) {
      const offset = (y * 32 + x) * 2;
      cancelMap[offset + 1] = (cancelMap[offset + 1]! & 0x0f) | (2 << 4);
    }
  }
  const cancelSelected = { file: await out.write("cancel-selected.png", crop(renderBg(cancelMap), 23 * 8, 17 * 8, 7 * 8, 2 * 8)), x: 23 * 8, y: 17 * 8 };

  const offsets1 = array("sPartyBoxPalOffsets1");
  const offsets2 = array("sPartyBoxPalOffsets2");
  const base = banks[3]!;
  const slotPalettes: PartyAssetSet["slotPalettes"] = {
    default: applyPartyPalette(base, palBuffer, [array("sPartyBoxEmptySlotPalIds1"), offsets1], [array("sPartyBoxEmptySlotPalIds2"), offsets2]),
    selected: applyPartyPalette(base, palBuffer, [array("sPartyBoxCurrSelectionPalIds1"), offsets1], [array("sPartyBoxCurrSelectionPalIds2"), offsets2]),
    fainted: applyPartyPalette(base, palBuffer, [array("sPartyBoxFaintedPalIds1"), offsets1], [array("sPartyBoxFaintedPalIds2"), offsets2]),
    "fainted-selected": applyPartyPalette(base, palBuffer, [array("sPartyBoxCurrSelectionFaintedPalIds"), offsets1], [array("sPartyBoxCurrSelectionPalIds2"), offsets2]),
    empty: game.noMonPalette ? applyPartyPalette(base, palBuffer, [array("sPartyBoxNoMonPalIds"), array("sPartyBoxNoMonPalOffsets")]) : base.map((color) => [...color] as Rgb),
  };

  const slotImage = async (file: string, widthTiles: number) => tilesToImage(tiles, [...(await source.readBinary(file))], widthTiles);
  const main = await slotImage(FILES.slotMain, 10);
  const wide = await slotImage(FILES.slotWide, 18);
  const states: PartySlotState[] = ["default", "selected", "fainted", "fainted-selected"];
  const slots = { main: {}, wide: {} } as PartyAssetSet["slots"];
  for (const state of states) {
    slots.main[state] = await out.write(`slot-main-${state}.png`, renderSprite(main, slotPalettes[state]));
    slots.wide[state] = await out.write(`slot-wide-${state}.png`, renderSprite(wide, slotPalettes[state]));
  }
  slots.wideEmpty = await out.write("slot-wide-empty.png", renderSprite(await slotImage(FILES.slotWideEmpty, 18), slotPalettes.empty));
  // sSlotTilemap_MainNoHP / WideNoHP: a caixa de um ovo, sem a barra de HP
  const mainNoHp = await slotImage(FILES.slotMainNoHp, 10).catch(() => undefined);
  const wideNoHp = await slotImage(FILES.slotWideNoHp, 18).catch(() => undefined);
  if (mainNoHp && wideNoHp) {
    slots.mainNoHp = { default: await out.write("slot-main-nohp-default.png", renderSprite(mainNoHp, slotPalettes.default)), selected: await out.write("slot-main-nohp-selected.png", renderSprite(mainNoHp, slotPalettes.selected)) };
    slots.wideNoHp = { default: await out.write("slot-wide-nohp-default.png", renderSprite(wideNoHp, slotPalettes.default)), selected: await out.write("slot-wide-nohp-selected.png", renderSprite(wideNoHp, slotPalettes.selected)) };
  }

  const pair = (ids: number[]): [Rgb, Rgb] => [[...palBuffer[ids[0]!]!] as Rgb, [...palBuffer[ids[1]!]!] as Rgb];
  const gender = { male: pair(array("sGenderMalePalIds")), female: pair(array("sGenderFemalePalIds")) };
  const hpBar = { green: pair(array("sHPBarGreenPalIds")), yellow: pair(array("sHPBarYellowPalIds")), red: pair(array("sHPBarRedPalIds")) };

  const pokeballImage = await png(FILES.pokeball);
  const pokeballSheet = sheetFromTiles(pokeballImage, 16, 4);
  const pokeball: PartySheet = { file: await out.write("pokeball.png", renderSprite(pokeballSheet, pokeballImage.palette.slice(0, 16))), frameWidth: 32, frameHeight: 32, frames: pokeballSheet.height / 32 };
  const statusImage = await png(FILES.statusIcons);
  const statusSheet = sheetFromTiles(statusImage, 4, 4);
  const statusIcons: PartySheet = { file: await out.write("status-icons.png", renderSprite(statusSheet, statusImage.palette.slice(0, 16))), frameWidth: 32, frameHeight: 8, frames: statusSheet.height / 8 };
  const holdImage = await png(FILES.holdIcons);
  const holdTiles = sliceTiles(holdImage);
  const holdPalette = holdImage.palette.slice(0, 16);
  const heldItem = {
    item: await out.write("held-item.png", renderSprite(tilesToImage(holdTiles, [0], 1), holdPalette)),
    mail: await out.write("held-mail.png", renderSprite(tilesToImage(holdTiles, [1], 1), holdPalette)),
  };

  const frameImage = await png(game.messageFrame.png);
  const framePalette = "png" in game.messageFrame.palette ? frameImage.palette.slice(0, 16) : (await pal(game.messageFrame.palette.pal))[0]!;
  const messageBox = {
    frame: await out.write("message-frame.png", renderSprite(tilesToImage(sliceTiles(frameImage), [0, 1, 2, 3, 4, 5, 6, 7, 8], 3), framePalette)),
    palette: (await pal(game.messageTextPalette))[0]!,
  };

  return {
    set: { source: { repo: source.repo, commit }, background, cancelSelected, slots, slotPalettes, gender, hpBar, pokeball, statusIcons, heldItem, messageBox },
    files: out.files,
  };
}

export async function writePartyManifest(versionGroups: PartyAssetManifest["versionGroups"]): Promise<void> {
  const manifest: PartyAssetManifest = { generatedAt: new Date().toISOString(), versionGroups };
  await writeFileAtomic(path.join(paths.generatedData, "party-assets.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}
