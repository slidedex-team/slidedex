import { test } from "node:test";
import assert from "node:assert/strict";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { MoveSlot, PokemonInstance } from "../pokemon/types.js";
import type { SpriteVersionGroup } from "../games.js";
import { NpcBattle, type NpcBattleInput } from "./npc.js";
import type { TrainerBattleState } from "./state.js";
import type { TrainerTurnResult } from "./trainer.js";
import type { FieldEvent } from "./types.js";

const data = await GameData.load();
const PERFECT = { hp: 31, attack: 31, defense: 31, speed: 31, spAttack: 31, spDefense: 31 };
const ZERO = { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 };

const BULBASAUR = 1;
const CHARMANDER = 4;
const PIKACHU = 25;
const GEODUDE = 74;
const MAGIKARP = 129;
const MEWTWO = 150;
const ZIGZAGOON = 263;
const RATTATA = 19;

function moves(...names: string[]): MoveSlot[] {
  return names.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 }));
}

function mon(species: number, level: number, overrides: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species * 100 + level));
  return { ...base, ivs: { ...PERFECT }, evs: { ...ZERO }, nature: "hardy", abilitySlot: 0, ...overrides };
}

function input(overrides: Partial<NpcBattleInput> & Pick<NpcBattleInput, "trainer">, player: PokemonInstance[]): NpcBattleInput {
  return {
    format: "single",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    versionGroup: "emerald",
    environment: "grass",
    prizeMoney: 960,
    seed: 77,
    ...overrides,
  };
}

/** Joga até o fim: primeiro golpe utilizável, primeiro substituto, "não" na pergunta de troca, não aprende golpe. */
function drive(battle: NpcBattle, maxSteps = 400, log: FieldEvent[] = []): FieldEvent[] {
  for (let step = 0; step < maxSteps && battle.awaiting !== "finished"; step++) {
    let result: TrainerTurnResult;
    switch (battle.awaiting) {
      case "action": {
        const request = battle.requests()[0];
        assert.ok(request, "esperando ação sem pedido");
        const move = request.moves.find((option) => option.usable) ?? request.moves[0]!;
        const target = move.targets.find((position) => position === "foe" || position === "foe2");
        result = battle.submit(request.position, { type: "move", moveIndex: move.moveIndex, ...(target ? { target } : {}) });
        break;
      }
      case "switch": {
        const request = battle.requests()[0]!;
        result = battle.chooseSwitch(request.position, request.switchTo[0]!);
        break;
      }
      case "shift":
        result = battle.answerShift(null);
        break;
      case "move-learn":
        result = battle.resolveMoveLearn(null);
        break;
    }
    log.push(...result.events);
  }
  return log;
}

function foeMoves(events: FieldEvent[]): string[] {
  return events.filter((event): event is Extract<FieldEvent, { type: "move-used" }> => event.type === "move-used" && (event.side === "foe" || event.side === "foe2")).map((event) => event.move);
}

for (const versionGroup of ["emerald", "firered-leafgreen"] as SpriteVersionGroup[]) {
  test(`${versionGroup}: AI_SCRIPT_CHECK_BAD_MOVE nunca usa golpe elétrico num Pokémon de Terra`, () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { battle } = NpcBattle.create(
        data,
        input(
          {
            versionGroup,
            seed: Math.imul(seed, 2654435761) >>> 0,
            trainer: { id: "TRAINER_X", name: "Rick", aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], party: [mon(PIKACHU, 20, { moves: moves("thunder-shock", "quick-attack") })] },
          },
          [mon(GEODUDE, 40, { moves: moves("harden") })],
        ),
      );
      const events: FieldEvent[] = [];
      for (let turn = 0; turn < 4 && battle.awaiting === "action"; turn++) events.push(...battle.submit("player", { type: "move", moveIndex: 0 }).events);
      const used = foeMoves(events);
      assert.ok(used.length >= 3, `seed ${seed}: o NPC devia ter agido`);
      assert.ok(!used.includes("thunder-shock"), `seed ${seed}: usou ${used.join(", ")}`);
    }
  });

  test(`${versionGroup}: AI_SCRIPT_TRY_TO_FAINT prefere o golpe que nocauteia`, () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { battle } = NpcBattle.create(
        data,
        input(
          {
            versionGroup,
            seed: Math.imul(seed, 2654435761) >>> 0,
            trainer: { id: "TRAINER_Y", name: "Kai", aiFlags: ["AI_SCRIPT_TRY_TO_FAINT"], party: [mon(CHARMANDER, 30, { moves: moves("scratch", "flamethrower") })] },
          },
          [mon(BULBASAUR, 20, { hp: 30, moves: moves("growl") })],
        ),
      );
      const result = battle.submit("player", { type: "move", moveIndex: 0 });
      assert.deepEqual(foeMoves(result.events), ["flamethrower"], `seed ${seed}`);
    }
  });
}

