import { cloneImage, encodePng, type RgbaImage } from "../battle-render/image.js";
import { centerX, emeraldKit, fitFont, hoennImage, print, rightX, windowInk } from "./kit.js";

export interface HillRecords {
  title: string;
  /** Cada modo com o tempo já escrito. */
  rows: { mode: string; time: string }[];
}

/** sTrainerHillRecordsWindowTemplates: 26x18 tiles em 2,1. */
const WINDOW = { x: 16, y: 8, width: 208, height: 144 };

/** PrintOnTrainerHillRecordsWindow: o modo à esquerda e, 15 pixels abaixo, o tempo encostado na direita. */
export async function composeHillRecords({ title, rows }: HillRecords): Promise<RgbaImage> {
  const kit = await emeraldKit();
  const target = cloneImage(await hoennImage("frontier/trainer-hill-records.png"));
  const colors = windowInk(kit);
  const line = (text: string, x: number, y: number) => print(target, kit, fitFont(kit, text, WINDOW.width), text, WINDOW.x + x, WINDOW.y + y, colors, { clip: WINDOW });
  line(title, centerX(kit, "normal", title, WINDOW.width), 2);
  rows.forEach(({ mode, time }, index) => {
    const y = 18 + index * 32;
    line(mode, 0, y);
    line(time, rightX(kit, "normal", time, WINDOW.width), y + 15);
  });
  return target;
}

export const renderHillRecords = async (records: HillRecords, scale = 3): Promise<Buffer> => encodePng(await composeHillRecords(records), scale);
