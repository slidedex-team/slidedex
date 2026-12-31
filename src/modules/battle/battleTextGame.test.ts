import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { BattleCore } from "../../domain/battle/core.js";
import { WildBattle } from "../../domain/battle/engine.js";
import type { BattleState } from "../../domain/battle/state.js";
import { TrainerBattle } from "../../domain/battle/trainer.js";
import type { FieldEvent, WildBattleInput } from "../../domain/battle/types.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../../domain/pokemon/types.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { battleLines } from "./battleText.js";

/** As frases do jogo (gBattleStringsTable, battle_message.c do pokefirered) nos eventos que caíam em texto genérico ou em nenhum. */

const data = await GameData.load();
const container = {
  gameData: data,
  emojis: new EmojiRegistry({ generatedAt: "t", pokemon: {}, items: {}, types: {}, contest: {}, ui: {}, missing: { pokemon: [], items: [] } }),
} as unknown as Container;
const context = () => ({ playerName: "Mudkip", foeName: "Zubat selvagem", partyNames: ["Mudkip"] });
const render = (events: FieldEvent[]) => battleLines(container, events, context());

const moves = (...names: string[]): MoveSlot[] => names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 53 + level));
  return { ...base, heldItem: null, status: null, abilitySlot: 0, ...overrides };
}

/** Batalha selvagem: as linhas da abertura e as do primeiro turno (o jogador usa o golpe 0 com precisão +6). */
function battle(input: Partial<WildBattleInput>, mutate: (state: BattleState) => void = () => {}): { opening: string[]; turn: string[] } {
  const started = WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("splash") })],
    wild: mon(41, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 11,
    playerOtId: 1,
    ...input,
  });
  const state = JSON.parse(started.battle.serialize()) as BattleState;
  state.volatile.player.stages.accuracy = 6;
  mutate(state);
  const result = WildBattle.restore(data, JSON.stringify(state)).submit({ type: "move", moveIndex: 0 });
  const shared = context();
  const opening = battleLines(container, started.result.events as FieldEvent[], shared);
  return { opening, turn: battleLines(container, result.events as FieldEvent[], shared) };
}

test("Protect, Detect e Endure que dão certo: STRINGID_PKMNPROTECTEDITSELF2 e STRINGID_PKMNBRACEDITSELF", () => {
  assert.ok(battle({ party: [mon(258, 30, { moves: moves("protect") })] }).turn.includes("Mudkip se protegeu!"));
  assert.ok(battle({ party: [mon(258, 30, { moves: moves("detect") })] }).turn.includes("Mudkip se protegeu!"));
  assert.ok(battle({ party: [mon(258, 30, { moves: moves("endure") })] }).turn.includes("Mudkip se preparou!"));
});

test("Intimidate: STRINGID_PKMNCUTSATTACKWITH no lugar do \"Ataque diminuiu\"; contra Hyper Cutter, STRINGID_PREVENTEDFROMWORKING", () => {
  const cut = battle({ wild: mon(58, 30, { moves: moves("splash") }) }).opening;
  assert.ok(cut.includes("-# [Intimidate de Zubat selvagem]"));
  assert.ok(cut.includes("Intimidate de Zubat selvagem reduz o Ataque de Mudkip!"));
  assert.ok(!cut.some((line) => line.startsWith("O Ataque de")));
  const blocked = battle({ party: [mon(98, 30, { moves: moves("splash") })], wild: mon(58, 30, { moves: moves("splash") }) }).opening;
  assert.ok(blocked.includes("Hyper Cutter de Krabby impediu que o Intimidate de Zubat selvagem funcionasse!"));
  assert.ok(!blocked.some((line) => line.includes("perda")));
});

test("Drizzle e Sand Stream: a frase da habilidade no lugar da do clima, e o dano da areia com STRINGID_PKMNBUFFETEDBYSANDSTORM", () => {
  const rain = battle({ wild: mon(382, 30, { moves: moves("splash") }) }).opening;
  assert.ok(rain.includes("Drizzle de Zubat selvagem fez chover!"));
  assert.ok(!rain.includes("Começou a chover!"));
  const sand = battle({ wild: mon(248, 30, { moves: moves("splash") }) });
  assert.ok(sand.opening.includes("Sand Stream de Zubat selvagem levantou uma tempestade de areia!"));
  assert.ok(!sand.opening.includes("Uma tempestade de areia se formou!"));
  assert.ok(sand.turn.includes("Mudkip é atingido pela tempestade de areia!"));
});

