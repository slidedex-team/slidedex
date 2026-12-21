import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../db/client.js";
import { RoomRepository } from "../db/repositories/RoomRepository.js";
import { CLOCK_LEASE_MS, ClockLease } from "./clockLease.js";

const NOW = Date.UTC(2026, 11, 21, 12);

test("relógio com duas instâncias: uma segura, a outra espera a posse vencer ou a primeira soltar", async () => {
  const rooms = new RoomRepository(await openDatabase("memory:"));
  const old = new ClockLease(rooms);
  const fresh = new ClockLease(rooms);
  const [a, b] = await Promise.all([old.turn("torneio", NOW), fresh.turn("torneio", NOW)]);
  assert.deepEqual([a, b].sort(), ["skip", "took"], "só uma pega");
  const [holder, waiting] = a === "took" ? [old, fresh] : [fresh, old];
  assert.equal(await holder.turn("torneio", NOW + 60_000), "lead", "quem segura renova");
  assert.equal(await waiting.turn("torneio", NOW + 60_000), "skip");
  assert.equal(await waiting.turn("torneio", NOW + 60_000 + CLOCK_LEASE_MS - 1), "skip", "a renovação vale a partir dela");
  assert.equal(await waiting.turn("torneio", NOW + 60_000 + CLOCK_LEASE_MS), "took", "a posse que ninguém renovou vence e passa");
  assert.equal(await holder.turn("torneio", NOW + 60_000 + CLOCK_LEASE_MS), "skip", "a que caiu (travada, sem renovar) não segura mais");
  await waiting.release(NOW + 200_000);
  assert.equal(await holder.turn("torneio", NOW + 200_001), "took", "soltou ao desligar: a outra pega na hora");
  assert.equal(await waiting.turn("torneio", NOW + 200_001), "skip", "e a que desligou não pega de novo");
});
