import assert from "node:assert/strict";
import { test } from "node:test";
import { openDatabase } from "../client.js";
import { RoomRepository } from "./RoomRepository.js";

test("salas no banco: guarda, atualiza, lista só as válidas e apaga as vencidas", async () => {
  const rooms = new RoomRepository(await openDatabase("file::memory:"));
  await rooms.save("trade", "a1", { id: "a1", step: 1 }, 10_000);
  await rooms.save("trade", "a1", { id: "a1", step: 2 }, 20_000);
  await rooms.save("trade", "b2", { id: "b2" }, 5_000);
  await rooms.save("minigame", "a1", { id: "a1", kind: "dodrio" }, 20_000);
  assert.deepEqual(await rooms.get("trade", "a1", 0), { id: "a1", step: 2 });
  assert.deepEqual((await rooms.list<{ id: string }>("trade", 6_000)).map((room) => room.id), ["a1"], "b2 venceu");
  assert.equal(await rooms.get("trade", "b2", 6_000), undefined);
  await rooms.prune(6_000);
  assert.equal(await rooms.get("trade", "b2", 0), undefined, "a vencida saiu do banco");
  await rooms.delete("trade", "a1");
  assert.equal(await rooms.get("trade", "a1", 0), undefined);
  assert.deepEqual(await rooms.get("minigame", "a1", 0), { id: "a1", kind: "dodrio" }, "o mesmo id em outro tipo continua");
});
