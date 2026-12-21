import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gameFont } from "./font.js";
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

/** Os tamanhos da grade de pixel: cada pixel do GBA num número inteiro de pixels da tela (src/site/font.ts). */
const GRID = new Set(["16px", "32px", "48px", "calc(16px*var(--inv))"]);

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

test("site: o texto só nos tamanhos da grade de pixel (16, 32 ou 48 px), sem letter-spacing que borra", () => {
  const wrong: string[] = [];
  for (const { name, text } of css) {
    for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = rule[1]!.trim();
      const body = rule[2]!;
      for (const match of body.matchAll(/font-size\s*:\s*([^;}!]+)/g)) {
        const size = match[1]!.trim().replace(/\s+/g, "");
        if (!GRID.has(size) && !EMOJI_CSS.has(selector)) wrong.push(name + ": " + selector + " font-size " + size);
      }
      for (const match of body.matchAll(/\bfont\s*:\s*(?:\d{3}\s+)?((?:calc\([^)]*\)\))|[\d.]+(?:px|em|rem))/g)) {
        const size = match[1]!.replace(/\s+/g, "");
        if (!GRID.has(size)) wrong.push(name + ": " + selector + " font " + size);
      }
      for (const match of body.matchAll(/letter-spacing\s*:\s*([^;}]+)/g)) if (match[1]!.trim() !== "0") wrong.push(name + ": " + selector + " letter-spacing " + match[1]);
    }
  }
  for (const { name, text } of code) {
    for (const match of text.matchAll(/(?<=["'`\s])(?:[a-z-]+:)*text-\[([\d.]+(?:px|em|rem))\](?=["'`\s])/g)) {
      if (match[1] === "16px" || match[1] === "32px" || match[1] === "48px" || EMOJI_TSX.has(name + " " + match[0])) continue;
      wrong.push(name + ": " + match[0]);
    }
    for (const match of text.matchAll(/font-size:\s*([^;"']+)/g)) if (!GRID.has(match[1]!.trim().replace(/\s+/g, ""))) wrong.push(name + ": font-size " + match[1]);
  }
  assert.deepEqual(wrong, []);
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
  assert.deepEqual(ascii.filter((code) => !game.has(code) && !range.has(code)).map((code) => String.fromCodePoint(code)), [], "todo ASCII visível tem de onde vir");
  assert.deepEqual([...'"#*@[\]^_`{|}~'].filter((char) => game.has(char.codePointAt(0)!)), [], "o charset da Gen 3 não tem esses (pokefirered charmap.txt)");
  const portuguese = [..."áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ0123456789.,:;!?%()+-/×'…‘’“”ºª▶♂♀"];
  assert.deepEqual(portuguese.filter((char) => !game.has(char.codePointAt(0)!)), [], "o português e a pontuação do site saem na fonte do jogo");
});

test("site: a casca só carrega a fonte do jogo (a outra baixa sozinha quando aparece um caractere dela)", () => {
  const html = shellPage({ title: "SlideDex" });
  const preloads = [...html.matchAll(/<link rel="preload" href="([^"]+)" as="font"/g)].map((match) => match[1]);
  assert.deepEqual(preloads, ["/fonte/frlg.ttf"]);
});
