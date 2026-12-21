import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import type { FieldEvent } from "../../domain/battle/types.js";
import { EmojiRegistry, type EmojiManifest } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { afterIntro, battleLines, battleLogBlocks, formatBattleLog, type TextContext } from "./battleText.js";
import { npcTrainerEmojis, trainerSpeech } from "./npcBattle.js";

const data = await GameData.load();
const manifest: EmojiManifest = {
  generatedAt: "t",
  pokemon: { 35: "<:clefairy:1>", 39: "<:jigglypuff:2>", 120: "<:staryu:3>" },
  items: { "super-potion": "<:superpotion:4>", "poke-ball": "<:pokeball:5>", leftovers: "<:leftovers:6>" },
  types: {},
  contest: {},
  ui: { npc_misty: "<:npc_misty:7>", npc_little_girl: "<:npc_little_girl:8>" },
  missing: { pokemon: [], items: [] },
};
const container = { gameData: data, emojis: new EmojiRegistry(manifest) } as unknown as Container;
const npcContext = (name: string, pic: string): TextContext => ({
  playerName: "Pikachu",
  foeName: "",
  partyNames: ["Pikachu"],
  field: { names: {}, trainers: { foe: name, foe2: name }, trainerNames: {}, suffix: { foe: " inimigo", foe2: " inimigo" } },
  species: { Clefairy: 35, Jigglypuff: 39, Staryu: 120 },
  trainerEmojis: npcTrainerEmojis({ name, pic }),
});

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

test("registro: o emoji do treinador e dos itens, com o item em negrito", () => {
  const events = [
    { type: "message", key: "npc-battle-start", params: { trainer: "Líder Misty" } },
    { type: "send-out", side: "foe", partyIndex: 0, name: "Staryu" },
    { type: "item-used", item: "super-potion", partyIndex: null, side: "foe" },
    { type: "held-item", side: "foe", item: "leftovers" },
  ] as unknown as FieldEvent[];
  assert.deepEqual(battleLines(container, events, npcContext("Líder Misty", "leader-misty")), [
    "<:npc_misty:7> **Líder Misty** quer batalhar!",
    "<:npc_misty:7> Líder Misty enviou <:staryu:3> **Staryu**!",
    "<:npc_misty:7> Líder Misty usou <:superpotion:4> **Super Potion**!",
    "-# [<:leftovers:6> **Leftovers** de Staryu inimigo]",
  ]);
  const ball = [{ type: "ball-thrown", ball: "poke-ball", shakes: 0, caught: false }] as unknown as FieldEvent[];
  assert.equal(battleLines(container, ball, { playerName: "Pikachu", foeName: "Rattata selvagem", partyNames: [] })[0], "Você jogou uma <:pokeball:5> **Poké Ball**!");
  // sem o app emoji do treinador (ou sem imagem conhecida), o nome fica como está
  assert.equal(battleLines(container, [{ type: "message", key: "npc-battle-start", params: { trainer: "Mochileiro" } }] as unknown as FieldEvent[], npcContext("Mochileiro", "hiker"))[0], "**Mochileiro** quer batalhar!");
});

test("registro: os dois Pokémon do mesmo treinador saem numa linha só (sem a frase repetida)", () => {
  const events = [
    { type: "message", key: "npc-battle-start", params: { trainer: "Gêmeas Eli & Anne" } },
    { type: "send-out", side: "foe", partyIndex: 0, name: "Clefairy" },
    { type: "send-out", side: "foe2", partyIndex: 1, name: "Jigglypuff" },
    { type: "send-out", side: "player", partyIndex: 0, name: "Pikachu" },
    { type: "send-out", side: "player2", partyIndex: 1, name: "Pidgey" },
  ] as unknown as FieldEvent[];
  const lines = battleLines(container, events, npcContext("Gêmeas Eli & Anne", "twins"));
  assert.deepEqual(lines, [
    "<:npc_little_girl:8> **Gêmeas Eli & Anne** querem batalhar!",
    "<:npc_little_girl:8> Gêmeas Eli & Anne enviou <:clefairy:1> **Clefairy** e <:jigglypuff:2> **Jigglypuff**!",
    "Vai! **Pikachu** e **Pidgey**!",
  ]);
  assert.equal(battleLogBlocks(lines).length, 1);
  assert.deepEqual(afterIntro(["*“Oi!”*", ...lines]), lines.slice(1));
});

