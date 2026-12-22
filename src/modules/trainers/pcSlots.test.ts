import assert from "node:assert/strict";
import { test } from "node:test";
import { firstFreeSlot, layoutPc, moveInPc, pcVersion, trimSlots } from "./pcSlots.js";
import { PC_CAPACITY } from "./storage.js";

const mons = (...ids: number[]) => ids.map((id) => ({ id }));
const where = (slots: ({ id: number } | null)[]) => slots.flatMap((mon, slot) => (mon ? [[mon.id, slot]] : []));

test("vagas do PC: o save de antes congela a ordem de hoje, e a segunda vez não muda nada", () => {
  const boxed = mons(...Array.from({ length: 35 }, (_, index) => index + 10));
  const first = layoutPc(undefined, boxed, 5);
  assert.equal(first.changed, true);
  assert.deepEqual(where(first.slots), boxed.map((mon, slot) => [mon.id, slot]), "a partir da CAIXA 1, sem olhar a caixa atual");
  const again = layoutPc(first.ids, boxed, 5);
  assert.equal(again.changed, false);
  assert.deepEqual(again.ids, first.ids);
  // PC vazio também marca a migração (a lista vazia), e de novo não muda
  assert.deepEqual([layoutPc(undefined, [], 0).changed, layoutPc([], [], 0).changed, layoutPc([], [], 0).ids], [true, false, []]);
});

test("vagas do PC: quem sai deixa o buraco, quem chega vai para a 1ª vaga livre da caixa atual e das seguintes", () => {
  const start = layoutPc(undefined, mons(1, 2, 3, 4), 0);
  const hole = layoutPc(start.ids, mons(1, 2, 4), 0);
  assert.deepEqual(where(hole.slots), [[1, 0], [2, 1], [4, 3]], "o 3 saiu, o 4 não anda");
  assert.deepEqual(hole.ids, [1, 2, 0, 4]);
  const slotOf = (layout: { slots: ({ id: number } | null)[] }, id: number) => layout.slots.findIndex((mon) => mon?.id === id);
  assert.equal(slotOf(layoutPc(hole.ids, mons(1, 2, 4, 9), 0), 9), 2, "o buraco da caixa atual");
  assert.equal(slotOf(layoutPc(hole.ids, mons(1, 2, 4, 9), 2), 9), 60, "a CAIXA 3 é a atual");
  // a caixa 14 cheia e atual: segue para a CAIXA 1
  const last = [...new Array(390).fill(0), ...Array.from({ length: 30 }, (_, index) => 100 + index)];
  assert.equal(firstFreeSlot(last, 13), 0);
  // id que não existe, repetido ou fora do PC: libera a vaga, fica só o primeiro
  const fixed = layoutPc([5, 5, 77, 6, 0, 5], mons(5, 6), 0);
  assert.deepEqual(where(fixed.slots), [[5, 0], [6, 3]]);
  assert.deepEqual(fixed.ids, [5, 0, 0, 6]);
});

test("vagas do PC: 420 cheias e o PC de antes do limite (o que sobra aparece à parte, nunca some)", () => {
  const full = mons(...Array.from({ length: PC_CAPACITY }, (_, index) => index + 1));
  const layout = layoutPc(undefined, full, 0);
  assert.equal(layout.slots.every(Boolean), true);
  assert.equal(firstFreeSlot(layout.ids, 3), -1);
  const extra = layoutPc(layout.ids, [...full, { id: 9999 }], 0);
  assert.deepEqual(extra.overflow, [{ id: 9999 }]);
  assert.equal(extra.changed, false);
});

test("vagas do PC: MOVE POKéMON leva para a vaga vazia ou troca os dois de lugar", () => {
  assert.deepEqual(moveInPc([1, 2, 3], 0, 40).slice(0, 3), [0, 2, 3]);
  assert.equal(moveInPc([1, 2, 3], 0, 40)[40], 1);
  assert.deepEqual(moveInPc([1, 2, 3], 0, 2), [3, 2, 1]);
  assert.deepEqual(moveInPc([1, 2, 3], 2, 2), [1, 2, 3]);
  assert.deepEqual(trimSlots([1, 0, 0]), [1]);
  assert.notEqual(pcVersion({ ids: [1, 2], party: [3] }), pcVersion({ ids: [2, 1], party: [3] }));
  assert.equal(pcVersion({ ids: [1, 2, 0, 0], party: [3] }), pcVersion({ ids: [1, 2], party: [3] }));
});

test("vagas do PC: milhares de operações aleatórias e o PC tem sempre exatamente os mesmos Pokémon, e quem fica não anda", () => {
  let seed = 12345;
  const random = (max: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % max;
  };
  let next = 1;
  let boxed: { id: number }[] = [];
  let saved: number[] | undefined;
  let box = 0;
  for (let step = 0; step < 6000; step++) {
    const op = random(10);
    if (op < 3 && boxed.length < PC_CAPACITY + 3) boxed.push({ id: next++ });
    else if (op < 5 && boxed.length) boxed.splice(random(boxed.length), 1);
    else if (op < 7 && saved) saved = moveInPc(saved, random(PC_CAPACITY), random(PC_CAPACITY));
    else if (op === 7) box = random(14);
    else if (op === 8 && saved?.length) saved = saved.map((id) => (random(50) === 0 ? random(next + 5) : id));
    const before = new Map(saved?.flatMap((id, slot) => (id ? [[id, slot] as const] : [])) ?? []);
    const layout = layoutPc(saved, boxed, box);
    const shown = [...layout.slots.filter((mon): mon is { id: number } => mon !== null), ...layout.overflow].map((mon) => mon.id);
    assert.equal(new Set(shown).size, shown.length, "ninguém aparece duas vezes (passo " + step + ")");
    assert.deepEqual([...shown].sort((a, b) => a - b), boxed.map((mon) => mon.id).sort((a, b) => a - b), "ninguém some nem aparece de fora (passo " + step + ")");
    for (const [slot, mon] of layout.slots.entries()) {
      const had = mon ? before.get(mon.id) : undefined;
      if (mon && had !== undefined && saved?.indexOf(mon.id) === had) assert.equal(slot, had, "quem já tinha vaga continua nela");
    }
    if (layout.overflow.length) assert.equal(layout.slots.every(Boolean), true, "só sobra quem não coube");
    saved = layout.ids;
  }
});