test("simples até vencer: EXP x1,5 de treinador, pergunta de troca, prêmio e Pickup não quebram", () => {
  const { battle, result: start } = NpcBattle.create(
    data,
    input(
      { trainer: { id: "TRAINER_Z", name: "Joey", aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], party: [mon(RATTATA, 5, { moves: moves("tackle") }), mon(MAGIKARP, 5, { moves: moves("splash") })] } },
      [mon(MEWTWO, 70, { moves: moves("psychic") }), mon(ZIGZAGOON, 10, { moves: moves("tackle") })],
    ),
  );
  assert.ok(start.events.some((event) => event.type === "message" && event.key === "npc-battle-start"));
  const first = battle.submit("player", { type: "move", moveIndex: 0 });
  assert.ok(first.events.some((event) => event.type === "exp-gained" && event.partyIndex === 0));
  assert.equal(battle.awaiting, "shift");
  assert.equal(first.view.npc?.shift?.partyIndex, 1);
  assert.deepEqual(first.view.npc?.shift?.switchTo, [1]);
  const answered = battle.answerShift(null);
  assert.ok(answered.events.some((event) => event.type === "send-out" && event.side === "foe" && event.partyIndex === 1));
  assert.equal(battle.awaiting, "action");
  const events = drive(battle);
  assert.equal(battle.awaiting, "finished");
  assert.deepEqual(battle.outcome, { type: "won", winner: "player", reason: "knockout" });
  assert.deepEqual(battle.npcResult, { victory: true, drew: false, prizeMoney: 960, paydayMoney: 0 });
  assert.ok(events.some((event) => event.type === "message" && event.key === "prize-money"));
});

test("EXP de treinador é 1,5x a da selvagem e vai só para quem enfrentou o Pokémon", () => {
  const foe = mon(RATTATA, 10, { moves: moves("tail-whip") });
  const { battle } = NpcBattle.create(
    data,
    input({ trainer: { id: "TRAINER_E", aiFlags: [], party: [foe, mon(MAGIKARP, 5, { moves: moves("splash") })] } }, [
      mon(MEWTWO, 50, { moves: moves("psychic") }),
      mon(ZIGZAGOON, 10, { moves: moves("tackle") }),
    ]),
  );
  const result = battle.submit("player", { type: "move", moveIndex: 0 });
  const gained = result.events.filter((event): event is Extract<FieldEvent, { type: "exp-gained" }> => event.type === "exp-gained");
  const expYield = data.species(RATTATA)!.expYield;
  assert.deepEqual(gained, [{ type: "exp-gained", partyIndex: 0, amount: Math.trunc((Math.trunc((expYield * 10) / 7) * 150) / 100) }]);
});

test("pergunta de troca: o jogador troca antes do NPC mandar o próximo", () => {
  const { battle } = NpcBattle.create(
    data,
    input(
      { trainer: { id: "TRAINER_S", aiFlags: [], party: [mon(RATTATA, 3, { moves: moves("tail-whip") }), mon(MAGIKARP, 3, { moves: moves("splash") })] } },
      [mon(MEWTWO, 70, { moves: moves("psychic") }), mon(ZIGZAGOON, 30, { moves: moves("tackle") })],
    ),
  );
  battle.submit("player", { type: "move", moveIndex: 0 });
  assert.equal(battle.awaiting, "shift");
  const result = battle.answerShift(1);
  const sendOuts = result.events.filter((event) => event.type === "send-out").map((event) => (event.type === "send-out" ? `${event.side}:${event.partyIndex}` : ""));
  assert.deepEqual(sendOuts, ["player:1", "foe:1"]);
  assert.equal(battle.view().positions.player?.partyIndex, 1);
});

test("estilo SET: sem pergunta de troca", () => {
  const { battle } = NpcBattle.create(
    data,
    input(
      { battleStyle: "set", trainer: { id: "TRAINER_S", aiFlags: [], party: [mon(RATTATA, 3, { moves: moves("tail-whip") }), mon(MAGIKARP, 3, { moves: moves("splash") })] } },
      [mon(MEWTWO, 70, { moves: moves("psychic") }), mon(ZIGZAGOON, 30, { moves: moves("tackle") })],
    ),
  );
  battle.submit("player", { type: "move", moveIndex: 0 });
  assert.equal(battle.awaiting, "action");
});

