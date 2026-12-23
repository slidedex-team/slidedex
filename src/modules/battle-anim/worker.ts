import { parentPort } from "node:worker_threads";
import { renderContestRoundBody, type ContestRoundScene } from "../hoenn-render/contest.js";
import { renderContestResultsBody, type ContestResultsScene } from "../hoenn-render/contestResults.js";
import { renderEmeraldCreditsBody, type EmeraldCredits } from "../hoenn-render/credits.js";
import { renderFilmBody, type FilmScene } from "../hoenn-render/films.js";
import { renderRouletteBody, type RouletteScene } from "../hoenn-render/roulette.js";
import { renderSlotsBody, type SlotsClip } from "../hoenn-render/slots.js";
import { renderSequenceBody, renderMoveAnimation, type SequenceStep } from "./index.js";

export type WorkerJob =
  | { id: number; kind: "steps"; steps: SequenceStep[]; options: { scale?: number; frameStep?: number; maxFrames?: number } }
  | { id: number; kind: "credits"; credits: EmeraldCredits; scale: number }
  | { id: number; kind: "contest"; scene: ContestRoundScene; from: number; to: number; scale: number }
  | { id: number; kind: "contest-results"; scene: ContestResultsScene; from: number; to: number; scale: number }
  | { id: number; kind: "roulette"; scene: RouletteScene; scale: number }
  | { id: number; kind: "slots"; clip: SlotsClip; scale: number }
  | { id: number; kind: "film"; scene: FilmScene; scale: number }
  | { id: number; kind: "warm" };

export type WorkerReply = { id: number; body: Uint8Array } | { id: number; error: string };

const WARM_MON = { species: 1, name: "Bulbasaur", level: 5, gender: "male" as const, hp: 20, maxHp: 20, status: null, shiny: false };

/** Carrega o código transpilado, os gráficos e os sprites das duas versões rodando um Tackle pequeno em cada. */
async function warm(): Promise<Buffer> {
  for (const versionGroup of ["firered-leafgreen", "emerald"] as const) {
    const scene = { versionGroup, environment: "grass" as const, player: WARM_MON, foe: WARM_MON, textbox: { mode: "empty" as const } };
    await renderMoveAnimation({ scene, move: "tackle", attacker: "player", target: "foe" }, { scale: 1, frameStep: 8 });
  }
  return Buffer.alloc(0);
}

function render(job: WorkerJob): Promise<Uint8Array> {
  switch (job.kind) {
    case "warm": return warm();
    case "credits": return renderEmeraldCreditsBody(job.credits, job.scale);
    case "contest": return renderContestRoundBody(job.scene, job.from, job.to, job.scale);
    case "contest-results": return renderContestResultsBody(job.scene, job.from, job.to, job.scale);
    case "roulette": return renderRouletteBody(job.scene, job.scale);
    case "slots": return renderSlotsBody(job.clip, job.scale);
    case "film": return renderFilmBody(job.scene, job.scale);
    case "steps": return renderSequenceBody(job.steps, job.options).then(({ body }) => body);
  }
}

parentPort?.on("message", (job: WorkerJob) => {
  const work = render(job);
  work.then(
    (body) => {
      const copy = new Uint8Array(body);
      parentPort!.postMessage({ id: job.id, body: copy } satisfies WorkerReply, [copy.buffer]);
    },
    (error: unknown) => parentPort!.postMessage({ id: job.id, error: error instanceof Error ? error.stack ?? error.message : String(error) } satisfies WorkerReply),
  );
});
