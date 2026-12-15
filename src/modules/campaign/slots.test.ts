import assert from "node:assert/strict";
import { test } from "node:test";
import type { Rng } from "../../domain/pokemon/types.js";
import { addCoins, calcPayout, Icon, newSlotMachine, Payout, placeBet, REEL_LENGTH, REELS, startSpin, stopReel, visibleIcons } from "./slots.js";

function seeded(seed: number): Rng {
  let s = seed >>> 0;
  return { next32: () => (s = (Math.imul(s, 1103515245) + 24691) >>> 0) };
}

test("slots: 7 7 7 na linha do meio paga 300 já com 1 ficha", () => {
  const result = calcPayout([19, 19, 19], 1);
  assert.deepEqual(visibleIcons([19, 19, 19]).filter((_, i) => i % 3 === 1), [Icon.Seven, Icon.Seven, Icon.Seven]);
  assert.deepEqual(result, { payout: 300, reward: Payout.Seven, wins: [false, false, true, false, false] });
});

test("slots: a cereja na 1ª coluna paga em cada linha apostada que começa nela (linha de cima com 2, diagonal com 3)", () => {
  assert.equal(REELS[0]![2], Icon.Cherries);
  assert.deepEqual(calcPayout([1, 20, 0], 1).payout, 0);
  assert.deepEqual(calcPayout([1, 20, 0], 2), { payout: 2, reward: Payout.Cherries2, wins: [false, true, false, false, false] });
  assert.deepEqual(calcPayout([1, 20, 0], 3), { payout: 4, reward: Payout.Cherries2, wins: [true, true, false, false, false] });
});

test("slots: apostar ficha por ficha gira sozinho na 3ª; com a última ficha também", () => {
  const machine = newSlotMachine(0);
  assert.deepEqual(placeBet(machine, 10, "one"), { taken: 1, spin: false });
  assert.deepEqual(placeBet(machine, 9, "one"), { taken: 1, spin: false });
  assert.deepEqual(placeBet(machine, 8, "one"), { taken: 1, spin: true });
  assert.deepEqual(placeBet(machine, 7, "one"), { taken: 0, spin: false }, "aposta máxima é 3");
  const broke = newSlotMachine(0);
  assert.deepEqual(placeBet(broke, 2, "max"), { taken: 2, spin: true });
  assert.equal(broke.bet, 2);
  assert.deepEqual(placeBet(newSlotMachine(0), 0, "max"), { taken: 0, spin: false });
});

test("slots: uma rodada para os rolos da esquerda para a direita e zera a aposta", () => {
  const machine = newSlotMachine(5);
  const rng = seeded(7);
  placeBet(machine, 50, "max");
  assert.ok(startSpin(machine, rng));
  assert.equal(machine.stopped, 0);
  assert.equal(stopReel(machine, rng), undefined);
  assert.equal(machine.stopped, 1);
  stopReel(machine, rng);
  const result = stopReel(machine, rng);
  assert.ok(result);
  assert.equal(machine.stopped, undefined);
  assert.equal(machine.bet, 0);
  assert.equal(result.bet, 3);
  assert.deepEqual(result.payout, calcPayout(machine.reels, 3).payout);
  assert.equal(stopReel(machine, rng), undefined, "sem rodada não há rolo para parar");
});

test("slots: com a tendência em nada (bias 0) o 1º rolo nunca para com cereja à mostra", () => {
  for (let next = 0; next < REEL_LENGTH; next++) {
    const machine = newSlotMachine(0);
    machine.stopped = 0;
    stopReel(machine, seeded(next), next);
    const shown = visibleIcons(machine.reels).slice(0, 3);
    assert.ok(!shown.includes(Icon.Cherries), "posição " + next + ": " + shown);
  }
});

test("slots: a tendência do 7 fica até sair um prêmio e puxa os rolos para os 7", () => {
  const spins = (bias: Payout) => {
    let sevens = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const machine = newSlotMachine(0);
      machine.bias = bias;
      machine.bet = 3;
      machine.stopped = 0;
      const rng = seeded(seed);
      stopReel(machine, rng);
      stopReel(machine, rng);
      const result = stopReel(machine, rng)!;
      if (result.reward === Payout.Seven) sevens++;
      assert.equal(machine.bias, result.reward === Payout.None ? bias : Payout.None, "prêmio zera a tendência");
    }
    return sevens;
  };
  const pulled = spins(Payout.Seven);
  assert.equal(spins(Payout.None), 0, "sem tendência o 3º rolo foge de trincas");
  assert.ok(pulled >= 20, "7 saiu " + pulled + " vezes em 400");
  const machine = newSlotMachine(0);
  machine.bias = Payout.Seven;
  placeBet(machine, 3, "max");
  startSpin(machine, seeded(3));
  assert.equal(machine.bias, Payout.Seven, "CalcSlotBias não troca Rocket nem 7");
});

test("slots: o prêmio enche o Coin Case até 9.999", () => {
  assert.equal(addCoins(9900, 300), 9999);
  assert.equal(addCoins(9999, 15), 9999);
  assert.equal(addCoins(10, 15), 25);
});
