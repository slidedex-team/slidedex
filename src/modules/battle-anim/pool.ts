import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import { contestChunks, renderContestRoundBody, type ContestRoundScene } from "../hoenn-render/contest.js";
import { contestResultsChunks, renderContestResultsBody, type ContestResultsScene } from "../hoenn-render/contestResults.js";
import { renderEmeraldCreditsBody, type EmeraldCredits } from "../hoenn-render/credits.js";
import { renderFilmBody, type FilmScene } from "../hoenn-render/films.js";
import { renderRouletteBody, type RouletteScene } from "../hoenn-render/roulette.js";
import { renderSlotsBody, type SlotsClip } from "../hoenn-render/slots.js";
import { gifContainer } from "./gif.js";
import { renderSequenceBody, type SequenceStep } from "./index.js";
import type { WorkerJob, WorkerReply } from "./worker.js";

/**
 * As animações rodam a máquina GBA e o codificador de GIF fora da thread principal, então o bot continua respondendo
 * enquanto isso. Cada golpe de um turno vai para uma thread diferente, e os pedaços já codificados se juntam num GIF
 * só. Se as threads não subirem, tudo roda aqui mesmo.
 */
/** ANIMATION_THREADS escolhe quantas threads usar (hospedagem com poucas vCPUs); senão até 3, deixando um núcleo livre. */
function poolSize(): number {
  const configured = Math.floor(Number(process.env.ANIMATION_THREADS));
  if (configured >= 1) return Math.min(8, configured);
  return Math.max(1, Math.min(3, availableParallelism() - 1));
}

interface Task {
  job: WorkerJob;
  resolve: (body: Buffer) => void;
  reject: (error: Error) => void;
  startedAt: number;
  deadline?: NodeJS.Timeout;
}

interface Slot {
  worker: Worker;
  task?: Task | undefined;
  /** Já entregou algum pedaço: se cair depois disso, outra thread sobe no lugar. */
  worked?: boolean;
}

/** Uma thread que passa disto num pedaço travou: ela sai, o pedaço falha e a tela vai sem animação. */
const TURN_DEADLINE_MS = 30_000;
const LONG_DEADLINE_MS = 180_000;

const slots: Slot[] = [];
/** Os pedaços que esperam uma thread livre, na ordem em que chegaram. */
const waiting: Task[] = [];
let broken = false;
let nextId = 1;
/** Quanto um pedaço leva, em média (os mais recentes pesam mais). */
let averageMs = 400;

function spawnSlot(): Slot | null {
  if (broken) return null;
  try {
    const file = new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url);
    const worker = new Worker(file);
    worker.unref();
    const slot: Slot = { worker };
    worker.on("message", (reply: WorkerReply) => {
      const { task } = slot;
      if (!task || task.job.id !== reply.id) return;
      clearTimeout(task.deadline);
      slot.task = undefined;
      slot.worked = true;
      worker.unref();
      if (task.job.kind === "steps") averageMs += (performance.now() - task.startedAt - averageMs) / 8;
      if ("error" in reply) task.reject(new Error(reply.error));
      else task.resolve(Buffer.from(reply.body.buffer, reply.body.byteOffset, reply.body.byteLength));
      pump();
    });
    const fail = (error: Error) => {
      const index = slots.indexOf(slot);
      if (index >= 0) slots.splice(index, 1);
      clearTimeout(slot.task?.deadline);
      slot.task?.reject(error);
      slot.task = undefined;
      pump();
    };
    worker.on("error", (error) => {
      if (!slot.worked) broken = true;
      fail(error);
    });
    worker.on("exit", (code) => fail(new Error("Thread de animação saiu com código " + code)));
    slots.push(slot);
    return slot;
  } catch {
    broken = true;
    return null;
  }
}

/**
 * Cada thread desenha um pedaço por vez: com todos começando juntos, eles dividiriam o processador e a memória, e
 * ninguém veria o turno antes de o último acabar.
 */
function pump(): void {
  while (waiting.length) {
    const slot = slots.find((entry) => !entry.task) ?? (slots.length < poolSize() ? spawnSlot() : null);
    if (!slot) {
      if (!slots.length) for (const task of waiting.splice(0)) task.reject(new Error("Nenhuma thread de animação"));
      return;
    }
    const task = waiting.shift()!;
    task.startedAt = performance.now();
    slot.task = task;
    slot.worker.ref();
    task.deadline = setTimeout(() => void slot.worker.terminate(), task.job.kind === "steps" ? TURN_DEADLINE_MS : LONG_DEADLINE_MS);
    slot.worker.postMessage(task.job);
  }
}

