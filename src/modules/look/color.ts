/**
 * Troca de cor das peças do visual. A cor principal da peça vira exatamente a cor escolhida no site, e as outras
 * (sombras, brilhos) viram a mesma cor mais escura ou mais clara. A conta é feita em OKLCH, que separa luz, croma e
 * matiz como o olho vê. O preto puro (o contorno) não muda.
 */

type Hsl = [h: number, s: number, l: number];

function toHsl(rgb: number): Hsl {
  const r = ((rgb >> 16) & 0xff) / 255;
  const g = ((rgb >> 8) & 0xff) / 255;
  const b = (rgb & 0xff) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function fromHsl([h, s, l]: Hsl): number {
  const hue = (((h % 360) + 360) % 360) / 360;
  if (s <= 0) {
    const v = Math.round(l * 255);
    return (v << 16) | (v << 8) | v;
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const k = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    const value = k < 1 / 6 ? p + (q - p) * 6 * k : k < 1 / 2 ? q : k < 2 / 3 ? p + (q - p) * (2 / 3 - k) * 6 : p;
    return Math.max(0, Math.min(255, Math.round(value * 255)));
  };
  return (channel(hue + 1 / 3) << 16) | (channel(hue) << 8) | channel(hue - 1 / 3);
}

type Lch = [l: number, c: number, h: number];

const toLinear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const fromLinear = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

/** A cor em OKLCH: luz (0 a 1), croma (0 é cinza) e matiz (graus) como o olho vê, ao contrário do HSL. */
export function toLch(rgb: number): Lch {
  const r = toLinear(((rgb >> 16) & 0xff) / 255);
  const g = toLinear(((rgb >> 8) & 0xff) / 255);
  const b = toLinear((rgb & 0xff) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, y), (((Math.atan2(y, a) * 180) / Math.PI) + 360) % 360];
}

/** De volta para RGB; uma cor que a tela não mostra perde croma até caber (a matiz e a luz ficam). */
export function fromLch([light, chroma, hue]: Lch): number {
  const l = Math.max(0, Math.min(1, light));
  const cos = Math.cos((hue * Math.PI) / 180);
  const sin = Math.sin((hue * Math.PI) / 180);
  const linear = (c: number) => {
    const x = (l + 0.3963377774 * c * cos + 0.2158037573 * c * sin) ** 3;
    const y = (l - 0.1055613458 * c * cos - 0.0638541728 * c * sin) ** 3;
    const z = (l - 0.0894841775 * c * cos - 1.291485548 * c * sin) ** 3;
    return [4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z];
  };
  const fits = (c: number) => linear(c).every((value) => value >= -0.0005 && value <= 1.0005);
  let c = chroma;
  if (!fits(c)) {
    let low = 0;
    let high = c;
    for (let step = 0; step < 16; step++) {
      c = (low + high) / 2;
      if (fits(c)) low = c;
      else high = c;
    }
    c = low;
  }
  const [r, g, b] = linear(c).map((value) => Math.max(0, Math.min(255, Math.round(fromLinear(Math.max(0, Math.min(1, value))) * 255)))) as [number, number, number];
  return (r << 16) | (g << 8) | b;
}

/** Abaixo deste croma a cor é cinza para o olho: a matiz dela não quer dizer nada. */
const GRAY = 0.03;
/** Quanto a matiz de uma sombra ou de um brilho pode fugir da matiz da cor escolhida (em graus). */
const HUE_DRIFT = 6;
/** O amarelo escurece para o laranja (como o loiro do jogo), não para o verde-oliva: até quantos graus a sombra vira. */
const WARM_SHADE = 12;

/** O brilho mais claro: um pouco abaixo do branco puro, para não estourar. */
const BRIGHTEST = 0.975;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * A luz de um brilho: a distância que ele tinha da principal, sem estourar. Numa cor escura o brilho abre pouco (o
 * cabelo preto não fica cinza) e numa cor clara ele usa no máximo metade do que falta para o branco (o peito claro de uma
 * camiseta branca pintada de amarelo continua amarelo). Quando a peça era escura (as mechas
 * claras são o desenho dela) e a cor escolhida é quase branca, não cabe brilho nenhum: a mecha vira uma sombra leve, para
 * o cabelo branco e o loiro não virarem uma mancha lisa.
 */
