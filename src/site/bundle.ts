import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, transform } from "esbuild";
import { compile } from "tailwindcss";
import { gameFont } from "./font.js";
import { GAME_FONT, gameFontUrl, STATIC_VERSIONS } from "./shell.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "public");
const CLIENT = path.join(HERE, "client");
/** O app do navegador (React): os módulos de src/site/client num arquivo só. */
export const CLIENT_ENTRY = path.join(CLIENT, "app.tsx");
/** O CSS: o Tailwind com o Tema Pokédex (src/site/client/styles). */
export const CSS_ENTRY = path.join(CLIENT, "styles", "app.css");
const require = createRequire(import.meta.url);

/** Um arquivo de /static: o conteúdo (comprimido quando é texto) e a versão que vai no ?v= dos links. */
export interface StaticFile {
  body: Buffer;
  gzip?: Buffer;
  type: string;
  version: string;
}

export type StaticFiles = Map<string, StaticFile>;

const TYPES: Record<string, string> = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2" };

/** Empacota o app React com o esbuild (sem gravar nada: o servidor guarda na memória). */
export async function buildClient(options: { minify?: boolean } = {}): Promise<{ code: string; warnings: number }> {
  const result = await build({
    entryPoints: [CLIENT_ENTRY],
    bundle: true,
    write: false,
    format: "iife",
    target: "es2020",
    jsx: "automatic",
    minify: options.minify ?? true,
    define: { "process.env.NODE_ENV": '"production"' },
    legalComments: "none",
    charset: "utf8",
    logLevel: "silent",
  });
  return { code: result.outputFiles[0]!.text, warnings: result.warnings.length };
}

/** Os arquivos do app (onde as classes do Tailwind aparecem). */
function clientFiles(dir = CLIENT): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return clientFiles(full);
    return /\.(tsx?|css)$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [full] : [];
  });
}

/**
 * As classes candidatas: cada palavra dos arquivos do app que pode ser uma classe. O Tailwind ignora o que não é
 * classe dele, então não faz mal sobrar; o que importa é não faltar (por isso as classes ficam sempre inteiras no código,
 * nunca montadas aos pedaços).
 */
export function candidates(files = clientFiles()): string[] {
  const found = new Set<string>();
  for (const file of files) {
    for (const token of readFileSync(file, "utf8").split(/[\s"'`{}<>;]+/)) {
      const clean = token.replace(/^[^\w!@\[-]+|[^\w\])%!]+$/g, "");
      if (clean && clean.length < 120 && /[a-z]/.test(clean)) found.add(clean);
    }
  }
  return [...found];
}

/** Compila o CSS do site: o Tailwind v4 (só o núcleo, em JavaScript puro) com as classes usadas no app, e minifica com o esbuild. */
export async function buildCss(options: { minify?: boolean } = {}): Promise<string> {
  const compiler = await compile(readFileSync(CSS_ENTRY, "utf8"), {
    base: path.dirname(CSS_ENTRY),
    async loadStylesheet(id: string, base: string) {
      const file = id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : path.resolve(base, id);
      return { path: file, base: path.dirname(file), content: await readFile(file, "utf8") };
    },
  });
  const css = compiler.build(candidates());
  if (options.minify === false) return css;
  return (await transform(css, { loader: "css", minify: true, legalComments: "none", charset: "utf8" })).code;
}

function entry(body: Buffer, type: string): StaticFile {
  return { body, ...(type.startsWith("text/") ? { gzip: gzipSync(body) } : {}), type, version: createHash("sha1").update(body).digest("hex").slice(0, 10) };
}

/** Os arquivos de /static: o CSS e o script montados na hora e as fontes (woff2); as versões vão para os links das páginas. */
export async function loadStatic(): Promise<StaticFiles> {
  const files: StaticFiles = new Map();
  for (const name of readdirSync(path.join(PUBLIC, "fonts"))) if (name.endsWith(".woff2")) files.set("fonts/" + name, entry(readFileSync(path.join(PUBLIC, "fonts", name)), TYPES[".woff2"]!));
  const [raw, js, font] = await Promise.all([buildCss(), buildClient(), gameFont()]);
  if (font) STATIC_VERSIONS[GAME_FONT] = entry(font, "font/ttf").version;
  // as fontes com a mesma versão do preload da casca (senão o navegador baixa duas vezes)
  const css = raw.replace(/url\(\/static\/(fonts\/[\w.-]+\.woff2)\)/g, (all, name: string) => (files.has(name) ? "url(/static/" + name + "?v=" + files.get(name)!.version + ")" : all)).replaceAll("url(" + GAME_FONT + ")", "url(" + gameFontUrl() + ")");
  files.set("site.css", entry(Buffer.from(css, "utf8"), TYPES[".css"]!));
  files.set("site.js", entry(Buffer.from(js.code, "utf8"), TYPES[".js"]!));
  for (const [name, file] of files) STATIC_VERSIONS[name] = file.version;
  return files;
}

/** npm run site:build: grava o script e o CSS em dist/site (para conferir o tamanho; o servidor não precisa deles). */
async function main(): Promise<void> {
  const started = Date.now();
  const [{ code, warnings }, css] = await Promise.all([buildClient(), buildCss()]);
  const out = path.join(HERE, "..", "..", "dist", "site");
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "site.js"), code);
  writeFileSync(path.join(out, "site.css"), css);
  const kb = (text: string) => (Buffer.byteLength(text) / 1024).toFixed(1) + " KB (" + (gzipSync(text).length / 1024).toFixed(1) + " KB com gzip)";
  console.log("[site] dist/site/site.js: " + kb(code) + ", " + warnings + " avisos; site.css: " + kb(css) + "; " + (Date.now() - started) + " ms.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
