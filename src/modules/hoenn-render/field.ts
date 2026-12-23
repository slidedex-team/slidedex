import { blit, createImage, cropImage, encodePng, fillRect, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBagAssets } from "../bag-render/index.js";
import { loadDefaultSprites } from "../battle-render/scene.js";
import type { MonPic } from "../campaign/state.js";
import type { MultichoiceWindow } from "../pc-render/menus.js";
import { spindaPic } from "../sprites/spinda.js";
import { drawArrows, drawDialogue, drawMenu, drawWindow, emeraldKit, fitFont, ink, listTop, print, rightX, textWidth, windowBox, windowInk, type EmeraldKit, type TileWindow } from "./kit.js";

/**
 * As janelas do campo no Emerald: o menu START (start_menu.c), o OPTION (option_menu.c), o multichoice dos scripts
 * (script_menu.c), as caixas de dinheiro e de fichas (money.c, coins.c) e a foto do Pokémon (ScriptMenu_ShowPokemonPic).
 */

export type StartMenuAction = "pokedex" | "pokemon" | "bag" | "pokenav" | "player" | "option" | "retire" | "rest";
export type StartMenuMode = "normal" | "safari" | "link" | "union-room" | "pike" | "pyramid" | "multi-partner";

/**
 * BuildStartMenuActions sem o SAVE (o bot salva sozinho) nem o EXIT (no Discord quem fecha é um botão da mensagem). O
 * REST da Battle Pyramid fica: ele para o desafio no andar.
 */
export function startMenuActions(flags: readonly string[], mode: StartMenuMode = "normal"): StartMenuAction[] {
  const has = (flag: string, action: StartMenuAction): StartMenuAction[] => (flags.includes(flag) ? [action] : []);
  const pokenav = has("FLAG_SYS_POKENAV_GET", "pokenav");
  switch (mode) {
    case "safari":
      return ["retire", "pokedex", "pokemon", "bag", "player", "option"];
    case "link":
    case "union-room":
      return ["pokemon", "bag", ...pokenav, "player", "option"];
    case "pike":
      return ["pokedex", "pokemon", "player", "option"];
    case "pyramid":
      return ["pokemon", "bag", "player", "rest", "retire", "option"];
    case "multi-partner":
      return ["pokemon", "player", "option"];
    default:
      return [...has("FLAG_SYS_POKEDEX_GET", "pokedex"), ...has("FLAG_SYS_POKEMON_GET", "pokemon"), "bag", ...pokenav, "player", "option"];
  }
}

export const START_MENU_TEXT: Record<Exclude<StartMenuAction, "player">, string> = {
  pokedex: "POKéDEX",
  pokemon: "POKéMON",
  bag: "MOCHILA",
  pokenav: "POKéNAV",
  option: "OPÇÕES",
  retire: "DESISTIR",
  rest: "PARAR",
};

/** sPyramidFloorNames: do 1º ao 7º andar e o topo. */
const PYRAMID_FLOORS = ["Andar 1", "Andar 2", "Andar 3", "Andar 4", "Andar 5", "Andar 6", "Andar 7", "Topo"] as const;

export interface StartMenuScreen {
  /** O campo (240x160) atrás das janelas. */
  base: RgbaImage;
  actions: StartMenuAction[];
  cursor: number;
  playerName: string;
  /** Moldura das janelas (OPTION, de 1 a 20). */
  frame?: number;
  /** Na Safari Zone: quantas Safari Balls sobraram (ShowSafariBallsWindow). */
  safariBalls?: number;
  /** Na Battle Pyramid: o andar, de 0 a 7 (ShowPyramidFloorWindow). */
  pyramidFloor?: number;
}

function onField(base: RgbaImage): RgbaImage {
  const target = createImage(240, 160);
  fillRect(target, 0, 0, 240, 160, [0, 0, 0]);
  blit(target, base, 0, 0);
  return target;
}

