import assert from "node:assert/strict";
import { test } from "node:test";
import type { RgbaImage } from "../battle-render/image.js";
import { composeBagScreen } from "../bag-render/index.js";
import { composePartyScreen, type PartyScreenMon } from "../party-render/index.js";
import { composeSummaryScreen, type SummaryMon } from "../summary-render/index.js";

const mon: SummaryMon = {
  species: 255,
  speciesName: "TORCHIC",
  level: 5,
  gender: "male",
  nature: "BRAVE",
  ability: { name: "BLAZE", description: "Aumenta os golpes de Fogo." },
  otName: "MAY",
  otId: 12345,
  metLevel: 5,
  types: ["fire"],
  hp: 20,
  maxHp: 20,
  stats: { attack: 10, defense: 10, spAttack: 10, spDefense: 10, speed: 10 },
  exp: { current: 135, levelStart: 135, nextLevel: 179 },
  moves: [],
};
const area = (image: RgbaImage, x: number, y: number, width: number, height: number) => {
  const rows = [];
  for (let row = y; row < y + height; row++) rows.push(Buffer.from(image.data.subarray((row * image.width + x) * 4, (row * image.width + x + width) * 4)).toString("hex"));
  return rows.join("");
};

test("resumo do ovo no Emerald: sem treinador nem número, e o estado muda com os ciclos (PrintEggState)", async () => {
  const egg = (cycles: number, name = "MAY") => composeSummaryScreen({ versionGroup: "emerald", page: "skills", mon: { ...mon, otName: name, nickname: "OVO", egg: { cycles, origin: "daycare" } } });
  const soon = await egg(8);
  assert.equal(area(soon, 0, 0, 240, 160), area(await egg(10, "BRENDAN"), 0, 0, 240, 160));
  for (const cycles of [5, 40, 41]) assert.notEqual(area(soon, 88, 72, 144, 32), area(await egg(cycles), 88, 72, 144, 32));
});

test("equipe do Emerald: APTO! e NÃO APTO! no lugar dos PS", async () => {
  const party: PartyScreenMon[] = [255, 261].map((species) => ({ species, name: "MON", level: 5, gender: "male", hp: 20, maxHp: 20, status: null }));
  const plain = await composePartyScreen({ versionGroup: "emerald", party, cursor: 0 });
  const described = await composePartyScreen({ versionGroup: "emerald", party: party.map((entry, index) => ({ ...entry, description: index ? "NÃO APTO!" : "APTO!" })), cursor: 0 });
  assert.notEqual(area(plain, 8, 24, 80, 56), area(described, 8, 24, 80, 56));
  assert.notEqual(area(plain, 172, 8, 64, 24), area(described, 172, 8, 64, 24));
});

test("mochila do Emerald: guardar no PC usa a mesma tela (não há a caixinha GUARDAR ITEM do FireRed)", async () => {
  const screen = { versionGroup: "emerald" as const, gender: "female" as const, pocket: "items" as const, items: [{ name: "potion", displayName: "Potion", quantity: 2 }], cursor: 0, scroll: 0 };
  const plain = await composeBagScreen(screen);
  const deposit = await composeBagScreen({ ...screen, deposit: { label: "GUARDAR ITEM", background: { male: "x", female: "x" } } });
  assert.deepEqual(deposit.data, plain.data);
});
