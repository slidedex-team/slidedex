import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import type { FieldEvent } from "../../domain/battle/types.js";
import type { AnimationStep } from "../battle-anim/index.js";
import type { BattleScene } from "../battle-render/index.js";
import { GameData } from "../gamedata/GameData.js";
import { turnAnimationSteps } from "./turnAnimation.js";

const container = { gameData: await GameData.load() } as unknown as Container;
const context = { playerName: "Charmander", foeName: "Pidgey selvagem", partyNames: ["Charmander", "Pikachu"] };
const charmander = { species: 4, name: "Charmander", level: 20, gender: "male" as const, hp: 51, maxHp: 51, status: null, shiny: false, partyIndex: 0, exp: { current: 7000, levelStart: 6867, nextLevel: 7754 } };
const pikachu = { species: 25, name: "Pikachu", level: 30, gender: "male" as const, hp: 64, maxHp: 64, status: null, shiny: false, ball: "ultra-ball", partyIndex: 1 };
const pidgey = { species: 16, name: "Pidgey", level: 4, gender: "female" as const, hp: 18, maxHp: 18, status: null, shiny: false };
const scene: BattleScene = { versionGroup: "firered-leafgreen", player: charmander, foe: pidgey, wild: true };

const kinds = (steps: AnimationStep[]) =>
  steps.map((step) => (step.kind === "general" ? step.kind + ":" + ("name" in step.animation ? step.animation.name : step.animation.kind) : step.kind));

test("troca: volta para a bola, o novo sai da bola com o HP de antes do golpe e o turno segue", () => {
  const events: FieldEvent[] = [
    { type: "withdraw", side: "player", partyIndex: 0, name: "Charmander" },
    { type: "send-out", side: "player", partyIndex: 1, name: "Pikachu" },
    { type: "move-used", side: "foe", move: "tackle" },
    { type: "damage", side: "player", amount: 3, hp: 61, maxHp: 64, effectiveness: 1, critical: false, cause: "move" },
  ];
  const after = { ...scene, player: { ...pikachu, hp: 61 } };
  const steps = turnAnimationSteps({ container, before: scene, after, roster: after, events, context });
  assert.deepEqual(kinds(steps), ["general:SwitchOutPlayerMon", "send-out", "move", "hp", "still"]);
  const sent = steps[1] as Extract<AnimationStep, { kind: "send-out" }>;
  assert.equal((sent.scene as BattleScene).player?.hp, 64);
  assert.equal((sent.scene as BattleScene).player?.ball, "ultra-ball");
});

test("captura, clima, Leech Seed e item segurado viram animação; a bola fica no chão na cena final", () => {
  const events: FieldEvent[] = [
    { type: "item-used", item: "great-ball", partyIndex: null },
    { type: "ball-thrown", ball: "great-ball", shakes: 3, caught: true },
  ];
  const steps = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context });
  const thrown = steps.find((step) => step.kind === "general") as Extract<AnimationStep, { kind: "general" }>;
  assert.deepEqual(thrown.animation, { kind: "special", name: "BallThrow", ball: 3, ballCase: 4 });
  assert.deepEqual((steps.at(-1)!.scene as BattleScene).ball, { item: "great-ball", state: "landed" });

  const end: FieldEvent[] = [
    { type: "weather", weather: "rain", state: "continue" },
    { type: "damage", side: "foe", amount: 2, hp: 16, maxHp: 18, effectiveness: 1, critical: false, cause: "leech-seed" },
    { type: "heal", side: "player", amount: 2, hp: 51, maxHp: 51, cause: "leech-seed" },
    { type: "held-item", side: "foe", item: "oran-berry", message: "restored-health" },
    { type: "heal", side: "foe", amount: 2, hp: 18, maxHp: 18, cause: "item" },
  ];
  const before = { ...scene, player: { ...charmander, hp: 49 } };
  assert.deepEqual(kinds(turnAnimationSteps({ container, before, after: scene, roster: scene, events: end, context })), [
    "general:Rain", "general:LeechSeedDrain", "hp", "hp", "general:HeldItemEffect", "hp", "still",
  ]);
});

test("EXP enche a barra, o level up pisca e a barra continua no nível novo", () => {
  const events: FieldEvent[] = [
    { type: "exp-gained", partyIndex: 0, amount: 1000 },
    { type: "level-up", partyIndex: 0, level: 21, stats: { hp: 53, attack: 30, defense: 28, speed: 35, spAttack: 32, spDefense: 29 } },
  ];
  const steps = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context });
  assert.deepEqual(kinds(steps), ["still", "exp", "level-up", "still", "exp", "still"]);
  const last = steps[4] as Extract<AnimationStep, { kind: "exp" }>;
  assert.equal(last.scene.player?.level, 21);
  assert.equal(last.scene.player?.hp, 53);
  const data = container.gameData;
  const growth = data.species(4)!.growthRate;
  assert.equal(last.from, data.experienceForLevel(growth, 21));
  assert.equal(last.to, Math.min(8000, data.experienceForLevel(growth, 22)));
});

