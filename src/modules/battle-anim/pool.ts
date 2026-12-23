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

interface Slot {
  worker: Worker;
  pending: Map<number, { resolve: (body: Buffer) => void; reject: (error: Error) => void }>;
}

const slots: Slot[] = [];
let broken = false;
let nextId = 1;

function spawnSlot(): Slot | null {
  if (broken) return null;
  try {
    const file = new URL(import.meta.url.endsWith(".ts") ? "./worker.ts" : "./worker.js", import.meta.url);
    const worker = new Worker(file);
    worker.unref();
    const slot: Slot = { worker, pending: new Map() };
    worker.on("message", (reply: WorkerReply) => {
      const job = slot.pending.get(reply.id);
      if (!job) return;
      slot.pending.delete(reply.id);
      if (!slot.pending.size) worker.unref();
      if ("error" in reply) job.reject(new Error(reply.error));
      else job.resolve(Buffer.from(reply.body.buffer, reply.body.byteOffset, reply.body.byteLength));
    });
    const fail = (error: Error) => {
      const index = slots.indexOf(slot);
      if (index >= 0) slots.splice(index, 1);
      for (const job of slot.pending.values()) job.reject(error);
      slot.pending.clear();
    };
    worker.on("error", (error) => {
      broken = true;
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

/** A thread com menos trabalho na fila (sobe uma nova enquanto não chegou no tamanho do pool). */
function pickSlot(): Slot | null {
  const idle = slots.find((slot) => slot.pending.size === 0);
  if (idle) return idle;
  if (slots.length < poolSize()) return spawnSlot() ?? slots[0] ?? null;
  return slots.reduce<Slot | null>((best, slot) => (!best || slot.pending.size < best.pending.size ? slot : best), null);
}

function post(slot: Slot, job: WorkerJob): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    slot.pending.set(job.id, { resolve, reject });
    slot.worker.ref();
    slot.worker.postMessage(job);
  });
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
  const jobs: Promise<Buffer>[] = [];
  while (slots.length < poolSize()) {
    const slot = spawnSlot();
    if (!slot) break;
    jobs.push(post(slot, { id: nextId++, kind: "warm" }));
  }
  return Promise.all(jobs).then(() => undefined);
}

/** Os créditos do Emerald (quase três minutos de animação) como GIF, numa thread. */
export async function renderCreditsOffThread(credits: EmeraldCredits, scale: number): Promise<Buffer> {
  const slot = pickSlot();
  const body = await (slot ? post(slot, { id: nextId++, kind: "credits", credits, scale }) : renderEmeraldCreditsBody(credits, scale));
  return gifContainer([body], scale, 1);
}

/** Uma bola da Roulette como GIF, que toca uma vez. */
export async function renderRouletteOffThread(scene: RouletteScene, scale: number): Promise<Buffer> {
  const slot = pickSlot();
  return gifContainer([await (slot ? post(slot, { id: nextId++, kind: "roulette", scene, scale }) : renderRouletteBody(scene, scale))], scale, 1);
}

/** As slots de Mauville como GIF: os rolos girando não param; a jogada toca uma vez. */
export async function renderSlotsOffThread(clip: SlotsClip, scale: number): Promise<Buffer> {
  const slot = pickSlot();
  return gifContainer([await (slot ? post(slot, { id: nextId++, kind: "slots", clip, scale }) : renderSlotsBody(clip, scale))], scale, clip.mode === "play" ? 1 : 0);
}

/** Uma cena do Emerald como GIF, que toca uma vez. */
export async function renderFilmOffThread(scene: FilmScene, scale: number): Promise<Buffer> {
  const slot = pickSlot();
  return gifContainer([await (slot ? post(slot, { id: nextId++, kind: "film", scene, scale }) : renderFilmBody(scene, scale))], scale, 1);
}

/** Uma rodada de apresentações do Contest como GIF, com cada competidor numa thread. */
export async function renderContestRoundOffThread(scene: ContestRoundScene, scale: number): Promise<Buffer> {
  const starts = contestChunks(scene.steps);
  const bodies = await Promise.all(
    starts.map((from, index) => {
      const to = starts[index + 1] ?? scene.steps.length;
      const slot = pickSlot();
      return slot ? post(slot, { id: nextId++, kind: "contest", scene, from, to, scale }) : renderContestRoundBody(scene, from, to, scale);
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
      const slot = pickSlot();
      return slot ? post(slot, { id: nextId++, kind: "contest-results", scene, from, to, scale }) : renderContestResultsBody(scene, from, to, scale);
    }),
  );
  return gifContainer(bodies, scale, 1);
}

/** Sequência inteira (um turno) como GIF, com os passos animados em paralelo nas threads. */
export async function renderSequenceOffThread(steps: SequenceStep[], options: { scale?: number; frameStep?: number; maxFrames?: number; loop?: number }): Promise<Buffer> {
  const { loop, ...rest } = options;
  const scale = Math.max(1, Math.floor(rest.scale ?? 3));
  const bodies = await Promise.all(
    chunkSteps(steps).map(async (chunk) => {
      const slot = pickSlot();
      if (!slot) return (await renderSequenceBody(chunk, rest)).body;
      return post(slot, { id: nextId++, kind: "steps", steps: chunk, options: rest });
    }),
  );
  return gifContainer(bodies, scale, loop ?? 0);
}
