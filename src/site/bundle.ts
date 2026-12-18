import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "esbuild";
import { STATIC_VERSIONS } from "./html.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, "public");
/** O script do navegador: os módulos de src/site/client num arquivo só. */
export const CLIENT_ENTRY = path.join(HERE, "client", "main.ts");

/** Um arquivo de /static: o conteúdo (comprimido quando é texto) e a versão que vai no ?v= dos links. */
export interface StaticFile {
  body: Buffer;
  gzip?: Buffer;
  type: string;
  version: string;
}

export type StaticFiles = Map<string, StaticFile>;

const TYPES: Record<string, string> = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".woff2": "font/woff2" };

/** Empacota os módulos TypeScript do navegador com o esbuild (sem gravar nada: o servidor guarda na memória). */
export async function buildClient(options: { minify?: boolean } = {}): Promise<{ code: string; warnings: number }> {
  const result = await build({
    entryPoints: [CLIENT_ENTRY],
    bundle: true,
    write: false,
    format: "iife",
    target: "es2020",
    minify: options.minify ?? true,
    legalComments: "none",
    charset: "utf8",
    logLevel: "silent",
  });
  return { code: result.outputFiles[0]!.text, warnings: result.warnings.length };
}

function entry(body: Buffer, type: string): StaticFile {
  return { body, ...(type.startsWith("text/") ? { gzip: gzipSync(body) } : {}), type, version: createHash("sha1").update(body).digest("hex").slice(0, 10) };
}

/** Os arquivos de /static: o CSS, as fontes (woff2) e o script empacotado na hora; as versões vão para os links das páginas. */
export async function loadStatic(): Promise<StaticFiles> {
  const files: StaticFiles = new Map();
  files.set("site.css", entry(readFileSync(path.join(PUBLIC, "site.css")), TYPES[".css"]!));
  for (const name of readdirSync(path.join(PUBLIC, "fonts"))) if (name.endsWith(".woff2")) files.set("fonts/" + name, entry(readFileSync(path.join(PUBLIC, "fonts", name)), TYPES[".woff2"]!));
  files.set("site.js", entry(Buffer.from((await buildClient()).code, "utf8"), TYPES[".js"]!));
  for (const [name, file] of files) STATIC_VERSIONS[name] = file.version;
  return files;
}

/** npm run site:build: grava o script em dist/site (para conferir o tamanho; o servidor não precisa dele). */
async function main(): Promise<void> {
  const started = Date.now();
  const { code, warnings } = await buildClient();
  const out = path.join(HERE, "..", "..", "dist", "site");
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, "site.js"), code);
  console.log("[site] dist/site/site.js: " + (code.length / 1024).toFixed(1) + " KB (" + (gzipSync(code).length / 1024).toFixed(1) + " KB com gzip), " + warnings + " avisos, " + (Date.now() - started) + " ms.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