test("abertura: o campo desliza, a healthbox do selvagem entra e o jogador joga a bola com o treinador saindo de cena", () => {
  const events: FieldEvent[] = [
    { type: "battle-start", foe: { name: "Pidgey" } as Extract<FieldEvent, { type: "battle-start" }>["foe"] },
    { type: "send-out", side: "player", partyIndex: 0, name: "Charmander" },
  ];
  const steps = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context, intro: { back: "red" } });
  assert.deepEqual(kinds(steps), ["intro-slide", "send-out", "still", "send-out", "still"]);
  const slide = steps[0] as Extract<AnimationStep, { kind: "intro-slide" }>;
  assert.equal(slide.back, "red");
  assert.equal(slide.fronts, undefined);
  assert.equal((slide.scene as BattleScene).foe?.name, "Pidgey");
  assert.equal((slide.scene as BattleScene).player, null);
  const wild = steps[1] as Extract<AnimationStep, { kind: "send-out" }>;
  assert.equal(wild.healthboxOnly, true);
  assert.equal((wild.scene as BattleScene).player, null);
  assert.equal((wild.scene as BattleScene).playerTrainer, "red");
  const thrown = steps[3] as Extract<AnimationStep, { kind: "send-out" }>;
  assert.deepEqual(thrown.trainer, { back: "red" });
  assert.equal((thrown.scene as BattleScene).playerTrainer, null);
  assert.equal((thrown.scene as BattleScene).player?.name, "Charmander");
});

test("mensagens com animação: Wrap no fim do turno, Wish, Ingrain e paixão", () => {
  const events: FieldEvent[] = [
    { type: "message", key: "wrap-damage", params: { side: "foe", move: "wrap" } },
    { type: "message", key: "wish-came-true", params: { side: "player", partyIndex: 0 } },
    { type: "message", key: "ingrain-heal", params: { side: "player" } },
    { type: "message", key: "in-love", params: { side: "foe", target: "player" } },
    { type: "message", key: "protected", params: { side: "foe" } },
  ];
  const steps = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context });
  assert.deepEqual(kinds(steps), ["general:TurnTrap", "general:WishHeal", "general:IngrainHeal", "general:status", "still", "still"]);
  assert.equal((steps[0] as Extract<AnimationStep, { kind: "general" }>).animation.kind === "general" && (steps[0] as { animation: { arg?: number } }).animation.arg, container.gameData.move("wrap")!.id);
});

test("abertura contra treinador: cada treinador joga a bola e a barra de Poké Balls do lado dele sai junto", () => {
  const trainerScene: BattleScene = { ...scene, wild: false };
  const events: FieldEvent[] = [
    { type: "send-out", side: "foe", partyIndex: 0, name: "Pidgey" },
    { type: "send-out", side: "player", partyIndex: 0, name: "Charmander" },
  ];
  const partyStatus = { player: ["healthy", "fainted"] as const, foe: ["healthy"] as const };
  const steps = turnAnimationSteps({ container, before: trainerScene, after: trainerScene, roster: trainerScene, events, context, intro: { back: "red", fronts: [{ pic: "leader-brock" }], partyStatus: { player: [...partyStatus.player], foe: [...partyStatus.foe] } } });
  const sends = steps.filter((step): step is Extract<AnimationStep, { kind: "send-out" }> => step.kind === "send-out");
  assert.deepEqual(sends.map((step) => step.summary), [
    { side: "foe", statuses: ["healthy"] },
    { side: "player", statuses: ["healthy", "fainted"] },
  ]);
  // a barra do jogador continua na cena enquanto o oponente manda o dele
  assert.deepEqual((sends[0]!.scene as BattleScene).partyStatus, { player: ["healthy", "fainted"], foe: null });
  assert.deepEqual((sends[1]!.scene as BattleScene).partyStatus, { player: null, foe: null });
});

