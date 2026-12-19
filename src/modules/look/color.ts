/**
 * Troca de cor que mantém a relação entre as cores de uma peça: cada cor da peça muda do mesmo jeito que a cor
 * principal dela mudou (o mesmo giro de matiz e a mesma proporção de saturação e de luz, em HSL). Assim a bolsa amarela
 * da blusa azul da Leaf continua "a cor que combina" com a blusa nova, o contorno escuro continua escuro e o brilho
 * continua claro. Preto e branco não mudam (luz 0 e 1 ficam onde estão).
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

/** Leva [0, from] para [0, to] e [from, 1] para [to, 1]: o que era mais escuro (ou menos saturado) que a principal continua. */
function bend(value: number, from: number, to: number): number {
  if (value <= from) return from <= 0 ? to : (value / from) * to;
  return from >= 1 ? to : to + ((value - from) / (1 - from)) * (1 - to);
}

/** A cor `color`, que acompanhava a principal `from`, agora acompanhando a principal `to`. */
export function relate(color: number, from: number, to: number): number {
  if (from === to) return color;
  const [h, s, l] = toHsl(color);
  const [fh, fs, fl] = toHsl(from);
  const [th, ts, tl] = toHsl(to);
  return fromHsl([h + th - fh, bend(s, fs, ts), bend(l, fl, tl)]);
}

/**
 * Como relate, mas a cor nova não sai mais saturada que a escolhida (o brilho da jaqueta vermelha não vira roxo forte
 * numa calça preta) e, quando a cor, a principal ou a escolhida é quase cinza, a cor fica na matiz da escolhida (cinza
 * não tem matiz para girar: o jaleco branco não fica com manchas verdes no amarelo, nem o brilho laranja vira lilás no
 * preto).
 */
export function relateTame(color: number, from: number, to: number): number {
  if (from === to) return color;
  const [h, s, l] = toHsl(color);
  const [fh, fs, fl] = toHsl(from);
  const [th, ts, tl] = toHsl(to);
  const gray = s < 0.25 || fs < 0.25 || ts < 0.25;
  return fromHsl([gray ? th : h + th - fh, Math.min(bend(s, fs, ts), ts < 0.25 ? ts : ts + 0.15), bend(l, fl, tl)]);
}

/** Luz da cor de 0 a 1 (HSL). */
export const lightness = (color: number) => toHsl(color)[2];

/** Matiz (0 a 360), saturação e luz (0 a 1) da cor. */
export const hslOf = (color: number): Hsl => toHsl(color);

/** Um tom escuro da cor (a mesma matiz e saturação, luz 0,2): o preto do cabelo quando o cabelo é claro. */
export function darkTone(color: number): number {
  const [h, s] = toHsl(color);
  return fromHsl([h, s, 0.2]);
}
