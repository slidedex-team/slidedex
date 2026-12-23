import sharp, { type OverlayOptions } from "sharp";
import { canJourney, journeyPreview, planJourney } from "../modules/campaign/journey.js";
import type { World } from "../modules/campaign/world.js";
import type { MapSet } from "./map.js";
import type { PlayerRecord, PlayerStore } from "./players.js";
import { hostOf, trail } from "./travel.js";

/** Lado máximo da imagem do trajeto (o Discord mostra até ~1000 px de largura sem perder nitidez). */
const MAX_SIDE = 960;
const PAD = 56;

/**
 * O mapa do trajeto que falta (para o .viagem no Discord), como um trajeto no Google Maps: o pedaço da região entre o
 * jogador e o destino, a linha do caminho, o jogador, o destino e os treinadores que veem o caminho. Só a parte que
 * passa por fora (rotas, cidades e cavernas grandes ficam na região); undefined se a viagem é toda por dentro.
 */
export async function routeImage(world: World, maps: MapSet, players: PlayerStore, record: PlayerRecord, playerSprite?: Buffer): Promise<Buffer | undefined> {
  const host = hostOf(world, players, record);
  const journey = host.state.journey;
  const region = maps.views.find((view) => view.id === maps.region);
  if (!journey || !region?.tiles || !canJourney(host)) return undefined;
  const plan = planJourney(host, journey);
  if (!plan) return undefined;
  const points = trail(host, plan, maps).filter((point) => point.v === maps.region);
  if (points.length < 2) return undefined;
  const preview = journeyPreview(host, plan);
  const spot = (map: string, x: number, y: number) => {
    const where = maps.place(map);
    return where && where.view === maps.region ? { x: where.ox + x * 16 + 8, y: where.oy + y * 16 + 8 } : undefined;
  };
  const trainers = preview.trainers.flatMap((trainer) => spot(trainer.map, trainer.x, trainer.y) ?? []);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  // a moldura: o caminho com folga (mais em cima, onde fica o alfinete), nem estreita nem achatada demais, e no
  // mínimo 480×320 (viagem curta não vira um zoom borrado)
  const spanX = Math.max(...xs) - Math.min(...xs);
  const spanY = Math.max(...ys) - Math.min(...ys);
  const pad = PAD + Math.max(spanX, spanY) * 0.06;
  let wantW = Math.max(480, spanX + pad * 2, (spanY + pad * 2.5) * 0.8);
  let wantH = Math.max(320, spanY + pad * 2.5, wantW * 0.56);
  wantW = Math.min(region.tiles.width, wantW);
  wantH = Math.min(region.tiles.height, wantH);
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2 - pad * 0.25;
  const left = Math.round(Math.max(0, Math.min(region.tiles.width - wantW, cx - wantW / 2)));
  const top = Math.round(Math.max(0, Math.min(region.tiles.height - wantH, cy - wantH / 2)));
  const right = Math.round(left + wantW);
  const bottom = Math.round(top + wantH);
  const width = right - left;
  const height = bottom - top;
  // o nível de detalhe mais grosso que ainda tem pelo menos o tamanho final; depois reduz até caber
  let level = 0;
  while (level < region.tiles.levels.length - 1 && Math.max(width, height) / 2 ** (level + 1) >= MAX_SIDE) level++;
  const scale = 2 ** level;
  const size = region.tiles.size;
  const out = { w: Math.ceil(width / scale), h: Math.ceil(height / scale) };
  const tiles: OverlayOptions[] = [];
  for (let ty = Math.floor(top / scale / size); ty * size * scale < bottom; ty++) {
    for (let tx = Math.floor(left / scale / size); tx * size * scale < right; tx++) {
      const png = await region.tiles.tile(level, tx, ty);
      if (!png) continue;
      const x = tx * size - Math.floor(left / scale);
      const y = ty * size - Math.floor(top / scale);
      // o sharp não aceita pedaço fora da tela: corta o bloco no que cabe
      const meta = await sharp(png).metadata();
      const cropLeft = Math.max(0, -x);
      const cropTop = Math.max(0, -y);
      const cw = Math.min((meta.width ?? size) - cropLeft, out.w - Math.max(0, x));
      const ch = Math.min((meta.height ?? size) - cropTop, out.h - Math.max(0, y));
      if (cw <= 0 || ch <= 0) continue;
      tiles.push({ input: await sharp(png).extract({ left: cropLeft, top: cropTop, width: cw, height: ch }).toBuffer(), left: Math.max(0, x), top: Math.max(0, y) });
    }
  }
  const px = (value: number, origin: number) => ((value - origin) / scale).toFixed(1);
  const line = points.map((point) => px(point.x, left) + "," + px(point.y, top)).join(" ");
  const end = points[points.length - 1]!;
  const start = points[0]!;
  const stroke = Math.max(3, Math.round(8 / Math.sqrt(scale)));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${out.w}" height="${out.h}">
  <rect width="100%" height="100%" fill="rgb(0 0 0 / 0.12)"/>
  <polyline points="${line}" fill="none" stroke="#1a3a8a" stroke-width="${stroke + 4}" stroke-linejoin="round" stroke-linecap="round"/>
  <polyline points="${line}" fill="none" stroke="#4a90ff" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round"/>
  ${trainers
    .map((trainer) => `<g transform="translate(${px(trainer.x, left)} ${px(trainer.y, top)})"><circle r="9" fill="#d83820" stroke="#fff" stroke-width="2.5"/><rect x="-1.5" y="-5.5" width="3" height="7" fill="#fff"/><rect x="-1.5" y="3" width="3" height="3" fill="#fff"/></g>`)
    .join("")}
  <g transform="translate(${px(end.x, left)} ${px(end.y, top)})"><path d="M0 0 C-4 -9 -12 -13 -12 -22 A12 12 0 1 1 12 -22 C12 -13 4 -9 0 0Z" fill="#d83820" stroke="#fff" stroke-width="2.5"/><circle cy="-22" r="4.5" fill="#fff"/></g>
  ${playerSprite ? "" : `<circle cx="${px(start.x, left)}" cy="${px(start.y, top)}" r="8" fill="#4a90ff" stroke="#fff" stroke-width="3"/>`}
</svg>`;
  const layers: OverlayOptions[] = [...tiles, { input: Buffer.from(svg), left: 0, top: 0 }];
  if (playerSprite) {
    const sprite = await sharp(playerSprite).resize({ width: 32, height: 64, kernel: "nearest" }).toBuffer();
    layers.push({ input: sprite, left: Math.max(0, Math.min(out.w - 32, Math.round((start.x - left) / scale) - 16)), top: Math.max(0, Math.min(out.h - 64, Math.round((start.y - top) / scale) - 52)) });
  }
  const drawn = await sharp({ create: { width: out.w, height: out.h, channels: 4, background: "#88b868" } }).composite(layers).png().toBuffer();
  const fit = Math.min(1, MAX_SIDE / Math.max(out.w, out.h));
  return fit < 1 ? sharp(drawn).resize({ width: Math.round(out.w * fit), height: Math.round(out.h * fit) }).png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer() : sharp(drawn).png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer();
}