test("estilo SHIFT: sem reserva viva não pergunta (jumpifcantswitch BS_PLAYER1)", () => {
  const { battle } = NpcBattle.create(
    data,
    input({ trainer: { id: "TRAINER_S", aiFlags: [], party: [mon(RATTATA, 3, { moves: moves("tail-whip") }), mon(MAGIKARP, 3, { moves: moves("splash") })] } }, [
      mon(MEWTWO, 70, { moves: moves("psychic") }),
      mon(ZIGZAGOON, 30, { moves: moves("tackle"), hp: 0 }),
    ]),
  );
  battle.submit("player", { type: "move", moveIndex: 0 });
  assert.equal(battle.awaiting, "action");
});

test("estilo SHIFT: na dupla nunca pergunta (jumpifbattletype BATTLE_TYPE_DOUBLE)", () => {
  const { battle } = NpcBattle.create(
    data,
    input(
      {
        format: "double",
        trainer: { id: "TRAINER_D", aiFlags: [], party: [mon(RATTATA, 3, { moves: moves("tail-whip") }), mon(PIKACHU, 3, { moves: moves("growl") }), mon(MAGIKARP, 3, { moves: moves("splash") })] },
      },
      [mon(MEWTWO, 70, { moves: moves("psychic") }), mon(GEODUDE, 60, { moves: moves("rock-throw") }), mon(ZIGZAGOON, 30, { moves: moves("tackle") })],
    ),
  );
  const events = drive(battle);
  assert.equal(battle.awaiting, "finished");
  assert.ok(!events.some((event) => event.type === "message" && event.key === "enemy-about-to-switch"));
});

