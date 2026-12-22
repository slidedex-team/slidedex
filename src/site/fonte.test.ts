import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadStatic } from "./bundle.js";
import { gameFont, gameGlyphs } from "./font.js";
import { shellPage } from "./shell.js";

const CLIENT = fileURLToPath(new URL("./client/", import.meta.url));

function files(dir: string, pattern: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full, pattern) : pattern.test(name) ? [full] : [];
  });
}

const rel = (file: string) => path.relative(CLIENT, file).split(path.sep).join("/");
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const css = files(CLIENT, /\.css$/).map((file) => ({ name: rel(file), text: read(file).replace(/\/\*[\s\S]*?\*\//g, "") }));
const code = files(CLIENT, /\.tsx?$/).map((file) => ({ name: rel(file), text: read(file) }));

/** Os tamanhos da fonte do jogo (theme.css): rótulo, leitura, título e título grande; no mapa, o rótulo na escala do zoom. */
const SIZES = new Set(["var(--fs-1)", "var(--fs-r)", "var(--fs-2)", "var(--fs-3)", "calc(var(--fs-1)*var(--inv))"]);

/**
 * As exceções, todas de emoji (que vem da imagem em pixel do bot ou da fonte de emoji do sistema, não da fonte do jogo): o tamanho
 * só dita o tamanho do desenho.
 */
const EMOJI_CSS = new Set([".ev-emoji", ".now-icons .emo", ".now-row .art"]);
const EMOJI_TSX = new Set(["pages/Inicio.tsx text-[28px]", "pages/Torneio.tsx text-[26px]", "pages/Torneio.tsx text-[48px]"]);

test("site: todo texto do cliente sai na fonte do jogo, sem SD Rounded, SD Text/Inter ou mono", () => {
  const wrong: string[] = [];
  for (const { name, text } of css) {
    for (const match of text.matchAll(/SD Rounded|SD Text|\bInter\b|var\(--(?:f-d|f-t|f-m|font-sans|font-round|font-mono)\)|--font-(?:sans|round|mono)\s*:/g)) wrong.push(name + ": " + match[0]);
    for (const match of text.matchAll(/font-family\s*:\s*([^;}]+)/g)) if (!/^var\(--(?:font-game|gba)\)$/.test(match[1]!.trim()) && !match[1]!.includes('"SlideDex GBA"')) wrong.push(name + ": font-family " + match[1]);
    for (const match of text.matchAll(/\bfont\s*:\s*([^;}]+)/g)) if (!/var\(--(?:font-game|gba)\)/.test(match[1]!)) wrong.push(name + ": font " + match[1]);
  }
  for (const { name, text } of code) for (const match of text.matchAll(/(?<=["'`\s])(?:[a-z-]+:)*font-(?:round|sans|mono)(?=["'`\s])/g)) wrong.push(name + ": " + match[0]);
  assert.deepEqual(wrong, []);
});

test("site: o texto só nos tamanhos da fonte do jogo, sem letter-spacing nem sombra em px fixo", () => {
  const wrong: string[] = [];
  for (const { name, text } of css) {
    for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1]!.trim();
      const body = rule[2]!;
      for (const match of body.matchAll(/font-size\s*:\s*([^;}!]+)/g)) {
        const size = match[1]!.trim().replace(/\s+/g, "");
        if (!SIZES.has(size) && !EMOJI_CSS.has(selector)) wrong.push(name + ": " + selector + " font-size " + size);
      }
      for (const match of body.matchAll(/\bfont\s*:\s*(?:\d{3}\s+)?(calc\((?:[^()]|\([^()]*\))*\)|var\([^)]*\)|[\d.]+(?:px|em|rem))/g)) {
        const size = match[1]!.replace(/\s+/g, "");
        if (!SIZES.has(size)) wrong.push(name + ": " + selector + " font " + size);
      }
      for (const match of body.matchAll(/letter-spacing\s*:\s*([^;}]+)/g)) if (match[1]!.trim() !== "0") wrong.push(name + ": " + selector + " letter-spacing " + match[1]);
      // a sombra é 1 pixel do jogo: 1/16 do tamanho da letra de cada elemento, definido uma vez só
      for (const match of body.matchAll(/--p\s*:\s*([^;}]+)/g)) if (name !== "styles/theme.css" || match[1]!.trim() !== "0.0625em") wrong.push(name + ": " + selector + " --p " + match[1]);
    }
  }
  for (const { name, text } of code) {
    for (const match of text.matchAll(/(?<=["'`\s])(?:[a-z-]+:)*text-\[([\d.]+(?:px|em|rem))\](?=["'`\s])/g)) if (!EMOJI_TSX.has(name + " " + match[0])) wrong.push(name + ": " + match[0]);
    for (const match of text.matchAll(/(?<=["'`\s])(?:[a-z-]+:)*(?:tracking-[\w.[\]-]+|\[--p:[^\]]*\])(?=["'`\s])/g)) wrong.push(name + ": " + match[0]);
    for (const match of text.matchAll(/font-size:\s*([^;"']+)/g)) if (!SIZES.has(match[1]!.trim().replace(/\s+/g, ""))) wrong.push(name + ": font-size " + match[1]);
  }
  assert.deepEqual(wrong, []);
});

test("site: em cada densidade de tela, cada pixel da fonte do jogo cai num número inteiro de pixels da tela", () => {
  const theme = css.find((sheet) => sheet.name === "styles/theme.css")!.text;
  const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--(fs-[1r23])\s*:\s*([\d.]+)px/g)].map((match) => [match[1]!, Number(match[2])]));
  const root = tokens(/:root\s*\{([^}]*)\}/.exec(theme)![1]!);
  assert.deepEqual(Object.keys(root).sort(), ["fs-1", "fs-2", "fs-3", "fs-r"]);
  // sem faixa própria (densidade 2, 1,75, 2,5...), valem os de :root
  const checks: [number, Record<string, number>][] = [[2, root]];
  for (const match of theme.matchAll(/@media\s*([^{]*resolution[^{]*)\{\s*:root\s*\{([^}]*)\}\s*\}/g)) {
    const min = Number(/min-resolution:\s*([\d.]+)dppx/.exec(match[1]!)?.[1] ?? 0);
    const max = Number(/max-resolution:\s*([\d.]+)dppx/.exec(match[1]!)?.[1] ?? 9);
    const density = [1, 1.25, 1.5, 3].find((value) => value >= min && value <= max);
    assert.ok(density, "a faixa " + match[1] + " é de uma densidade comum");
    checks.push([density, { ...root, ...tokens(match[2]!) }]);
  }
  assert.deepEqual(checks.map(([density]) => density).sort(), [1, 1.25, 1.5, 2, 3]);
  const wrong: string[] = [];
  for (const [density, sizes] of checks) {
    // o rótulo miúdo em 1,25 e 1,5 fica em 16 px: o inteiro abaixo (12,8 e 10,7 px) some, o de cima é o tamanho da leitura
    const exact = density === 1.25 || density === 1.5 ? ["fs-r", "fs-2", "fs-3"] : ["fs-1", "fs-r", "fs-2", "fs-3"];
    for (const token of exact) {
      const pixel = (sizes[token]! * density) / 16;
      if (Math.abs(pixel - Math.round(pixel)) > 0.01) wrong.push(density + "x " + token + " " + sizes[token]);
    }
    if (!(sizes["fs-r"]! > sizes["fs-1"]! && sizes["fs-r"]! >= 21 && sizes["fs-r"]! <= 32)) wrong.push(density + "x leitura " + sizes["fs-r"]);
  }
  assert.deepEqual(wrong, []);
});

test("site: os sinais que o site usa e o charset da Gen 3 não tem estão desenhados na fonte do jogo", async () => {
  const glyphs = new Map((await gameGlyphs()).map((glyph) => [String.fromCodePoint(glyph.code), glyph]));
  const drawn = [...'#"*@_[]{}|~^`\–—°«»€£©'];
  assert.deepEqual([...drawn, "←", "→", "↑", "↓", "₽"].filter((char) => !glyphs.get(char)?.boxes.length), []);
  // o ₽ é o 0xB7 do jogo (o ¥ do charmap, desenhado como o Pokédollar) e as setas são 0x79 a 0x7C (pokefirered charmap.txt:59-62 e 90)
  assert.deepEqual(glyphs.get("₽"), { ...glyphs.get("¥")!, code: 0x20bd });
  assert.equal(new Set(["↑", "↓", "←", "→"].map((char) => JSON.stringify(glyphs.get(char)!.boxes))).size, 4);
  // os desenhados ficam na grade do jogo: pixels inteiros (64 unidades), entre 11 pixels acima e 1 abaixo da linha de base
  for (const char of drawn) {
    for (const [x0, y0, x1, y1] of glyphs.get(char)!.boxes) {
      assert.ok([x0, y0, x1, y1].every((value) => value % 64 === 0), char);
      assert.ok(y0 >= -64 && y1 <= 64 * 11, char + " " + y0 + " " + y1);
    }
  }
  assert.equal(glyphs.get("\u00a0")!.advance, glyphs.get(" ")!.advance);
});

/** Os códigos da tabela cmap (formato 4) do TrueType que o site monta. */
function cmapCodes(font: Buffer): Set<number> {
  const tables = font.readUInt16BE(4);
  let cmap = -1;
  for (let index = 0; index < tables; index++) if (font.toString("latin1", 12 + index * 16, 16 + index * 16) === "cmap") cmap = font.readUInt32BE(12 + index * 16 + 8);
  assert.ok(cmap >= 0, "a fonte tem cmap");
  const sub = cmap + font.readUInt32BE(cmap + 8);
  assert.equal(font.readUInt16BE(sub), 4);
  const segments = font.readUInt16BE(sub + 6) / 2;
  const codes = new Set<number>();
  for (let index = 0; index < segments; index++) {
    const end = font.readUInt16BE(sub + 14 + index * 2);
    const start = font.readUInt16BE(sub + 16 + segments * 2 + index * 2);
    for (let code = start; code <= end && code !== 0xffff; code++) codes.add(code);
  }
  return codes;
}

test("site: o que falta na fonte do jogo vem de outra fonte só nesses caracteres (unicode-range), e o português sai inteiro no jogo", async () => {
  const theme = css.find((sheet) => sheet.name === "styles/theme.css")!.text;
  const faces = [...theme.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((face) => face[1]!);
  assert.ok(faces.every((face) => face.includes('"SlideDex GBA"')), "só a família da fonte do jogo");
  // com pesos diferentes, o texto em negrito pularia a fonte do jogo e sairia inteiro na outra
  assert.ok(faces.every((face) => /font-weight:\s*100 900\b/.test(face)), "as duas valem para qualquer peso");
  const fallback = faces.filter((face) => face.includes("unicode-range"));
  assert.equal(fallback.length, 1);
  assert.equal(faces.length, 2);
  const range = new Set<number>();
  for (const part of /unicode-range\s*:\s*([^;]+)/.exec(fallback[0]!)![1]!.split(",")) {
    const [from, to] = part.trim().replace(/^U\+/i, "").split("-").map((hex) => parseInt(hex, 16));
    for (let code = from!; code <= (to ?? from!); code++) range.add(code);
  }
  const font = await gameFont();
  assert.ok(font, "a fonte do jogo foi montada");
  const game = cmapCodes(font);
  assert.deepEqual([...range].filter((code) => game.has(code)).map((code) => String.fromCodePoint(code)), [], "a outra fonte não toma o lugar de um caractere que o jogo tem");
  const ascii = Array.from({ length: 0x7e - 0x20 + 1 }, (_, index) => index + 0x20);
  assert.deepEqual(ascii.filter((code) => !game.has(code)).map((code) => String.fromCodePoint(code)), [], "todo ASCII visível sai na fonte do jogo");
  const portuguese = [..."áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ0123456789.,:;!?%()+-/×'…‘’“”ºª▶♂♀₽"];
  assert.deepEqual(portuguese.filter((char) => !game.has(char.codePointAt(0)!)), [], "o português e a pontuação do site saem na fonte do jogo");
});

test("site: a fonte do jogo leva a versão dela no endereço, a mesma no CSS e na casca", async () => {
  const files = await loadStatic();
  const css = files.get("site.css")!.body.toString("utf8");
  const [url] = [...css.matchAll(/url\((\/fonte\/[^)]+)\)/g)].map((match) => match[1]!);
  const version = createHash("sha1").update((await gameFont())!).digest("hex").slice(0, 10);
  assert.equal(url, "/fonte/frlg.ttf?v=" + version);
  assert.ok(shellPage({ title: "SlideDex" }).includes('<link rel="preload" href="' + url + '" as="font"'), "a casca pede o mesmo endereço");
});

test("site: a casca só carrega a fonte do jogo (a outra baixa sozinha quando aparece um caractere dela)", () => {
  const html = shellPage({ title: "SlideDex" });
  const preloads = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((match) => match[1]!.split("?")[0]);
  assert.deepEqual(preloads, ["/fonte/frlg.ttf"]);
});

test("site: os comandos (<code>) e as teclas (<kbd>) também saem na fonte do jogo, e não na de código do Tailwind", () => {
  assert.match(css.find((file) => file.name === "styles/components.css")!.text, /\bcode,\s*kbd\s*\{\s*font-family:\s*var\(--font-game\)/);
});