/** Desenha numa thread, ou aqui mesmo se nenhuma subir. */
function run(job: WorkerJob, here: () => Promise<Uint8Array>): Promise<Uint8Array> {
  if (!slots.length && !spawnSlot()) return here();
  return new Promise<Buffer>((resolve, reject) => {
    waiting.push({ job, resolve, reject, startedAt: 0 });
    pump();
  });
}

/** Quanto uma animação pedida agora esperaria até começar, em milissegundos. */
export function animationWaitMs(): number {
  return (waiting.length * averageMs) / Math.max(1, slots.length);
}

/**
 * Cada golpe ou animação geral começa um pedaço; o que vem depois dele (barra de HP, desmaio, mensagens, parada
 * final) vai junto, porque é curto e depende da cena que o golpe deixou.
 */
function chunkSteps(steps: SequenceStep[]): SequenceStep[][] {
  const chunks: SequenceStep[][] = [];
  for (const step of steps) {
    if (step.kind === "move" || step.kind === "general" || step.kind === "send-out" || step.kind === "intro-slide" || step.kind === "evolution" || !chunks.length) chunks.push([step]);
    else chunks[chunks.length - 1]!.push(step);
  }
  return chunks;
}

/** Sobe as threads e carrega nelas o código e os gráficos das animações (chamado quando o bot liga). */
export function warmBattleAnimations(): Promise<void> {
  while (slots.length < poolSize()) if (!spawnSlot()) break;
  return Promise.all(slots.map(() => run({ id: nextId++, kind: "warm" }, async () => Buffer.alloc(0)))).then(() => undefined);
}

/** Os créditos do Emerald (quase três minutos de animação) como GIF, numa thread. */
export async function renderCreditsOffThread(credits: EmeraldCredits, scale: number): Promise<Buffer> {
  return gifContainer([await run({ id: nextId++, kind: "credits", credits, scale }, () => renderEmeraldCreditsBody(credits, scale))], scale, 1);
}

/** Uma bola da Roulette como GIF, que toca uma vez. */
export async function renderRouletteOffThread(scene: RouletteScene, scale: number): Promise<Buffer> {
  return gifContainer([await run({ id: nextId++, kind: "roulette", scene, scale }, () => renderRouletteBody(scene, scale))], scale, 1);
}

/** As slots de Mauville como GIF: os rolos girando não param; a jogada toca uma vez. */
export async function renderSlotsOffThread(clip: SlotsClip, scale: number): Promise<Buffer> {
  return gifContainer([await run({ id: nextId++, kind: "slots", clip, scale }, () => renderSlotsBody(clip, scale))], scale, clip.mode === "play" ? 1 : 0);
}

/** Uma cena do Emerald como GIF, que toca uma vez. */
export async function renderFilmOffThread(scene: FilmScene, scale: number): Promise<Buffer> {
  return gifContainer([await run({ id: nextId++, kind: "film", scene, scale }, () => renderFilmBody(scene, scale))], scale, 1);
}

/** Uma rodada de apresentações do Contest como GIF, com cada competidor numa thread. */
export async function renderContestRoundOffThread(scene: ContestRoundScene, scale: number): Promise<Buffer> {
  const starts = contestChunks(scene.steps);
  const bodies = await Promise.all(
    starts.map((from, index) => {
      const to = starts[index + 1] ?? scene.steps.length;
      return run({ id: nextId++, kind: "contest", scene, from, to, scale }, () => renderContestRoundBody(scene, from, to, scale));
    }),
  );
  return gifContainer(bodies, scale, 1);
}

/** A tela de resultado do Contest como GIF, com os pedaços divididos entre as threads. */
export async function renderContestResultsOffThread(scene: ContestResultsScene, scale: number): Promise<Buffer> {
  const marks = await contestResultsChunks(scene);
  const bodies = await Promise.all(
    marks.slice(0, -1).map((from, index) => {
      const to = marks[index + 1]!;
      return run({ id: nextId++, kind: "contest-results", scene, from, to, scale }, () => renderContestResultsBody(scene, from, to, scale));
    }),
  );
  return gifContainer(bodies, scale, 1);
}

/** Sequência inteira (um turno) como GIF, com os passos animados em paralelo nas threads. */
export async function renderSequenceOffThread(steps: SequenceStep[], options: { scale?: number; frameStep?: number; maxFrames?: number; loop?: number }): Promise<Buffer> {
  const { loop, ...rest } = options;
  const scale = Math.max(1, Math.floor(rest.scale ?? 3));
  const bodies = await Promise.all(chunkSteps(steps).map((chunk) => run({ id: nextId++, kind: "steps", steps: chunk, options: rest }, async () => (await renderSequenceBody(chunk, rest)).body)));
  return gifContainer(bodies, scale, loop ?? 0);
}
