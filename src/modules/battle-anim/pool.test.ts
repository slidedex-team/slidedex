import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../shared/paths.js";
import type { SequenceStep } from "./index.js";

process.env.ANIMATION_THREADS = "1";
const { animationWaitMs, renderSequenceOffThread, warmBattleAnimations } = await import("./pool.js");

const skip =
  existsSync(path.join(paths.assets, "battle-anim", "firered-leafgreen", "graphics.bin")) && existsSync(path.join(paths.root, "src", "modules", "battle-anim", "generated", "firered-leafgreen.ts"))
    ? false
    : "rode npm run scrape:battle-anim (assets/battle-anim ausente)";

const mon = (species: number, name: string) => ({ species, name, level: 10, gender: "male" as const, hp: 20, maxHp: 20, status: null, shiny: false });
const scene = { versionGroup: "firered-leafgreen" as const, environment: "grass" as const, player: mon(4, "Charmander"), foe: mon(16, "Pidgey"), textbox: { mode: "empty" as const } };
const turn = (): SequenceStep[] => [{ kind: "move", scene, move: "tackle", attacker: "player", target: "foe" } as SequenceStep];

test("fila das animações: uma por vez em cada thread, na ordem, e todas saem iguais", { skip, timeout: 120_000 }, async () => {
  await warmBattleAnimations();
  assert.equal(animationWaitMs(), 0, "ninguém esperando");
  const order: number[] = [];
  const turns = [0, 1, 2, 3].map((index) => renderSequenceOffThread(turn(), { scale: 1, loop: 1 }).then((gif) => (order.push(index), gif)));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(animationWaitMs() > 0, "quem chega agora espera");
  const gifs = await Promise.all(turns);
  assert.deepEqual(order, [0, 1, 2, 3]);
  for (const gif of gifs) assert.ok(gif.equals(gifs[0]!));
  assert.equal(animationWaitMs(), 0);
});
