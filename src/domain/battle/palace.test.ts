import assert from "node:assert/strict";
import { test } from "node:test";
import { GameData } from "../../modules/gamedata/GameData.js";
import { createPokemon, withPersonality } from "../pokemon/create.js";
import { seededRng } from "../pokemon/rng.js";
import type { PokemonInstance } from "../pokemon/types.js";
import { NpcBattle, type NpcBattleInput } from "./npc.js";
import { natureIndex, palaceGroup, palaceMoveGroup } from "./palace.js";
import type { FieldEvent } from "./types.js";

const data = await GameData.load();
const NATURE = { hardy: 0, relaxed: 7, gentle: 21, sassy: 22 };

function mon(species: number, nature: number, moves: string[], extra: Partial<PokemonInstance> = {}): PokemonInstance {
  const base = createPokemon(data, { species, level: 50, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species));
  return { ...withPersonality(base, data.species(species)!, 25 * 40 + nature), moves: moves.map((move) => ({ move, pp: data.move(move)!.pp, ppUps: 0 })), ...extra };
}

function start(player: PokemonInstance[], foe: PokemonInstance[], extra: Partial<NpcBattleInput> = {}): NpcBattle {
  return NpcBattle.create(data, {
    format: "single",
    player: { id: "u1", name: "Ana", party: player, otId: 1 },
    trainer: { id: "t", name: "T", party: foe, aiFlags: ["AI_SCRIPT_CHECK_BAD_MOVE", "AI_SCRIPT_TRY_TO_FAINT", "AI_SCRIPT_CHECK_VIABILITY"], items: [] },
    versionGroup: "emerald",
    environment: "building",
    prizeMoney: 0,
    frontier: "palace",
    ...extra,
  }).battle;
}

const fight = (battle: NpcBattle) => battle.submit("player", { type: "move", moveIndex: 0 }).events;
const used = (events: FieldEvent[], side: string) => events.flatMap((event) => (event.type === "move-used" && event.side === side ? [event.move] : []));
const messages = (events: FieldEvent[]) => events.flatMap((event) => (event.type === "message" ? [event.key] : []));

test("Battle Palace: os grupos dos golpes e as chances de cada natureza", () => {
  const group = (move: string) => palaceMoveGroup(data.move(move)!);
  assert.deepEqual(["tackle", "earthquake", "swords-dance", "recover", "growl", "toxic", "spikes", "counter"].map(group), ["attack", "attack", "defense", "defense", "support", "support", "support", "support"]);
  const share = (nature: number, low: boolean) => {
    const counts = { attack: 0, defense: 0, support: 0 };
    for (let percent = 0; percent < 100; percent++) counts[palaceGroup(nature, low, percent)]++;
    return [counts.attack, counts.defense, counts.support];
  };
  assert.deepEqual(share(NATURE.hardy, false), [61, 7, 32]);
  assert.deepEqual(share(NATURE.sassy, false), [88, 6, 6]);
  assert.deepEqual(share(NATURE.sassy, true), [22, 20, 58]);
  assert.deepEqual(share(NATURE.gentle, true), [90, 5, 5]);
  assert.equal(natureIndex(1000 + NATURE.gentle), NATURE.gentle);
});

test("Battle Palace: o golpe pedido não importa, o Pokémon escolhe pela natureza", () => {
  const counts: Record<string, number> = {};
  for (let seed = 1; seed <= 300; seed++) {
    const battle = start([mon(143, NATURE.sassy, ["growl", "harden", "tackle"])], [mon(143, NATURE.hardy, ["splash"])], { seed });
    const move = used(fight(battle), "player")[0] ?? "nenhum";
    counts[move] = (counts[move] ?? 0) + 1;
  }
  assert.ok(counts.tackle! > 240 && counts.tackle! < 285, JSON.stringify(counts));
  assert.ok(counts.growl! > 0 && counts.harden! > 0, JSON.stringify(counts));
  assert.equal(counts.nenhum, undefined);
});

test("Battle Palace: sem golpe do grupo sorteado, metade das vezes o Pokémon não consegue agir", () => {
  let acted = 0;
  let incapable = 0;
  for (let seed = 1; seed <= 400; seed++) {
    // Relaxed com mais de 50% do HP: 25% de ataque, então em 75% das vezes não há golpe do grupo
    const events = fight(start([mon(143, NATURE.relaxed, ["tackle"])], [mon(143, NATURE.hardy, ["splash"])], { seed }));
    if (used(events, "player").length) acted++;
    if (events.some((event) => event.type === "message" && event.key === "incapable-of-power" && event.params?.side === "player")) incapable++;
  }
  assert.equal(acted + incapable, 400);
  assert.ok(incapable > 110 && incapable < 190, "perto de 37,5%: " + incapable);
});

test("Battle Palace: com metade do HP a natureza avisa uma vez, e quem entra machucado não avisa", () => {
  const battle = start([mon(143, NATURE.gentle, ["splash"], { hp: 40 }), mon(143, NATURE.gentle, ["splash"], { hp: 40 })], [mon(129, NATURE.hardy, ["splash"])], { seed: 3 });
  assert.equal(messages(fight(battle)).filter((key) => key === "palace-glint").length, 1);
  assert.ok(!messages(fight(battle)).includes("palace-glint"));
  const switched = battle.submit("player", { type: "switch", partyIndex: 1 });
  assert.ok(!messages(switched.events).some((key) => key.startsWith("palace-")));
});

test("Battle Palace: quem dorme e não consegue agir continua contando o sono", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const battle = start([mon(143, NATURE.relaxed, ["tackle"], { status: "sleep", sleepTurns: 2 })], [mon(143, NATURE.hardy, ["splash"])], { seed });
    assert.ok(messages([...fight(battle), ...fight(battle)]).includes("woke-up"), "semente " + seed);
  }
});

test("Battle Palace em dupla: cada um escolhe o golpe e o alvo, e a batalha chega ao fim", () => {
  const team = () => [mon(143, NATURE.sassy, ["body-slam", "rest"]), mon(94, NATURE.hardy, ["shadow-ball", "curse", "toxic"]), mon(130, NATURE.gentle, ["surf", "dragon-dance"])];
  for (let seed = 1; seed <= 15; seed++) {
    const battle = start(team(), team(), { format: "double", seed });
    for (let turn = 0; turn < 600 && battle.awaiting !== "finished"; turn++) {
      const request = battle.view().requests[0]!;
      if (request.kind === "switch") battle.chooseSwitch(request.position, request.switchTo[0]!);
      else battle.submit(request.position, { type: "move", moveIndex: 0 });
    }
    assert.equal(battle.awaiting, "finished", "semente " + seed);
  }
});
