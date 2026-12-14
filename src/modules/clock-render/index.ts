import { readFile } from "node:fs/promises";
import { paths } from "../../shared/paths.js";
import { drawText, encodePng, encodeText, measureText } from "../battle-render/index.js";
import { blit, createImage, decodeRgba, fillRect, setPixel, type Rgb, type RgbaImage } from "../battle-render/image.js";
import { loadDefaultBattleAssets } from "../battle-render/scene.js";

export type ClockGender = "male" | "female";
export type ClockMode = "start" | "view";

interface ClockManifest {
  background: Record<ClockMode, Record<ClockGender, string>>;
  backdrop: Record<ClockGender, Rgb>;
  minuteHand: string;
  hourHand: string;
  am: string;
  pm: string;
  handCoords: [number, number][];
  sineDegreeTable: number[];
  textPromptPalette: Rgb[];
}

interface LoadedClock {
  manifest: ClockManifest;
  images: Map<string, RgbaImage>;
}

/** wallclock.c: sprites criados em (120, 80). */
const CENTER = { x: 120, y: 80 } as const;
/** WIN_BUTTON_LABEL: tilemapLeft 24, tilemapTop 16, 6x2 tiles, texto em (0, 1). */
const BUTTON_LABEL = { x: 24 * 8, y: 16 * 8, width: 6 * 8, height: 2 * 8, textX: 0, textY: 1 } as const;
export const CLOCK_LABELS: Record<ClockMode, string> = { start: "PRONTO", view: "CANCELAR" };

let loaded: Promise<LoadedClock> | undefined;

function loadClock(): Promise<LoadedClock> {
  loaded ??= (async () => {
    const manifest = JSON.parse(await readFile(paths.resolve("data/generated/clock-assets.json"), "utf8")) as ClockManifest;
    const files = [...Object.values(manifest.background).flatMap((byGender) => Object.values(byGender)), manifest.minuteHand, manifest.hourHand, manifest.am, manifest.pm];
    const images = new Map<string, RgbaImage>();
    for (const file of files) images.set(file, await decodeRgba(new Uint8Array(await readFile(paths.resolve(file)))));
    return { manifest, images };
  })();
  loaded.catch(() => (loaded = undefined));
  return loaded;
}

function sin2(table: number[], angle: number): number {
  const value = table[angle % 180]!;
  return Math.floor(angle / 180) & 1 ? -value : value;
}

const cos2 = (table: number[], angle: number) => sin2(table, angle + 90);

/** Ângulos como Task_SetClock_HandleInput/InitClockWithRtc. */
export function handAngles(hours: number, minutes: number): { minute: number; hour: number } {
  return { minute: minutes * 6, hour: (hours % 12) * 30 + Math.trunc(minutes / 10) * 5 };
}

/** Sprite 64x64 em modo afim normal: SetOamMatrix(cos, sin, -sin, cos) com Sin2/Cos2 / 16 (8.8). */
function drawHand(target: RgbaImage, hand: RgbaImage, angle: number, clock: ClockManifest): void {
  const sin = Math.trunc(sin2(clock.sineDegreeTable, angle) / 16);
  const cos = Math.trunc(cos2(clock.sineDegreeTable, angle) / 16);
  const [x2, y2] = clock.handCoords[angle]!;
  const cx = CENTER.x + x2;
  const cy = CENTER.y + y2;
  for (let dy = -32; dy < 32; dy++) {
    for (let dx = -32; dx < 32; dx++) {
      const tx = ((cos * dx + sin * dy) >> 8) + 32;
      const ty = ((-sin * dx + cos * dy) >> 8) + 32;
      if (tx < 0 || ty < 0 || tx >= 64 || ty >= 64) continue;
      const src = (ty * 64 + tx) * 4;
      if (hand.data[src + 3] === 0) continue;
      setPixel(target, cx + dx, cy + dy, [hand.data[src]!, hand.data[src + 1]!, hand.data[src + 2]!]);
    }
  }
}

/** SpriteCB_AMIndicator/SpriteCB_PMIndicator já parados: x2 = Cos2(a) * 30 / 0x1000, y2 = Sin2(a) * 30 / 0x1000. */
function periodOffset(table: number[], angle: number): { x: number; y: number } {
  return { x: Math.trunc((cos2(table, angle) * 30) / 0x1000), y: Math.trunc((sin2(table, angle) * 30) / 0x1000) };
}

export interface WallClockOptions {
  hours: number;
  minutes: number;
  gender: ClockGender;
  mode: ClockMode;
}

export async function composeWallClock(options: WallClockOptions): Promise<RgbaImage> {
  const { manifest, images } = await loadClock();
  const assets = await loadDefaultBattleAssets();
  const fonts = await assets.fontSet("emerald");
  const image = createImage(240, 160);
  fillRect(image, 0, 0, 240, 160, manifest.backdrop[options.gender]);

  const pm = options.hours >= 12;
  const angles = pm ? { pm: 90, am: 135 } : { pm: 45, am: 90 };
  for (const [period, angle] of [["pm", angles.pm], ["am", angles.am]] as const) {
    const offset = periodOffset(manifest.sineDegreeTable, angle);
    blit(image, images.get(manifest[period])!, CENTER.x + offset.x - 8, CENTER.y + offset.y - 8);
  }
  blit(image, images.get(manifest.background[options.mode][options.gender])!, 0, 0);

  const { minute, hour } = handAngles(options.hours, options.minutes);
  drawHand(image, images.get(manifest.minuteHand)!, minute, manifest);
  drawHand(image, images.get(manifest.hourHand)!, hour, manifest);

  const palette = manifest.textPromptPalette;
  drawText(image, encodeText(CLOCK_LABELS[options.mode], fonts.charmap), {
    fonts: fonts.faces,
    font: "normal",
    x: BUTTON_LABEL.x + BUTTON_LABEL.textX,
    y: BUTTON_LABEL.y + BUTTON_LABEL.textY,
    colors: { fg: palette[2]!, bg: palette[1]!, shadow: palette[3]! },
    clip: { x: BUTTON_LABEL.x, y: BUTTON_LABEL.y, width: BUTTON_LABEL.width, height: BUTTON_LABEL.height },
  });
  return image;
}

export async function renderWallClock(options: WallClockOptions): Promise<Buffer> {
  return encodePng(await composeWallClock(options), 3);
}

export async function clockLabelWidth(mode: ClockMode): Promise<number> {
  const fonts = await (await loadDefaultBattleAssets()).fontSet("emerald");
  return measureText(encodeText(CLOCK_LABELS[mode], fonts.charmap), fonts.faces, "normal");
}
