/**
 * Grava as aulas do tutorial do site (src/site/client/lessons.ts): joga no bot de verdade, num banco na memória, e guarda
 * cada tela (o texto, os botões, os menus e a imagem) e para onde cada clique leva. Cada aula é um arquivo.
 *
 *   npx tsx tools/site/tutorial.ts                 grava tudo em assets/tutorial (fora do git, como o resto da arte do jogo)
 *   npx tsx tools/site/tutorial.ts batalha,curar   só essas aulas; as outras ficam como estão
 *
 * Rode de novo quando as telas do bot mudarem (e mande a pasta para o app do site). VER=1 conta cada tela no terminal.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LESSONS } from "../../src/site/client/lessons.js";

const OUT = new URL("../../assets/tutorial/", import.meta.url);
const GENDERS = ["male", "female"] as const;

if (process.env.AULA) {
  // um processo por aula e por boneco: o relógio e o banco de cada um são só dele
  const [id, gender, to] = process.env.AULA.split("|") as [string, (typeof GENDERS)[number], string];
  const files = await Promise.all(["primeiros", "cidade", "pokemon", "batalhas", "campo", "enigmas", "diversao", "raridades", "amigos"].map((name) => import("./lessons/" + name + ".js")));
  const record = files.map((file) => file.default[id]).find(Boolean) as ((gender: string) => Promise<unknown>) | undefined;
  if (!record) throw new Error("aula sem gravação: " + id);
  writeFileSync(to, JSON.stringify(await record(gender)));
  process.exit(0);
}

const only = process.argv[2]?.split(",");
const ids = LESSONS.map((lesson) => lesson.id).filter((id) => !only || only.includes(id));
const work = mkdtempSync(path.join(tmpdir(), "aulas-"));
const queue = ids.flatMap((id) => GENDERS.map((gender) => ({ id, gender, to: path.join(work, id + "." + gender + ".json") })));
const failed = new Set<string>();
await Promise.all(
  Array.from({ length: Math.max(1, Number(process.env.JUNTAS ?? availableParallelism() - 4)) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const { id, gender, to } = job;
      const started = Date.now();
      let log = "";
      const code = await new Promise((ok) => {
        const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url)], { env: { ...process.env, AULA: [id, gender, to].join("|") } });
        for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (log += data));
        child.on("exit", ok);
      });
      if (code !== 0) failed.add(id);
      console.log((code === 0 ? "ok " : "FALHOU ") + id + " " + gender + " " + ((Date.now() - started) / 1000).toFixed(0) + " s" + (code !== 0 || process.env.VER ? "\n" + log : log.includes("enigma:") ? " " + log.slice(log.indexOf("enigma:")).split("\n")[0] : ""));
    }
  }),
);
for (const id of ids) if (!failed.has(id)) writeFileSync(new URL(id + ".json", OUT), JSON.stringify(Object.fromEntries(GENDERS.map((gender) => [gender, JSON.parse(readFileSync(path.join(work, id + "." + gender + ".json"), "utf8"))]))));
rmSync(work, { recursive: true });
// o que nenhuma aula usa mais sai da pasta; gravando só algumas aulas, o que é recente fica (pode ser de outra gravação ao mesmo tempo)
const old = (file: string) => !only || statSync(new URL(file, OUT)).mtimeMs < Date.now() - 3 * 3_600_000;
const books = LESSONS.map((lesson) => new URL(lesson.id + ".json", OUT)).filter((file) => existsSync(file));
const text = books.map((file) => readFileSync(file, "utf8")).join("");
const known = new Set(LESSONS.map((lesson) => lesson.id + ".json"));
const spare = readdirSync(OUT).filter((file) => (file.endsWith(".json") ? !known.has(file) : !text.includes(file) && old(file)));
for (const file of spare) rmSync(new URL(file, OUT));
console.log("aulas", books.length + "/" + LESSONS.length, "· arquivos", readdirSync(OUT).length, failed.size ? "· falharam: " + [...failed].join(", ") : "");
process.exit(failed.size ? 1 : 0);
