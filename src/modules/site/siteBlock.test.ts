import assert from "node:assert/strict";
import { test } from "node:test";
import { GLOBAL, Moderation } from "../moderation/moderation.js";
import { Pauses } from "../ops/pause.js";
import { siteBlock } from "./siteBlock.js";

const NOW = Date.UTC(2027, 0, 10, 23, 0);

test("pedidos do site: o banido e a pausa param no bot mesmo com o jogo aberto, com o texto sem marcas do Discord", async () => {
  const moderation = new Moderation();
  const pauses = new Pauses();
  const container = { moderation, pauses, permissions: { isOwner: (id: string) => id === "dono" }, config: { site: { url: "https://slidedex.test" } } } as unknown as Parameters<typeof siteBlock>[0];
  assert.equal(await siteBlock(container, "ash", NOW), undefined);
  await moderation.ban({ userId: "rocket", guildId: GLOBAL, by: "dono", at: NOW, until: NOW + 3_600_000, reason: "trapaça" });
  assert.equal(await siteBlock(container, "rocket", NOW), "Você está banido do SlideDex em todos os servidores, até às 21:00 de 10/01. Motivo: trapaça");
  await pauses.pause("trocas", { by: "dono", at: NOW });
  assert.equal(await siteBlock(container, "ash", NOW), undefined, "a pausa das trocas não para a viagem");
  await pauses.pause("site", { by: "dono", at: NOW, until: NOW + 1_800_000 });
  assert.equal(await siteBlock(container, "ash", NOW), "O que se faz pelo site está pausado e volta às 20:30 de 10/01. O seu progresso está guardado.");
  assert.equal(await siteBlock(container, "dono", NOW), undefined);
});
