import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { transformSync } from "esbuild";
import { PLAYER_DOCS } from "../../src/modules/oak/knowledge.js";
import { paths } from "../../src/shared/paths.js";
import { NAMES, wrongNames } from "./names.js";

/**
 * Os textos do próprio bot e do site seguem a mesma grafia das falas traduzidas (names.ts): mensagens dos comandos,
 * atividade, guia, ajuda, páginas do site e os documentos de quem joga (que o .oak também lê).
 */

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* sourceFiles(full);
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) yield full;
  }
}

/** As linhas do código sem os comentários: sobram as strings e o texto do JSX. O esbuild tira quase todos e deixa uns poucos em linha própria. */
export function codeLines(file: string, source: string): string[] {
  const code = transformSync(source, { loader: file.endsWith(".tsx") ? "tsx" : "ts", legalComments: "none", charset: "utf8", jsx: "preserve" }).code;
  return code.split("\n").filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line));
}

function found(file: string, lines: string[]): string[] {
  return lines.flatMap((line) => wrongNames(file, line).map((right) => file + ": " + line.trim().slice(0, 100) + " -> " + right));
}

test("os textos do bot e do site usam a grafia do glossário (Elite dos Quatro, Hall da Fama, Prof. Oak, Cartão de Treinador...)", () => {
  const root = paths.resolve("src");
  const wrong = [...sourceFiles(root)].flatMap((file) => found(path.relative(paths.resolve("."), file), codeLines(file, readFileSync(file, "utf8"))));
  assert.deepEqual(wrong, []);
});

test("os documentos de quem joga (e o README) usam a mesma grafia", () => {
  const wrong = ["README.md", ...PLAYER_DOCS.map((doc) => path.join("docs", doc))].flatMap((file) => found(file, readFileSync(paths.resolve(file), "utf8").split("\n")));
  assert.deepEqual(wrong, []);
});

test("o detector olha as strings e o JSX e deixa os comentários de fora", () => {
  const lines = codeLines("x.tsx", '// o Hall of Fame do jogo\nconst a = "Entrar no Hall of Fame.";\nconst b = <p>Desafie a Elite Four</p>;\n');
  assert.deepEqual(found("x.tsx", lines).map((line) => line.replace(/^.*-> /, "")), ["Hall da Fama", "Elite dos Quatro"]);
  assert.deepEqual(wrongNames("x.ts", "O Professor Oak avisa: não é hora de usar isso!"), ["Prof. Oak"]);
  assert.deepEqual(wrongNames("x.ts", "Mostra o seu cartão de treinador."), ["Cartão de Treinador"]);
  assert.deepEqual(wrongNames("x.ts", "CARTÃO DE TREINADOR"), [], "o texto do cartão do jogo é em maiúsculas");
  assert.ok(NAMES.length > 10);
});
