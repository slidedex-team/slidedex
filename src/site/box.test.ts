import assert from "node:assert/strict";
import { test } from "node:test";
import { applyMove, findEntry, sendMoves, type Answer, type Entry, type Move, type Pcs } from "./client/box.js";

const mon = (ref: string) => ({ ref, nome: ref, ps: { atual: 10, max: 10 } }) as Entry;
const start = (): Pcs => ({ kanto: { equipe: [mon("lider")], caixas: [{ nome: "CAIXA 1", papel: 0, pokemon: [mon("a"), mon("b"), null, null] }] } });
const slotOf = (pcs: Pcs, ref: string) => (findEntry(pcs, ref)?.place as { slot: number }).slot;
const DOWN: Answer = { status: 0, body: { erro: "Não deu para falar com o site." } };

/** Faz as mudanças na tela e manda ao bot, como a página da Box. */
async function play(moves: [string, number][], answer: (move: Move, pcs: Pcs) => Answer, read: (pcs: Pcs) => Answer) {
  let bot = start();
  let screen = start();
  const queue: Move[] = [];
  for (const [ref, slot] of moves) {
    const made = applyMove(screen, ref, { save: "kanto", box: 0, slot });
    assert.ok("pcs" in made);
    screen = made.pcs;
    queue.push(made.move);
  }
  const refused: string[] = [];
  const confirmed = await sendMoves(
    queue,
    start(),
    {
      move: async (move) => {
        const reply = answer(move, bot);
        if (reply.body?.aviso) bot = { kanto: reply.body.pc! };
        return reply;
      },
      read: async () => read(bot),
    },
    { show: (pcs) => (screen = pcs), notice: () => undefined, refuse: (text) => refused.push(text) },
  );
  return { bot, screen, confirmed, refused, queue };
}
const done = (move: Move, pcs: Pcs): Answer => {
  const made = applyMove(pcs, move.ref, move.para);
  assert.ok("pcs" in made);
  return { status: 200, body: { aviso: "Foi.", pc: made.pcs.kanto! } };
};

test("Box: a conexão caiu e nada respondeu, o Pokémon volta para o lugar que o bot confirmou", async () => {
  const { bot, screen, refused, queue } = await play([["a", 2], ["b", 3]], (move, pcs) => (move.ref === "a" ? done(move, pcs) : DOWN), () => DOWN);
  assert.deepEqual([slotOf(screen, "a"), slotOf(screen, "b")], [2, 1], "a primeira mudança valeu, a segunda não");
  assert.deepEqual(screen, bot);
  assert.deepEqual([refused.length, queue.length], [1, 0]);
});

test("Box: o bot recusou, a tela fica com o PC que ele mandou", async () => {
  const real: Pcs = { kanto: { ...start().kanto!, caixas: [{ nome: "CAIXA 1", papel: 0, pokemon: [null, mon("b"), null, mon("a")] }] } };
  const { screen, confirmed } = await play([["a", 2]], () => ({ status: 200, body: { recusa: "Mudou no jogo.", pc: real.kanto! } }), () => DOWN);
  assert.equal(slotOf(screen, "a"), 3);
  assert.deepEqual(confirmed, real);
});

test("Box: tudo certo, a tela termina igual ao bot", async () => {
  const { bot, screen, refused } = await play([["a", 2], ["b", 3], ["a", 0]], done, () => DOWN);
  assert.deepEqual([slotOf(screen, "a"), slotOf(screen, "b")], [0, 3]);
  assert.deepEqual(screen, bot);
  assert.deepEqual(refused, []);
});
