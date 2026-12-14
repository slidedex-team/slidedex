import assert from "node:assert/strict";
import { test } from "node:test";
import { battleLogBlocks, formatBattleLog } from "./battleText.js";

test("registro do turno: um bloco por ação, abertura e recompensas juntas", () => {
  const lines = [
    "*“Mostre o seu melhor!”*",
    "**Líder Brock** quer batalhar!",
    "Líder Brock enviou **Geodude**!",
    "Vai! **Squirtle**!",
    "**Squirtle** usou **Bubble**!",
    "É super efetivo!",
    "**Geodude inimigo** desmaiou!",
    "Squirtle ganhou **220** pontos de EXP!",
    "**Squirtle** subiu para o nível **23**!",
    "**Geodude inimigo** usou **Tackle**!",
  ];
  assert.deepEqual(battleLogBlocks(lines), [
    ["*“Mostre o seu melhor!”*"],
    ["**Líder Brock** quer batalhar!", "Líder Brock enviou **Geodude**!", "Vai! **Squirtle**!"],
    ["**Squirtle** usou **Bubble**!", "É super efetivo!", "**Geodude inimigo** desmaiou!"],
    ["Squirtle ganhou **220** pontos de EXP!", "**Squirtle** subiu para o nível **23**!"],
    ["**Geodude inimigo** usou **Tackle**!"],
  ]);
  assert.equal(formatBattleLog(["**A** usou **X**!", "Errou!", "**B** usou **Y**!"], 14), "**A** usou **X**!\nErrou!\n\n**B** usou **Y**!");
});