test("itens segurados: Leftovers (PKMNSITEMRESTOREDHPALITTLE) e Cheri Berry (PKMNSITEMCUREDPARALYSIS) sem a frase genérica", () => {
  const leftovers = battle({ party: [mon(258, 30, { moves: moves("splash"), heldItem: "leftovers" })] }, (state) => {
    state.party[0]!.hp = 10;
  }).turn;
  assert.ok(leftovers.includes("**Leftovers** de Mudkip restaurou um pouco de HP!"));
  assert.ok(!leftovers.some((line) => line.includes("de HP!") && line.startsWith("Mudkip recuperou")));
  const cheri = battle({ party: [mon(258, 30, { moves: moves("splash"), heldItem: "cheri-berry" })] }, (state) => {
    state.party[0]!.status = "paralysis";
  }).turn;
  assert.ok(cheri.includes("**Cheri Berry** de Mudkip curou a paralisia!"));
  assert.ok(!cheri.includes("Mudkip foi curado da paralisia!"));
});

test("golpes sem frase: energia drenada, Heal Bell sem as curas uma a uma e o aroma do Aromatherapy", () => {
  const drain = battle({ party: [mon(258, 30, { moves: moves("giga-drain") })] }, (state) => {
    state.party[0]!.hp = 10;
  }).turn;
  assert.ok(drain.includes("Zubat selvagem teve a energia drenada!"));
  const bell = battle({ party: [mon(258, 30, { moves: moves("heal-bell") })] }, (state) => {
    state.party[0]!.status = "poison";
  }).turn;
  assert.ok(bell.includes("Um sino tocou!"));
  assert.ok(!bell.includes("Mudkip foi curado do veneno!"));
  assert.ok(battle({ party: [mon(258, 30, { moves: moves("aromatherapy") })] }).turn.includes("Um aroma calmante se espalhou pela área!"));
});

test("habilidades do alvo: Levitate (B_MSG_GROUND_MISS), Soundproof, Volt Absorb e Oblivious com a frase do jogo", () => {
  const levitate = battle({ party: [mon(258, 30, { moves: moves("earthquake") })], wild: mon(92, 30, { moves: moves("splash") }) }).turn;
  assert.ok(levitate.includes("Zubat selvagem faz os golpes de Terra errarem com Levitate!"));
  assert.ok(!levitate.some((line) => line.startsWith("Não afeta")));
  assert.ok(battle({ party: [mon(258, 30, { moves: moves("growl") })], wild: mon(100, 30, { moves: moves("splash") }) }).turn.includes("Soundproof de Zubat selvagem bloqueia Growl!"));
  const absorbed = battle({ party: [mon(25, 30, { moves: moves("thunder-shock") })], wild: mon(135, 30, { moves: moves("splash") }) }, (state) => {
    state.wild.hp = 5;
  }).turn;
  assert.ok(absorbed.includes("Zubat selvagem recuperou HP com Volt Absorb!"));
  assert.ok(battle({ party: [mon(258, 30, { moves: moves("attract") })], wild: mon(79, 30, { moves: moves("splash") }) }).turn.includes("Oblivious de Zubat selvagem impede a paixão!"));
});

test("status barrado pela habilidade: STRINGID_PKMNSTAYEDAWAKEUSING e gPRLZPreventionStringIds no lugar do \"Não afeta\"", () => {
  const awake = battle({ party: [mon(258, 30, { moves: moves("hypnosis") })], wild: mon(163, 30, { moves: moves("splash") }) }).turn;
  assert.ok(awake.includes("Zubat selvagem ficou acordado usando Insomnia!"));
  const limber = battle({ party: [mon(258, 30, { moves: moves("thunder-wave") })], wild: mon(106, 30, { moves: moves("splash") }) }).turn;
  assert.ok(limber.includes("Limber de Zubat selvagem impede a paralisia!"));
  assert.ok(!limber.some((line) => line.startsWith("Não afeta")));
});

