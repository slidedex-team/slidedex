import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { teachyTvCard } from "../../commands/bag/teachyTv.js";
import { teachyTvPrograms } from "../items/teachyTv.js";
import { loadWorld } from "../campaign/world.js";
import { renderTvScreen } from "./index.js";

const world = loadWorld();

test("Teachy TV: a lista de programas não tem o CANCELAR (desliga no botão Desligar)", async () => {
  for (const tmCase of [false, true]) {
    const container = { bag: { get: async () => (tmCase ? { "tm-case": 1 } : {}) }, emojis: { item: (_: string, fallback: string) => fallback } } as unknown as Container;
    const card = await teachyTvCard(container, "1", 99);
    const png = card.files[0]!.attachment as Buffer;
    const labels = teachyTvPrograms(tmCase).map((program) => program.label);
    const cursor = labels.length - 1;
    const expected = await renderTvScreen(world, { mode: "menu", items: labels, cursor, noiseSeed: cursor + 1 });
    // a lista antiga: o CANCELAR no fim, onde o cursor do fim parava
    const withCancel = await renderTvScreen(world, { mode: "menu", items: [...labels, "CANCELAR"], cursor: labels.length, noiseSeed: labels.length + 1 });
    assert.ok(png.equals(expected), `${labels.length} programas, cursor no último`);
    assert.ok(!png.equals(withCancel));
  }
});