test("simples até perder: sem prêmio, derrota conta como fim", () => {
  const { battle } = NpcBattle.create(
    data,
    input({ trainer: { id: "TRAINER_L", aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT"], party: [mon(MEWTWO, 70, { moves: moves("psychic") })] } }, [
      mon(MAGIKARP, 5, { moves: moves("splash") }),
      mon(ZIGZAGOON, 5, { moves: moves("growl") }),
    ]),
  );
  const events = drive(battle);
  assert.equal(battle.awaiting, "finished");
  assert.deepEqual(battle.outcome, { type: "won", winner: "foe", reason: "knockout" });
  assert.deepEqual(battle.npcResult, { victory: false, drew: false, prizeMoney: 0, paydayMoney: 0 });
  assert.ok(events.some((event) => event.type === "message" && event.key === "npc-battle-lost"));
});

test("fuga é recusada sem gastar o turno; Poké Ball é bloqueada e gasta", () => {
  const { battle } = NpcBattle.create(
    data,
    input({ player: { id: "u1", name: "Ana", party: [mon(GEODUDE, 30, { moves: moves("harden") })], bag: { "poke-ball": 2 } }, trainer: { id: "TRAINER_B", aiFlags: [], party: [mon(MAGIKARP, 5, { moves: moves("splash") })] } }, []),
  );
  const run = battle.submit("player", { type: "forfeit" });
  assert.ok(run.events.some((event) => event.type === "message" && event.key === "no-running-from-trainer"));
  assert.equal(battle.view().turn, 1);
  const ball = battle.submit("player", { type: "item", item: "poke-ball" });
  assert.ok(ball.events.some((event) => event.type === "message" && event.key === "trainer-blocked-ball"));
  assert.equal(battle.view().turn, 2);
  assert.deepEqual(battle.view().trainers[0]!.bag, { "poke-ball": 1 });
});

test("o NPC usa o item dele quando o Pokémon está com menos de 1/4 do HP", () => {
  const { battle } = NpcBattle.create(
    data,
    input({ trainer: { id: "TRAINER_I", aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE"], items: ["hyper-potion", null], party: [mon(ZIGZAGOON, 30, { hp: 5, moves: moves("growl") })] } }, [
      mon(GEODUDE, 30, { moves: moves("harden") }),
    ]),
  );
  const result = battle.submit("player", { type: "move", moveIndex: 0 });
  assert.ok(result.events.some((event) => event.type === "item-used" && event.item === "hyper-potion" && event.side === "foe"));
  assert.ok(battle.view().positions.foe!.hp > 5);
  const state = JSON.parse(battle.serialize()) as TrainerBattleState;
  assert.deepEqual(state.npc!.history.trainerItems, [null, null, null, null]);
  const next = battle.submit("player", { type: "move", moveIndex: 0 });
  assert.ok(!next.events.some((event) => event.type === "item-used"));
});

test("dupla contra NPC termina e a IA escolhe alvos do lado do jogador", () => {
  for (const versionGroup of ["emerald", "firered-leafgreen"] as SpriteVersionGroup[]) {
    const { battle } = NpcBattle.create(
      data,
      input(
        {
          format: "double",
          versionGroup,
          trainer: {
            id: "TRAINER_D",
            aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"],
            party: [mon(RATTATA, 20, { moves: moves("tackle", "quick-attack") }), mon(PIKACHU, 20, { moves: moves("thunder-shock", "growl") }), mon(MAGIKARP, 20, { moves: moves("tackle") })],
          },
        },
        [mon(MEWTWO, 60, { moves: moves("psychic", "swift") }), mon(GEODUDE, 40, { moves: moves("rock-throw") }), mon(ZIGZAGOON, 30, { moves: moves("tackle") })],
      ),
    );
    assert.equal(battle.format, "double");
    const events = drive(battle);
    assert.equal(battle.awaiting, "finished", versionGroup);
    assert.equal(battle.npcResult?.victory, true, versionGroup);
    assert.ok(foeMoves(events).length > 0);
  }
});

test("serialize/restore no meio da batalha continua igual", () => {
  const make = () =>
    NpcBattle.create(
      data,
      input(
        {
          seed: 4242,
          trainer: {
            id: "TRAINER_R",
            aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"],
            items: ["super-potion"],
            party: [mon(ZIGZAGOON, 18, { moves: moves("tackle", "growl", "headbutt") }), mon(PIKACHU, 18, { moves: moves("thunder-shock", "quick-attack") })],
          },
        },
        [mon(CHARMANDER, 20, { moves: moves("ember", "scratch") }), mon(GEODUDE, 18, { moves: moves("rock-throw") })],
      ),
    ).battle;
  const a = make();
  a.submit("player", { type: "move", moveIndex: 0 });
  const b = NpcBattle.restore(data, a.serialize());
  drive(a);
  drive(b);
  assert.equal(a.serialize(), b.serialize());
  assert.equal(a.awaiting, "finished");
});

test("TrainerBattle.restore recusa o estado de NPC e vice-versa", async () => {
  const { battle } = NpcBattle.create(data, input({ trainer: { id: "TRAINER_Q", aiFlags: [], party: [mon(MAGIKARP, 5)] } }, [mon(GEODUDE, 10)]));
  const { TrainerBattle } = await import("./trainer.js");
  assert.throws(() => TrainerBattle.restore(data, battle.serialize()));
});

test("treinador: golpe novo depois da vitória não deixa esquecer HM (Cmd_yesnoboxlearnmove, IsHMMove2)", () => {
  const growth = data.species(258)!.growthRate;
  const mudkip = mon(258, 9, { experience: data.experienceForLevel(growth, 10) - 1, moves: moves("tackle", "rock-smash", "mud-slap", "protect") });
  const { battle } = NpcBattle.create(data, input({ trainer: { id: "TRAINER_Z", name: "Lia", aiFlags: [], party: [mon(MAGIKARP, 5, { hp: 1, moves: moves("splash") })] } }, [mudkip]));
  for (let step = 0; step < 20 && battle.awaiting === "action"; step++) battle.submit("player", { type: "move", moveIndex: 0 });
  assert.equal(battle.awaiting, "move-learn");
  assert.deepEqual(battle.view().npc?.pendingMove, { partyIndex: 0, move: "water-gun", known: ["tackle", "rock-smash", "mud-slap", "protect"] });
  assert.throws(() => battle.resolveMoveLearn(1, "u1"), /HM/);
  assert.equal(battle.awaiting, "move-learn");
  battle.resolveMoveLearn(0, "u1");
  assert.notEqual(battle.awaiting, "move-learn");
});

test("Natural Cure: o Pokémon arrastado por Whirlwind sai curado (BattleScript_SuccessForceOut, switchoutabilities BS_TARGET)", () => {
  const CHANSEY = 113;
  assert.equal(data.species(CHANSEY)!.abilities[0], "natural-cure");
  const { battle } = NpcBattle.create(data, input({
    trainer: { id: "T", name: "Rick", aiFlags: [], party: [mon(CHANSEY, 20, { moves: moves("splash"), status: "paralysis" }), mon(MAGIKARP, 20, { moves: moves("splash") })] },
  }, [mon(16, 40, { moves: moves("whirlwind") })]));
  const result = battle.submit("player", { type: "move", moveIndex: 0 });
  assert.ok(result.events.some((event) => event.type === "message" && event.key === "dragged-out"), "o Magikarp foi arrastado");
  const state = JSON.parse(battle.serialize()) as TrainerBattleState;
  const foe = state.trainers.find((trainer) => trainer.side === "foe")!;
  assert.equal(state.positions.foe?.partyIndex, 1);
  assert.equal(foe.party[0]!.status, null);
});