test("Speed Boost: STRINGID_PKMNRAISEDSPEED no lugar do \"A Velocidade aumentou\"", () => {
  const turn = battle({ party: [mon(291, 30, { moves: moves("splash") })] }).turn;
  assert.ok(turn.includes("Speed Boost de Ninjask aumentou a Velocidade!"));
  assert.ok(!turn.some((line) => line.startsWith("A Velocidade de")));
});

test("status dado por habilidade: o status sai calado e a frase é a do B_MSG_STATUSED_BY_ABILITY, com quem tem a habilidade", () => {
  const started = WildBattle.start(data, {
    party: [mon(258, 30, { moves: moves("tackle") })],
    wild: mon(25, 30, { moves: moves("splash") }),
    bag: {},
    versionGroup: "emerald",
    environment: "grass",
    alreadyCaught: () => false,
    seed: 11,
    playerOtId: 1,
  });
  const core = new BattleCore(data, JSON.parse(started.battle.serialize()) as BattleState);
  core.setMoveEffect({ type: "status", status: "paralysis" }, { attacker: "player", target: "foe", primary: false, certain: false, affectsUser: true, fromAbility: true, statusCause: "static" });
  const events = core.events.filter((event) => event.type === "status" || event.type === "ability");
  assert.deepEqual(events, [
    { type: "status", side: "player", status: "paralysis", cause: "static", quiet: true },
    { type: "ability", side: "foe", ability: "static", message: "status-inflicted", target: "player", status: "paralysis" },
  ]);
  assert.deepEqual(render(events), ["-# [Static de Zubat selvagem]", "Static de Zubat selvagem paralisou Mudkip! Talvez não consiga se mover!"]);
});

test("frases das habilidades depois da etiqueta (printstring de cada BattleScript)", () => {
  const ability = (side: "player" | "foe", name: string, message: string, extra: Record<string, string> = {}) => ({ type: "ability", side, ability: name, message, ...extra });
  const events = [
    ability("foe", "sturdy", "ohko-prevented"),
    ability("foe", "suction-cups", "anchors-itself"),
    ability("foe", "own-tempo", "confusion-prevented"),
    ability("foe", "inner-focus", "flinch-prevented"),
    ability("foe", "clear-body", "stat-loss-prevented"),
    ability("foe", "keen-eye", "stat-loss-prevented", { stat: "accuracy" }),
    ability("foe", "rough-skin", "hurt-attacker", { target: "player" }),
    ability("foe", "cute-charm", "infatuated", { target: "player" }),
    ability("foe", "flash-fire", "made-ineffective", { move: "ember" }),
    ability("foe", "vital-spirit", "made-ineffective"),
    ability("foe", "water-absorb", "made-useless", { move: "surf" }),
    ability("foe", "lightning-rod", "took-attack"),
    ability("foe", "liquid-ooze", "sucked-up-ooze"),
    ability("foe", "rain-dish", "restored-hp-a-little"),
    ability("foe", "shed-skin", "cured-problem", { status: "poison" }),
    ability("foe", "own-tempo", "cured-problem", { status: "confusion" }),
    ability("foe", "wonder-guard", "avoided-damage"),
    ability("foe", "shadow-tag", "prevents-escape"),
    { type: "message", key: "cant-escape" },
    ability("foe", "arena-trap", "prevents-switching"),
    { type: "message", key: "cant-switch", params: { side: "player" } },
    ability("player", "run-away", "fled-using"),
    { type: "run", success: true, quiet: true },
  ] as unknown as FieldEvent[];
  assert.deepEqual(
    render(events).filter((line) => !line.startsWith("-# ")),
    [
      "Zubat selvagem foi protegido por Sturdy!",
      "Zubat selvagem se fixou com Suction Cups!",
      "Own Tempo de Zubat selvagem impede a confusão!",
      "Inner Focus de Zubat selvagem impede o recuo!",
      "Clear Body de Zubat selvagem impede a perda de atributos!",
      "Keen Eye de Zubat selvagem impede a perda de Precisão!",
      "Rough Skin de Zubat selvagem machucou Mudkip!",
      "Cute Charm de Zubat selvagem deixou Mudkip apaixonado!",
      "Flash Fire de Zubat selvagem tornou Ember ineficaz!",
      "Vital Spirit de Zubat selvagem tornou o golpe ineficaz!",
      "Water Absorb de Zubat selvagem tornou Surf inútil!",
      "Lightning Rod de Zubat selvagem atraiu o ataque!",
      "Absorveu o Liquid Ooze!",
      "Rain Dish de Zubat selvagem restaurou um pouco de HP!",
      "Shed Skin de Zubat selvagem curou o envenenamento!",
      "Own Tempo de Zubat selvagem curou a confusão!",
      "Zubat selvagem evitou o dano com Wonder Guard!",
      "Zubat selvagem impede a fuga com Shadow Tag!",
      "Arena Trap de Zubat selvagem impede a troca!",
      "Mudkip fugiu usando Run Away!",
    ],
  );
});