export async function composeStartMenu(screen: StartMenuScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = onField(screen.base);
  // AddStartMenuWindow: 22,1 com 7 tiles de largura e 2 por linha mais 2; o texto começa em y 9
  const options = screen.actions.map((action) => (action === "player" ? screen.playerName : START_MENU_TEXT[action]));
  await drawMenu(target, kit, { left: 22, top: 1, width: 7, height: options.length * 2 + 2, textY: 9, options, cursor: screen.cursor }, screen.frame);
  if (screen.safariBalls !== undefined) await infoWindow(target, kit, { left: 1, top: 1, width: 9, height: 4 }, "SAFARI BALLS\nRestam: " + String(screen.safariBalls).padStart(2, " "), screen.frame);
  if (screen.pyramidFloor !== undefined) {
    const floor = Math.max(0, Math.min(PYRAMID_FLOORS.length - 1, screen.pyramidFloor));
    await infoWindow(target, kit, { left: 1, top: 1, width: floor === 7 ? 12 : 10, height: 4 }, "Battle Pyramid\n" + PYRAMID_FLOORS[floor], screen.frame);
  }
  return target;
}

async function infoWindow(target: RgbaImage, kit: EmeraldKit, window: TileWindow, text: string, frame?: number): Promise<void> {
  await drawWindow(target, kit, window, frame);
  const box = windowBox(window);
  print(target, kit, fitFont(kit, text, box.width, ["normal", "narrow"]), text, box.x, box.y + 1, windowInk(kit), { clip: box });
}

export interface OptionScreen {
  battleScene: "on" | "off";
  battleStyle: "shift" | "set";
  /** optionsWindowFrameType, de 1 a 20: muda a moldura desta tela também. */
  frame: number;
  /** A linha do cursor (as outras ficam mais escuras). */
  cursor: number;
}

export const OPTION_TEXT = { title: "OPÇÕES", battleScene: "CENA DE BATALHA", battleStyle: "ESTILO DE BATALHA", frame: "MOLDURA", type: "TIPO" } as const;

/** As linhas na ordem do jogo: só as que valem no Discord (sem TEXT SPEED, SOUND, BUTTON MODE nem CANCEL). */
function optionRows(screen: OptionScreen): { label: string; choices: [string, string][]; value: string }[] {
  return [
    { label: OPTION_TEXT.battleScene, choices: [["on", "LIGADA"], ["off", "DESLIGADA"]], value: screen.battleScene },
    { label: OPTION_TEXT.battleStyle, choices: [["shift", "TROCAR"], ["set", "FIXO"]], value: screen.battleStyle },
    { label: OPTION_TEXT.frame, choices: [], value: "" },
  ];
}

export async function composeOptionScreen(screen: OptionScreen): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = createImage(240, 160);
  const { background, text } = kit.ui.option;
  fillRect(target, 0, 0, 240, 160, background);
  const header = { left: 2, top: 1, width: 26, height: 2 };
  const list = { left: 2, top: 5, width: 26, height: 14 };
  await drawWindow(target, kit, header, screen.frame, text[1]!);
  await drawWindow(target, kit, list, screen.frame, text[1]!);
  const plain = ink(text, 2, 3);
  const green = ink(text, 6, 7);
  const red = ink(text, 4, 5);
  print(target, kit, "normal", OPTION_TEXT.title, 16 + 8, 8 + 1, plain);
  const box = windowBox(list);
  const rows = optionRows(screen);
  rows.forEach(({ label, choices, value }, index) => {
    const y = box.y + index * 16 + 1;
    print(target, kit, fitFont(kit, label, 94, ["normal", "narrow"]), label, box.x + 8, y, plain);
    // FrameType_DrawChoices: "TYPE" em 104 e o número em 128, sempre em vermelho
    if (!choices.length) {
      print(target, kit, "normal", OPTION_TEXT.type, box.x + 104, y, green);
      print(target, kit, "normal", String(screen.frame), box.x + 104 + textWidth(kit, "normal", OPTION_TEXT.type) + 1, y, red);
      return;
    }
    // a primeira em 104 e a última alinhada em 198 (BattleScene_DrawChoices)
    choices.forEach(([id, text], at) => print(target, kit, "normal", text, box.x + (at ? rightX(kit, "normal", text, 198) : 104), y, id === value ? red : green));
  });
  // HighlightOptionMenuItem: fora da linha escolhida (WIN0) o BG0 escurece 4/16
  const lit = Math.max(0, Math.min(rows.length - 1, screen.cursor));
  for (let y = box.y; y < box.y + box.height; y++) {
    if (y >= lit * 16 + 40 && y < lit * 16 + 56) continue;
    for (let x = box.x; x < box.x + box.width; x++) darkenPixel(target, x, y, 4);
  }
  return target;
}