test("acordando sozinho: \"acordou!\" sai uma vez só (a cura do sono junto do woke-up)", () => {
  const events = [
    { type: "status-cured", side: "player", status: "sleep" },
    { type: "message", key: "woke-up", params: { side: "player" } },
  ] as unknown as FieldEvent[];
  assert.deepEqual(battleLines(container, events, { playerName: "Pikachu", foeName: "Rattata selvagem", partyNames: ["Pikachu"] }), ["Pikachu acordou!"]);
});

test("fala do Campeão na batalha: sem o \"BLUE:\" do começo e com o nome do rival como no resto do jogo", () => {
  assert.equal(trainerSpeech("{RIVAL}: Ei, {PLAYER}!\nEu sou o Campeão! {RIVAL} venceu.", "Ash"), "Ei, Ash! Eu sou o Campeão! Blue venceu.");
});

test("Pursuit na troca: \"volte!\" sai antes do Pursuit e o recolher depois não repete a frase", () => {
  const events = [
    { type: "message", key: "return-mon", params: { side: "player", name: "Pikachu" } },
    { type: "move-used", side: "foe", move: "pursuit" },
    { type: "withdraw", side: "player", partyIndex: 0, name: "Pikachu", announced: true },
  ] as unknown as FieldEvent[];
  const lines = battleLines(container, events, { playerName: "Pikachu", foeName: "Houndour selvagem", partyNames: ["Pikachu"] });
  assert.equal(lines.filter((line) => line === "Pikachu, volte!").length, 1);
  assert.ok(lines.indexOf("Pikachu, volte!") < lines.findIndex((line) => /Pursuit/.test(line)), lines.join(" | "));
  const npc = battleLines(container, [{ type: "message", key: "return-mon", params: { side: "foe", name: "Staryu" } }, { type: "withdraw", side: "foe", partyIndex: 0, name: "Staryu", announced: true }] as unknown as FieldEvent[], npcContext("Líder Misty", "leader-misty"));
  assert.equal(npc.filter((line) => /recolheu/.test(line)).length, 1);
});

test("golpe que falha: a frase do destino da falha em battle_scripts_1.s, e \"Mas falhou!\" só no STRINGID_BUTITFAILED", () => {
  const failed = (reason: string, extra: Record<string, string> = {}) => ({ type: "move-failed", side: "player", move: "explosion", reason, ...extra });
  const events = [
    failed("protected", { target: "foe" }),
    failed("missed"),
    failed("already-asleep", { target: "foe" }),
    failed("already-poisoned", { target: "foe" }),
    failed("already-paralyzed", { target: "foe" }),
    failed("already-confused", { target: "foe" }),
    failed("already-burned", { target: "foe" }),
    failed("not-affected", { target: "foe" }),
    failed("ohko-unaffected", { target: "foe" }),
    failed("hp-full"),
    failed("hp-full", { target: "foe" }),
    failed("stats-wont-increase"),
    failed("stats-wont-decrease", { target: "foe" }),
    failed("safeguard", { target: "foe" }),
    failed("damp", { target: "foe", ability: "damp" }),
    failed("made-ineffective", { target: "foe", ability: "shadow-tag" }),
    failed("failed"),
    failed("weather-failed"),
    failed("protect-failed"),
  ] as unknown as FieldEvent[];
  assert.deepEqual(battleLines(container, events, { playerName: "Pikachu", foeName: "Rattata selvagem", partyNames: ["Pikachu"] }), [
    "Rattata selvagem se protegeu!",
    "O ataque de Pikachu errou!",
    "Rattata selvagem já está dormindo!",
    "Rattata selvagem já está envenenado.",
    "Rattata selvagem já está paralisado!",
    "Rattata selvagem já está confuso!",
    "Rattata selvagem já está queimado.",
    "Rattata selvagem não foi afetado!",
    "Rattata selvagem não é afetado!",
    "O HP de Pikachu está cheio!",
    "O HP de Rattata selvagem está cheio!",
    "Os atributos de Pikachu não podem aumentar mais!",
    "Os atributos de Rattata selvagem não podem diminuir mais!",
    "A equipe de Rattata selvagem está protegida pelo Safeguard!",
    "Damp de Rattata selvagem impede Pikachu de usar Explosion!",
    "Shadow Tag de Rattata selvagem tornou o golpe ineficaz!",
    "Mas falhou!",
    "Mas falhou!",
    "Mas falhou!",
  ]);
});