test("frases dos itens segurados depois da etiqueta, com o evento genérico calado", () => {
  const held = (item: string, message: string, extra: Record<string, string> = {}) => ({ type: "held-item", side: "player", item, message, ...extra });
  const events = [
    held("focus-band", "hung-on"),
    held("sitrus-berry", "restored-health"),
    { type: "heal", side: "player", amount: 30, hp: 40, maxHp: 90, cause: "item", quiet: true },
    held("shell-bell", "restored-hp-a-little"),
    held("white-herb", "restored-status"),
    held("mental-herb", "cured-infatuation"),
    held("lum-berry", "cured-problem", { status: "sleep" }),
    { type: "status-cured", side: "player", status: "sleep", quiet: true },
    held("lum-berry", "normalized-status", { status: "burn" }),
    held("persim-berry", "cured-problem", { status: "confusion" }),
    { type: "confusion-ended", side: "player", quiet: true },
    held("liechi-berry", "stat-rose", { stat: "attack" }),
    { type: "stat-change", side: "player", stat: "attack", stages: 1, capped: false, quiet: true },
    held("starf-berry", "stat-rose-sharply", { stat: "spDefense" }),
    held("lansat-berry", "getting-pumped"),
    held("smoke-ball", "fled-using-item"),
  ] as unknown as FieldEvent[];
  assert.deepEqual(
    render(events).filter((line) => !line.startsWith("-# ")),
    [
      "Mudkip aguentou firme usando **Focus Band**!",
      "**Sitrus Berry** de Mudkip restaurou a saúde!",
      "**Shell Bell** de Mudkip restaurou um pouco de HP!",
      "**White Herb** de Mudkip restaurou os atributos!",
      "**Mental Herb** de Mudkip curou a paixão!",
      "**Lum Berry** de Mudkip curou o sono!",
      "**Lum Berry** de Mudkip normalizou o status!",
      "**Persim Berry** de Mudkip curou a confusão!",
      "Usando **Liechi Berry**, o Ataque de Mudkip aumentou!",
      "Usando **Starf Berry**, a Defesa Especial de Mudkip aumentou muito!",
      "Mudkip usou **Lansat Berry** para se concentrar!",
      "Mudkip fugiu usando **Smoke Ball**!",
    ],
  );
});