/** BLDCNT_EFFECT_DARKEN: cada canal de 5 bits perde canal * evy / 16. */
function darkenPixel(target: RgbaImage, x: number, y: number, evy: number): void {
  const at = (y * target.width + x) * 4;
  for (let c = 0; c < 3; c++) {
    const five = target.data[at + c]! >> 3;
    const value = five - ((five * evy) >> 4);
    target.data[at + c] = (value << 3) | (value >> 2);
  }
}

/** MAX_MULTICHOICE_WIDTH. */
const MAX_MULTICHOICE_WIDTH = 28;

/** DrawMultichoiceMenu: a largura pelo texto mais largo, encostada em 28 tiles, com a janela em (x + 1, y + 1). */
export async function drawEmeraldMultichoice(target: RgbaImage, menu: MultichoiceWindow, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  const widest = Math.max(0, ...menu.options.map((option) => textWidth(kit, "normal", option)));
  // ScriptMenu_MultichoiceGrid: cada coluna com a largura da opção mais larga e 16 pixels por linha
  if (menu.columns && menu.columns > 1) {
    const column = Math.floor((widest + 9) / 8) + 1;
    const width = column * menu.columns;
    const window = { left: Math.max(0, Math.min(menu.x, MAX_MULTICHOICE_WIDTH - width)) + 1, top: menu.y + 1, width, height: Math.ceil(menu.options.length / menu.columns) * 2 };
    await drawWindow(target, kit, window, frame);
    menu.options.forEach((option, index) => {
      const x = window.left * 8 + (index % menu.columns!) * column * 8;
      const y = window.top * 8 + 1 + Math.floor(index / menu.columns!) * 16;
      print(target, kit, "normal", option, x + 8, y, windowInk(kit));
      if (index === menu.cursor) print(target, kit, "normal", "▶", x, y, windowInk(kit));
    });
    return;
  }
  const width = Math.min(MAX_MULTICHOICE_WIDTH, Math.floor((widest + 9) / 8) + 1);
  const left = menu.x + width > MAX_MULTICHOICE_WIDTH ? Math.max(0, MAX_MULTICHOICE_WIDTH - width) : menu.x;
  const rows = Math.min(menu.rows ?? menu.options.length, menu.options.length);
  const first = listTop(menu.cursor, menu.options.length, rows);
  await drawMenu(target, kit, { left: left + 1, top: menu.y + 1, width, options: menu.options.slice(first, first + rows), cursor: menu.cursor - first }, frame);
  // ScrollableMultichoice_UpdateScrollArrows
  await drawArrows(target, first > 0, first + rows < menu.options.length, { x: Math.floor(width / 2) * 8 + 12 + left * 8, top: menu.y * 8 + 8, bottom: (menu.y + rows * 2) * 8 + 10 });
}

/** DrawMoneyBox: 10x2 tiles em (x + 1, y + 1), o valor em 38 com {SPACER} até 6 dígitos e o rótulo (sprite 32x16). */
export async function drawEmeraldMoneyBox(target: RgbaImage, amount: number, at: { x: number; y: number } = { x: 0, y: 0 }, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  const window = { left: at.x + 1, top: at.y + 1, width: 10, height: 2 };
  await drawWindow(target, kit, window, frame);
  const digits = String(Math.min(999999, Math.max(0, Math.trunc(amount))));
  print(target, kit, "normal", "{SPACER}".repeat(6 - digits.length) + "¥" + digits, window.left * 8 + 38, window.top * 8 + 1, windowInk(kit), { clip: windowBox(window) });
  const label = (await loadDefaultBagAssets()).set("emerald").moneyBox.label;
  if (label) blit(target, await kit.battle.image(label), at.x * 8 + 19 - 16, at.y * 8 + 11 - 8);
}

/** ShowCoinsWindow: 8x2 tiles em (x, y) com "{4 casas} FICHAS" alinhado à direita. */
export async function drawEmeraldCoinsBox(target: RgbaImage, coins: number, at: { x: number; y: number } = { x: 1, y: 1 }, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  const window = { left: at.x, top: at.y, width: 8, height: 2 };
  await drawWindow(target, kit, window, frame);
  const text = String(Math.min(9999, Math.max(0, Math.trunc(coins)))).padStart(4, " ") + " FICHAS";
  const font = fitFont(kit, text, 64, ["normal", "narrow"]);
  print(target, kit, font, text, window.left * 8 + rightX(kit, font, text, 64), window.top * 8 + 1, windowInk(kit), { clip: windowBox(window) });
}