test("abertura da multi: cortina, barras entrando, mensagem e os dois de cada lado jogando juntos", () => {
  const mon = (name: string, partyIndex = 0) => ({ species: 25, name, level: 10, gender: "male" as const, hp: 30, maxHp: 30, status: null, shiny: false, partyIndex });
  const double = { versionGroup: "emerald" as const, environment: "link", mons: { player: mon("A"), player2: mon("B"), foe: mon("C"), foe2: mon("D") } };
  const events: FieldEvent[] = [
    { type: "message", key: "trainer-battle-start", params: { format: "multi", player: "Ana & Bia", foe: "Caio & Davi" } },
    { type: "send-out", side: "foe", partyIndex: 0, name: "C" },
    { type: "send-out", side: "foe2", partyIndex: 0, name: "D" },
    { type: "send-out", side: "player", partyIndex: 0, name: "A" },
    { type: "send-out", side: "player2", partyIndex: 0, name: "B" },
  ];
  const balls = ["healthy", "healthy", "empty", "healthy", "empty", "empty"] as const;
  const intro = { back: "brendan", partner: "may", fronts: [{ pic: "brendan" }, { pic: "may" }], partyStatus: { player: [...balls], foe: [...balls] }, slide: true };
  const steps = turnAnimationSteps({ container, before: double, after: double, roster: double, events, context, intro });
  assert.deepEqual(kinds(steps), ["intro-slide", "party-summary", "still", "send-out", "send-out", "still"]);
  const slide = steps[0] as Extract<AnimationStep, { kind: "intro-slide" }>;
  assert.equal(slide.partnerBack, "may");
  assert.equal(slide.fronts?.length, 2);
  const summary = steps[1] as Extract<AnimationStep, { kind: "party-summary" }>;
  assert.deepEqual(summary.summaries.map((entry) => [entry.side, entry.multi]), [["foe", true], ["player", true]]);
  const message = steps[2]!.scene.textbox;
  assert.deepEqual(message, { mode: "message", text: "Caio & Davi querem batalhar!" });
  const players = steps[4] as Extract<AnimationStep, { kind: "send-out" }>;
  assert.deepEqual(players.trainer, { back: "brendan", partnerBack: "may" });
  assert.equal(players.partner, "player2");
  assert.equal(players.summary?.multi, true);
});

test("Pursuit na troca: o \"volte!\" aparece antes do golpe e continua na caixa enquanto o Pokémon volta para a bola", () => {
  const events: FieldEvent[] = [
    { type: "message", key: "return-mon", params: { side: "player", name: "Charmander" } },
    { type: "move-used", side: "foe", move: "pursuit" },
    { type: "damage", side: "player", amount: 3, hp: 48, maxHp: 51, effectiveness: 1, critical: false, cause: "move" },
    { type: "withdraw", side: "player", partyIndex: 0, name: "Charmander", announced: true },
    { type: "send-out", side: "player", partyIndex: 1, name: "Pikachu" },
  ];
  const after = { ...scene, player: pikachu };
  const steps = turnAnimationSteps({ container, before: scene, after, roster: after, events, context });
  const text = (step: AnimationStep) => ((step.scene as BattleScene).textbox as { text?: string } | undefined)?.text ?? "";
  const first = steps.findIndex((step) => /volte!/.test(text(step)));
  const move = steps.findIndex((step) => step.kind === "move");
  const recall = steps.findIndex((step) => step.kind === "general" && "name" in step.animation && step.animation.name === "SwitchOutPlayerMon");
  assert.ok(first >= 0 && first < move && move < recall, kinds(steps).join(", "));
  assert.ok(!/volte!/.test(text(steps[recall]!)), "o recolher não repete a frase");
});

test("Drizzle: a frase da habilidade fica na caixa de texto durante a animação da chuva (BattleScript_DrizzleActivates)", () => {
  const events: FieldEvent[] = [
    { type: "ability", side: "foe", ability: "drizzle", message: "weather-started" },
    { type: "weather", weather: "rain", state: "start", quiet: true },
  ];
  const steps = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context });
  const rain = steps.find((step) => step.kind === "general") as Extract<AnimationStep, { kind: "general" }>;
  assert.deepEqual(rain.animation, { kind: "general", name: "Rain" });
  assert.deepEqual(rain.scene.textbox, { mode: "message", text: "Drizzle de Pidgey selvagem fez chover!" });
});

test("cena desligada: some a animação do golpe e a do status; atributo, barra de HP e Transform continuam (HITMARKER_NO_ANIMATIONS)", () => {
  const events: FieldEvent[] = [
    { type: "move-used", side: "player", move: "scratch" },
    { type: "damage", side: "foe", amount: 5, hp: 13, maxHp: 18, effectiveness: 1, critical: false, cause: "move" },
    { type: "move-used", side: "foe", move: "sand-attack" },
    { type: "stat-change", side: "player", stat: "accuracy", stages: -1, capped: false },
    { type: "status-tick", side: "player", status: "poison" },
    { type: "move-used", side: "foe", move: "transform" },
  ];
  const on = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context });
  const off = turnAnimationSteps({ container, before: scene, after: scene, roster: scene, events, context, sceneOff: true });
  assert.deepEqual(kinds(on), ["move", "hp", "move", "general:stat", "general:status", "move", "still"]);
  // Cmd_attackanimation: BattleScript_Pausex20 no lugar do golpe, menos Transform; Cmd_statusanimation não toca nada
  assert.deepEqual(kinds(off), ["still", "hp", "still", "general:stat", "still", "move", "still"]);
  assert.equal((off[0] as Extract<AnimationStep, { kind: "still" }>).frames, 32);
  assert.equal((off.at(-2) as Extract<AnimationStep, { kind: "move" }>).move, "transform");
  assert.equal((off[1] as Extract<AnimationStep, { kind: "hp" }>).blink, true);
});