test("o resto do turno: arrastado pelo Roar, Helping Hand, Present e Wish curando, desobediência, sonho comido e Synchronize barrado", () => {
  const events = [
    { type: "send-out", side: "foe", partyIndex: 1, name: "Zubat", quiet: true },
    { type: "message", key: "dragged-out", params: { side: "foe" } },
    { type: "message", key: "ready-to-help", params: { side: "player", target: "foe" } },
    { type: "heal", side: "foe", amount: 20, hp: 40, maxHp: 90, cause: "present" },
    { type: "heal", side: "player", amount: 45, hp: 90, maxHp: 90, cause: "wish" },
    { type: "damage", side: "player", amount: 5, hp: 85, maxHp: 90, effectiveness: 1, critical: false, cause: "disobedient" },
    { type: "message", key: "dream-eaten", params: { side: "foe" } },
    { type: "message", key: "pelted-by-hail", params: { side: "player" } },
    { type: "damage", side: "foe", amount: 5, hp: 35, maxHp: 90, effectiveness: 1, critical: false, cause: "leech-seed", quiet: true },
    { type: "status-blocked", side: "foe", status: "poison", reason: "type", source: { side: "player", ability: "synchronize" } },
    { type: "status-blocked", side: "foe", status: "poison", reason: "immunity", source: { side: "player", ability: "synchronize" } },
    { type: "status-blocked", side: "foe", status: "burn", reason: "water-veil" },
    { type: "effectiveness", side: "foe", effectiveness: 0, quiet: true },
    { type: "weather", weather: "rain", state: "start", quiet: true },
  ] as unknown as FieldEvent[];
  assert.deepEqual(render(events), [
    "Zubat selvagem foi arrastado para a batalha!",
    "Mudkip está pronto para ajudar Zubat selvagem!",
    "Zubat selvagem recuperou HP!",
    "Mudkip recuperou HP!",
    "Ele se feriu na confusão!",
    "O sonho de Zubat selvagem foi devorado!",
    "Mudkip é atingido pelo granizo!",
    "Synchronize de Mudkip não teve efeito em Zubat selvagem!",
    "Immunity de Zubat selvagem impede que Synchronize de Mudkip funcione!",
    "Water Veil de Zubat selvagem impede queimaduras!",
  ]);
});

test("Reflect, Light Screen, Mist e Safeguard: a frase de quando começam e a de quando acabam", () => {
  const phrases = {
    reflect: ["O Reflect de Mudkip aumentou a Defesa!", "O Reflect de Mudkip acabou!"],
    "light-screen": ["O Light Screen de Mudkip aumentou a Defesa Especial!", "O Light Screen de Mudkip acabou!"],
    mist: ["Mudkip ficou envolto em névoa!", "O Mist de Mudkip acabou!"],
    safeguard: ["A equipe de Mudkip foi coberta por um véu!", "A equipe de Mudkip não está mais protegida pelo Safeguard!"],
  };
  for (const [name, [start, end]] of Object.entries(phrases)) {
    const { battle: engine } = WildBattle.start(data, { party: [mon(258, 30, { moves: moves(name, "splash") })], wild: mon(41, 30, { moves: moves("splash") }), bag: {}, versionGroup: "emerald", environment: "grass", alreadyCaught: () => false, seed: 11, playerOtId: 1 });
    const turns = [0, 1, 1, 1, 1].map((moveIndex) => render(engine.submit({ type: "move", moveIndex }).events as FieldEvent[]));
    assert.ok(turns[0]!.includes(start!), name);
    assert.ok(turns[4]!.includes(end!), name);
  }
});

test("Wish: a frase tem o nome de quem fez o pedido, também do lado do oponente e entre jogadores", () => {
  const { battle: engine } = WildBattle.start(data, { party: [mon(258, 30, { moves: moves("splash") })], wild: mon(41, 30, { moves: moves("wish") }), bag: {}, versionGroup: "emerald", environment: "grass", alreadyCaught: () => false, seed: 11, playerOtId: 1 });
  engine.submit({ type: "move", moveIndex: 0 });
  assert.ok(render(engine.submit({ type: "move", moveIndex: 0 }).events as FieldEvent[]).includes("O desejo de Zubat selvagem se realizou!"));

  const link = TrainerBattle.start(data, {
    format: "single",
    player: [{ id: "a", name: "Ana", party: [mon(258, 30, { moves: moves("wish", "splash") }), mon(25, 30, { moves: moves("splash") })] }],
    foe: [{ id: "b", name: "Beto", party: [mon(41, 30, { moves: moves("splash") })] }],
    versionGroup: "emerald",
    environment: "building",
    seed: 11,
  }).battle;
  link.submit("player", { type: "move", moveIndex: 0 });
  link.submit("foe", { type: "move", moveIndex: 0 });
  link.submit("player", { type: "switch", partyIndex: 1 });
  const { events } = link.submit("foe", { type: "move", moveIndex: 0 });
  const lines = battleLines(container, events, { playerName: "", foeName: "", partyNames: [], field: { names: { player: "Mudkip", foe: "Zubat" }, trainers: { player: "Ana", foe: "Beto" } } });
  assert.ok(lines.includes("O desejo de Mudkip se realizou!"), lines.join("\n"));
});