function shine(step: number, from: number, to: number): number {
  if (to > 0.88 && from < 0.7) return to - Math.min(0.12, step * 0.5);
  const open = clamp(0.35 + ((to - 0.35) / 0.25) * 0.65, 0.35, 1);
  const soft = step <= 0.12 ? step : 0.12 + (step - 0.12) * open;
  const ratio = step / (1 - from);
  return Math.max(to, Math.min(to + Math.min(soft, ratio * (1 - ratio / 2) * (1 - to)), BRIGHTEST));
}

/**
 * A cor `color`, que acompanhava a principal `from`, agora acompanhando a escolhida `to`: a principal vira exatamente a
 * escolhida, e as sombras e os brilhos são a escolhida mais escura ou mais clara, com a distância de luz que tinham.
 * A matiz é sempre a da escolhida (só com a pequena virada que a sombra já tinha), e o croma não passa do dela: preto
 * não vira roxo, cinza não vira marrom e branco não ganha sombra azul forte.
 */
export function relate(color: number, from: number, to: number): number {
  if (color === 0) return color;
  if (color === from) return to;
  const [l, c, h] = toLch(color);
  const [fl, fc, fh] = toLch(from);
  const [tl, tc, th] = toLch(to);
  const step = l - fl;
  const light = step <= 0 ? tl * (l / fl) : shine(step, fl, tl);
  // a mecha que virou sombra tem o croma da escolhida; um brilho pode ser mais pálido que ela, mas não outra cor
  const ratio = fc < GRAY || (step > 0 && light < tl) ? 1 : clamp(c / fc, step > 0 ? 0.75 : 0.55, 1.1);
  const drift = c < GRAY || fc < GRAY || tc < GRAY ? 0 : clamp(((h - fh + 540) % 360) - 180, -HUE_DRIFT, HUE_DRIFT);
  return fromLch([light, tc * ratio, th + Math.max(drift - warmShade(tl, light, th), -WARM_SHADE)]);
}

/** Quanto a sombra de um amarelo vira para o laranja: tudo a partir de 0,3 de luz a menos, nada fora dos amarelos. */
const warmShade = (from: number, light: number, hue: number) => (hue < 75 || hue > 112 ? 0 : clamp((from - light) / 0.3, 0, 1) * Math.min(WARM_SHADE, hue - 70));

/** A distância entre duas cores como o olho vê (OKLab): até uns 0,04 parecem a mesma cor. */
export function colorDistance(a: number, b: number): number {
  const [al, ac, ah] = toLch(a);
  const [bl, bc, bh] = toLch(b);
  const rad = Math.PI / 180;
  return Math.hypot(al - bl, ac * Math.cos(ah * rad) - bc * Math.cos(bh * rad), ac * Math.sin(ah * rad) - bc * Math.sin(bh * rad));
}

/** Luz da cor de 0 a 1 (HSL). */
export const lightness = (color: number) => toHsl(color)[2];

/** Matiz (0 a 360), saturação e luz (0 a 1) da cor. */
export const hslOf = (color: number): Hsl => toHsl(color);

/** Um tom escuro da cor (a mesma matiz): o preto do cabelo quando o cabelo é claro. */
export function darkTone(color: number, light = 0.32): number {
  const [l, c, h] = toLch(color);
  return fromLch([light, Math.min(c, 0.07), h - warmShade(l, light, h)]);
}

/** O preto de um cabelo em que ele é a sombra do próprio cabelo: um tom bem escuro da cor, sempre mais escuro que as sombras dela (num cabelo preto, quase preto). */
export const deepTone = (color: number): number => darkTone(color, Math.min(0.32, toLch(color)[0] * 0.45));

/**
 * O preto que fica dentro do cabelo (as mechas, sem encostar no fundo): num cabelo claro é uma sombra da cor, e não um
 * pedaço preto no meio do branco ou do loiro; num cabelo escuro continua quase preto.
 */
export function strandTone(color: number): number {
  const [l, c, h] = toLch(color);
  const light = l * (0.45 + 0.29 * clamp((l - 0.45) / 0.35, 0, 1));
  return fromLch([light, c, h - warmShade(l, light, h)]);
}