/** DisplayBerryPowderVendorMenu: 7x4 tiles em (1, 1), "PÓ" e a quantidade em 5 casas na segunda linha. */
export async function drawEmeraldPowderBox(target: RgbaImage, powder: number, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  const window = { left: 1, top: 1, width: 7, height: 4 };
  await drawWindow(target, kit, window, frame);
  print(target, kit, "normal", "PÓ", 8, 9, windowInk(kit));
  print(target, kit, "normal", String(Math.min(99999, Math.max(0, Math.trunc(powder)))).padStart(5, " "), 8 + 26, 8 + 17, windowInk(kit), { clip: windowBox(window) });
}

/** ShowDeptStoreElevatorFloorSelect: 8x4 tiles em (1, 1), "Agora no:" e o andar, os dois no meio. */
export async function drawEmeraldFloorBox(target: RgbaImage, floor: string, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  const window = { left: 1, top: 1, width: 8, height: 4 };
  await drawWindow(target, kit, window, frame);
  for (const [line, y] of [["Agora no:", 9], [floor, 25]] as const) {
    const font = fitFont(kit, line, 64, ["normal", "narrow"]);
    print(target, kit, font, line, 8 + Math.floor(rightX(kit, font, line, 64) / 2), y, windowInk(kit), { clip: windowBox(window) });
  }
}

/** ShowBattlePointsWindow: 6x2 tiles em (1, 1), os pontos em 4 casas e "BP" à direita. */
export async function drawEmeraldBattlePointsBox(target: RgbaImage, points: number, frame?: number): Promise<void> {
  const kit = await emeraldKit();
  const window = { left: 1, top: 1, width: 6, height: 2 };
  await drawWindow(target, kit, window, frame);
  const line = Math.min(9999, Math.max(0, Math.trunc(points))) + " BP";
  const font = fitFont(kit, line, 48, ["normal", "narrow"]);
  print(target, kit, font, line, 8 + rightX(kit, font, line, 48), 9, windowInk(kit), { clip: windowBox(window) });
}

/** ScriptMenu_ShowPokemonPic: a janela de 8x8 tiles em (x + 1, y + 1) com o sprite de frente no meio. */
export async function drawEmeraldMonPic(target: RgbaImage, species: number, at: { x: number; y: number }, frame?: number, look?: MonPic["look"]): Promise<void> {
  const kit = await emeraldKit();
  const window = { left: at.x + 1, top: at.y + 1, width: 8, height: 8 };
  await drawWindow(target, kit, window, frame);
  const sprites = await loadDefaultSprites();
  const pokemon = sprites.getPokemon(species);
  const form = pokemon ? ((look?.form ? sprites.findForm(pokemon, look.form) : undefined) ?? sprites.findForm(pokemon)) : undefined;
  const resolved = pokemon && form ? sprites.resolve({ pokemon, form }, { facing: "front", shiny: look?.shiny ?? false, gender: "male", animated: false, versionGroup: "emerald" }) : undefined;
  if (resolved) blit(target, cropImage(await kit.battle.image(look ? spindaPic(resolved.path, { species, ...look }, "front") : resolved.path), 0, 0, 64, 64), window.left * 8, window.top * 8);
}

/** A fala do Emerald por cima do campo, com a janela SIM/NÃO (sYesNo_WindowTemplates) se for uma pergunta. */
export async function composeFieldDialogue(screen: { base: RgbaImage; text: string; yesNo?: number; frame?: number }): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = onField(screen.base);
  await drawDialogue(target, kit, screen.text);
  if (screen.yesNo !== undefined) await drawMenu(target, kit, { left: 21, top: 9, width: 5, options: ["SIM", "NÃO"], cursor: screen.yesNo }, screen.frame);
  return target;
}

export const renderStartMenu = async (screen: StartMenuScreen, scale = 3): Promise<Buffer> => encodePng(await composeStartMenu(screen), scale);
export const renderOptionScreen = async (screen: OptionScreen, scale = 3): Promise<Buffer> => encodePng(await composeOptionScreen(screen), scale);
export const renderFieldDialogue = async (screen: Parameters<typeof composeFieldDialogue>[0], scale = 3): Promise<Buffer> => encodePng(await composeFieldDialogue(screen), scale);
