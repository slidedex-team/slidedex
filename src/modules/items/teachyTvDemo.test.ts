import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../gamedata/GameData.js";
import { TEACHY_TV_PROGRAMS } from "./teachyTv.js";
import { runDemo, TEACHY_TV_DEMOS, type TeachyTvDemoId } from "./teachyTvDemo.js";

const data = await GameData.load();

test("Teachy TV: cada batalha de exemplo sai como no roteiro do jogo com a semente guardada", () => {
  const expected: Record<TeachyTvDemoId, string[][]> = {
    battle: [["hyper-fang", "gust"], ["hyper-fang"]],
    status: [["hyper-fang", "poison-powder"], ["absorb"], ["hyper-fang"]],
    matchups: [["bubble", "absorb"], ["absorb"], ["confusion", "absorb"], ["confusion"]],
    catching: [["confusion", "pound"], ["sleep-powder"], []],
  };
  for (const [id, script] of Object.entries(TEACHY_TV_DEMOS) as [TeachyTvDemoId, (typeof TEACHY_TV_DEMOS)[TeachyTvDemoId]][]) {
    const run = runDemo(data, script, script.seed);
    assert.ok(run, id + ": a semente " + script.seed + " não reproduz mais o roteiro");
    const moves = run.turns.map((turn) => turn.events.flatMap((event) => (event.type === "move-used" ? [event.move] : [])));
    assert.deepEqual(moves, expected[id], id);
    const events = run.turns.flatMap((turn) => turn.events);
    assert.ok(!events.some((event) => event.type === "damage" && event.critical), id + ": sem acerto crítico");
    assert.ok(!events.some((event) => event.type === "faint" && event.side === "player"), id + ": o Pokémon do Poké Dude não desmaia");
  }
  const status = runDemo(data, TEACHY_TV_DEMOS.status, TEACHY_TV_DEMOS.status.seed)!;
  assert.ok(status.turns[0]!.events.some((event) => event.type === "status" && event.side === "player" && event.status === "poison"), "o Oddish envenena o Rattata");
  assert.ok(status.turns[1]!.events.some((event) => event.type === "item-used" && event.item === "antidote"), "o Poké Dude usa a Antidote");
  const catching = runDemo(data, TEACHY_TV_DEMOS.catching, TEACHY_TV_DEMOS.catching.seed)!;
  assert.ok(catching.turns[1]!.events.some((event) => event.type === "status" && event.side === "foe" && event.status === "sleep"), "o Jigglypuff dorme");
  assert.ok(catching.turns[2]!.events.some((event) => event.type === "ball-thrown" && event.caught), "a Poké Ball pega o Jigglypuff");
});

test("Teachy TV: uma voz do Poké Dude para cada ponto do roteiro da batalha", () => {
  for (const program of TEACHY_TV_PROGRAMS) {
    const script = TEACHY_TV_DEMOS[program.id as TeachyTvDemoId];
    if (!script) {
      assert.equal(program.demo, undefined, program.id);
      continue;
    }
    assert.equal(program.demo?.narration.length, script.anchors.length, program.id);
  }
  assert.match(TEACHY_TV_PROGRAMS.find((program) => program.id === "status")!.demo!.title, /Oddish/);
});
