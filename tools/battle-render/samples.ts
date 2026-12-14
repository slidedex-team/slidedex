import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { paths } from "../../src/shared/paths.js";
import { composeBattleScene, renderBattleScene, type BattleScene, type SceneMove } from "../../src/modules/battle-render/index.js";

// Gera cenas de exemplo em .cache/battle-render-samples para conferência visual.
const OUT = path.join(paths.cache, "battle-render-samples");

const charmander = { species: 4, name: "Charmander", level: 5, gender: "male" as const, shiny: false, hp: 20, maxHp: 20, status: null, exp: { current: 135 + 40, levelStart: 135, nextLevel: 236 } };
const pidgey = { species: 16, name: "Pidgey", level: 3, gender: "female" as const, shiny: false, hp: 15, maxHp: 15, status: null };
const torchic = { species: 255, name: "Torchic", level: 5, gender: "female" as const, shiny: false, hp: 20, maxHp: 20, status: null, exp: { current: 135, levelStart: 135, nextLevel: 236 } };
const zigzagoon = { species: 263, name: "Zigzagoon", level: 2, gender: "male" as const, shiny: false, hp: 12, maxHp: 12, status: null };
const moves: SceneMove[] = [
  { name: "Scratch", type: "normal", pp: 35, maxPp: 35 },
  { name: "Growl", type: "normal", pp: 40, maxPp: 40 },
  { name: "Ember", type: "fire", pp: 6, maxPp: 25 },
];

export const SAMPLES: Record<string, BattleScene> = {
  "frlg-intro": { versionGroup: "firered-leafgreen", foe: pidgey, playerTrainer: "red", textbox: { mode: "message", text: "Um PIDGEY selvagem apareceu!" } },
  "frlg-money": { versionGroup: "firered-leafgreen", player: { ...charmander, hp: 0 }, foe: pidgey, textbox: { mode: "message", text: "Você perdeu ₽240 e correu…" } },
  "frlg-action": { versionGroup: "firered-leafgreen", player: charmander, foe: pidgey, foeCaught: true, textbox: { mode: "action", cursor: 0 } },
  "frlg-moves": { versionGroup: "firered-leafgreen", player: charmander, foe: { ...pidgey, hp: 7 }, textbox: { mode: "moves", moves, cursor: 2 } },
  "frlg-par-yellow": { versionGroup: "firered-leafgreen", player: { ...charmander, hp: 9, status: "paralysis" }, foe: { ...pidgey, status: "paralysis", hp: 6 }, textbox: { mode: "message", text: "PIDGEY inimigo está paralisado!\nTalvez não consiga se mexer!" } },
  "frlg-red": { versionGroup: "firered-leafgreen", player: { ...charmander, hp: 3 }, foe: { ...pidgey, hp: 2 }, textbox: { mode: "action", cursor: 3 } },
  "frlg-ball-thrown": { versionGroup: "firered-leafgreen", player: charmander, foe: pidgey, ball: { item: "poke-ball", state: "thrown" }, textbox: { mode: "message", text: "RED usou uma POKé BALL!" } },
  "frlg-ball-shake": { versionGroup: "firered-leafgreen", player: charmander, foe: pidgey, ball: { item: "great-ball", state: "shake-right" }, textbox: { mode: "message", text: "" } },
  "emerald-intro": { versionGroup: "emerald", foe: zigzagoon, playerTrainer: "brendan", textbox: { mode: "message", text: "Um ZIGZAGOON selvagem apareceu!" } },
  "emerald-action": { versionGroup: "emerald", player: torchic, foe: zigzagoon, foeCaught: true, textbox: { mode: "action", cursor: 1 } },
  "emerald-moves": { versionGroup: "emerald", player: { ...torchic, hp: 8, status: "burn" }, foe: { ...zigzagoon, hp: 5, status: "sleep" }, textbox: { mode: "moves", moves: [{ name: "Scratch", type: "normal", pp: 35, maxPp: 35 }, { name: "Growl", type: "normal", pp: 0, maxPp: 40 }, { name: "Focus Energy", type: "normal", pp: 7, maxPp: 30 }, { name: "Ember", type: "fire", pp: 12, maxPp: 25 }], cursor: 3 } },
  "emerald-charmander-pidgey": { versionGroup: "emerald", player: charmander, foe: pidgey, environment: "long-grass", textbox: { mode: "message", text: "Ação, aventura, coração e opções: ã õ ç á é í ó ú â ê ô À!" } },
  "emerald-ball": { versionGroup: "emerald", player: torchic, foe: zigzagoon, ball: { item: "ultra-ball", state: "shake-left" }, textbox: { mode: "message", text: "Oba! ZIGZAGOON foi capturado!" } },
};

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const [name, scene] of Object.entries(SAMPLES)) {
    const started = performance.now();
    const png = await renderBattleScene(scene, { scale: 3 });
    await writeFile(path.join(OUT, name + ".png"), png);
    console.log(name, (performance.now() - started).toFixed(1) + " ms", png.length + " bytes");
  }
  const started = performance.now();
  for (let i = 0; i < 20; i++) await composeBattleScene(SAMPLES["frlg-moves"]!);
  console.log("composição (cache quente):", ((performance.now() - started) / 20).toFixed(2) + " ms/cena");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
