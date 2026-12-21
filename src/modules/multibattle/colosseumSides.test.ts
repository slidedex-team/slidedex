import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import type { FieldEvent } from "../../domain/battle/types.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { levelForExperience } from "../../domain/pokemon/experience.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { pokemonStats } from "../../domain/pokemon/stats.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { natureModifiers, STAT_KEYS, type StatBlock } from "../../domain/stats.js";
import type { AnimationStep } from "../battle-anim/index.js";
import { mirroredContext, mirroredEvents, turnAnimationSteps } from "../battle/turnAnimation.js";
import type { BattleScene } from "../battle-render/index.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import {
  atLevel,
  createLobby,
  FLAT_LEVEL,
  flatLevel,
  lobbyCard,
  restoreTeamBattle,
  setLobbyFormat,
  setLobbyLevel,
  setPicks,
  startTeamBattle,
  teamAction,
  teamBattleCard,
  teamIntro,
  teamTurnInput,
} from "./MultiBattleService.js";

const data = await GameData.load();
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

/** u1 (Red) com Pikachu/Charmander no nível 10 e u2 (Leaf) com Squirtle/Bulbasaur no nível 80. */
async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data,
    trainers,
    pokemon,
    bag,
    game,
    battles: new BattleRepository(db),
    teamBattles: new TeamBattleRepository(db),
    emojis: new EmojiRegistry(),
    config: { discord: { prefix: "." } },
  } as unknown as Container;
  const teams = { u1: { gender: "male" as const, level: 10, species: [25, 4] }, u2: { gender: "female" as const, level: 80, species: [7, 1] } };
  let seed = 7;
  for (const [index, [userId, team]] of Object.entries(teams).entries()) {
    await game.register(userId, { trainerId: index + 1, secretId: 9 }, { gender: team.gender, clockOffset: 0 });
    for (const species of team.species) {
      const mon = createPokemon(data, { species, level: team.level, versionGroup: "firered-leafgreen", otId: index + 1, shiny: false }, seededRng(seed++));
      await game.addPokemon(userId, { ...mon, evs: { hp: 40, attack: 252, defense: 0, speed: 100, spAttack: 6, spDefense: 110 } }, null);
    }
  }
  return { container, game };
}

async function lobby(container: Container) {
  const created = await createLobby(container, { guildId: "g", channelId: "c", versionGroup: "firered-leafgreen", players: ["u1", "u2"].map((userId) => ({ userId, name: "T" + userId })) });
  assert.ok("row" in created);
  return created.row;
}

async function ready(container: Container, row: Awaited<ReturnType<typeof lobby>>) {
  for (const userId of ["u1", "u2"]) {
    const picked = await setPicks(container, row, userId, []);
    assert.ok("row" in picked);
    row = picked.row;
  }
  const started = await startTeamBattle(container, row);
  assert.ok("row" in started, "error" in started ? started.error : "");
  return started;
}

/** CalculateMonStats (pokemon.c): HP = (2B + IV + EV/4) * L / 100 + L + 10; os outros (... + 5) * natureza (110/100 ou 90/100). */
function gen3Stats(mon: PokemonInstance, level: number): StatBlock {
  const species = data.species(mon.species)!;
  const { increased, decreased } = natureModifiers(mon.nature);
  const stats = {} as StatBlock;
  for (const stat of STAT_KEYS) {
    const core = Math.floor(((2 * species.baseStats[stat] + mon.ivs[stat] + Math.floor(mon.evs[stat] / 4)) * level) / 100);
    if (stat === "hp") stats[stat] = core + level + 10;
    else stats[stat] = Math.floor(((core + 5) * (stat === increased ? 110 : stat === decreased ? 90 : 100)) / 100);
  }
  return stats;
}

const moveSteps = (steps: AnimationStep[]) => steps.filter((step): step is Extract<AnimationStep, { kind: "move" }> => step.kind === "move");
const texts = (steps: AnimationStep[]) => steps.map((step) => (step.scene.textbox?.mode === "message" ? step.scene.textbox.text : ""));

test("Colosseum: o turno do Time 2 sai espelhado, com o Pokémon do jogador 2 de costas e os mesmos textos", async () => {
  const { container, game } = await setup();
  const started = await ready(container, await lobby(container));
  let row = started.row;
  for (const userId of ["u1", "u2"]) {
    const result = await teamAction(container, row, userId, { kind: "move", moveIndex: 0 });
    assert.ok(result.changed);
    row = result.row;
    if (userId === "u2") {
      assert.ok(result.turn);
      const team1 = teamTurnInput(container, row, result.battle, result.turn, "player");
      const team2 = teamTurnInput(container, row, result.battle, result.turn, "foe");
      const lead1 = (await game.party("u1"))[0]!.data.species;
      const lead2 = (await game.party("u2"))[0]!.data.species;
      // B_POSITION_PLAYER_LEFT (de costas) é o Pokémon de quem vê
      assert.equal((team1.before as BattleScene).player?.species, lead1);
      assert.equal((team1.before as BattleScene).foe?.species, lead2);
      assert.equal((team2.before as BattleScene).player?.species, lead2);
      assert.equal((team2.before as BattleScene).foe?.species, lead1);
      const steps1 = turnAnimationSteps(team1);
      const steps2 = turnAnimationSteps(team2);
      assert.ok(moveSteps(steps1).length > 0);
      const flip = { player: "foe", foe: "player", player2: "foe2", foe2: "player2" } as const;
      assert.deepEqual(
        moveSteps(steps2).map((step) => [step.move, step.attacker, step.target]),
        moveSteps(steps1).map((step) => [step.move, flip[step.attacker], flip[step.target]]),
      );
      assert.deepEqual(texts(steps2), texts(steps1));
    }
  }
});

test("Colosseum: a abertura do lado do Time 2 traz a treinadora dele de costas e o Time 1 de frente", async () => {
  const { container } = await setup();
  const started = await ready(container, await lobby(container));
  const view = restoreTeamBattle(container, started.row).view();
  const team1 = await teamIntro(container, started.row, view);
  const team2 = await teamIntro(container, started.row, view, "foe");
  assert.equal(team1.back, "red");
  assert.deepEqual(team1.fronts, [{ pic: "leaf" }]);
  assert.equal(team2.back, "leaf");
  assert.deepEqual(team2.fronts, [{ pic: "red" }]);
  assert.deepEqual(team2.partyStatus, { player: team1.partyStatus?.foe, foe: team1.partyStatus?.player });
  // o GIF de abertura do Time 2 termina com a própria treinadora mandando o Pokémon dela
  const opening = teamTurnInput(container, started.row, started.battle, started.turn, "foe", team2);
  assert.match(JSON.stringify((opening.after as BattleScene).textbox), /Tu2 enviou/);
  assert.match(JSON.stringify((teamTurnInput(container, started.row, started.battle, started.turn).after as BattleScene).textbox), /Tu1 enviou/);
});

test("espelhar eventos: cada posição vai para o lado oposto (player2 <-> foe2) e os nomes acompanham", () => {
  const events: FieldEvent[] = [
    { type: "move-used", side: "player2", move: "tackle" },
    { type: "damage", side: "foe", amount: 3, hp: 10, maxHp: 13, effectiveness: 1, critical: false, cause: "move" },
    { type: "message", key: "made-substitute", params: { side: "foe2", move: "substitute" } },
    { type: "move-failed", side: "player", move: "tackle", reason: "protected", target: "foe2" },
    { type: "forfeit", side: "player", trainer: "u1" },
    { type: "weather", weather: "rain", state: "continue" },
  ];
  assert.deepEqual(mirroredEvents(events), [
    { type: "move-used", side: "foe2", move: "tackle" },
    { type: "damage", side: "player", amount: 3, hp: 10, maxHp: 13, effectiveness: 1, critical: false, cause: "move" },
    { type: "message", key: "made-substitute", params: { side: "player2", move: "substitute" } },
    { type: "move-failed", side: "foe", move: "tackle", reason: "protected", target: "player2" },
    { type: "forfeit", side: "foe", trainer: "u1" },
    { type: "weather", weather: "rain", state: "continue" },
  ]);
  const opening: FieldEvent[] = [
    { type: "message", key: "trainer-battle-start", params: { format: "single", player: "Ash", foe: "Misty" } },
    { type: "send-out", side: "foe", partyIndex: 0, name: "Squirtle" },
    { type: "send-out", side: "player", partyIndex: 0, name: "Pikachu" },
  ];
  // o oponente manda primeiro, como em cada console
  assert.deepEqual(mirroredEvents(opening), [
    { type: "message", key: "trainer-battle-start", params: { format: "single", player: "Misty", foe: "Ash" } },
    { type: "send-out", side: "foe", partyIndex: 0, name: "Pikachu" },
    { type: "send-out", side: "player", partyIndex: 0, name: "Squirtle" },
  ]);
  const context = mirroredContext({ playerName: "", foeName: "", partyNames: [], field: { names: { player: "Pikachu", foe2: "Onix" }, trainers: { player: "Red", foe2: "Leaf" } } });
  assert.deepEqual(context.field?.names, { foe: "Pikachu", player2: "Onix" });
  assert.deepEqual(context.field?.trainers, { foe: "Red", player2: "Leaf" });
});

test("Colosseum nível 50: só o desafiante muda, zera as confirmações e a cópia sobe e desce para o nível 50 com os atributos da Gen 3", async () => {
  const { container, game } = await setup();
  const real = { u1: (await game.party("u1")).map((owned) => owned.data), u2: (await game.party("u2")).map((owned) => owned.data) };
  let row = await lobby(container);
  assert.match(textOf(lobbyCard(container, row)), /Nível: Normal/);
  const picked = await setPicks(container, row, "u1", []);
  assert.ok("row" in picked);
  row = picked.row;
  const denied = await setLobbyLevel(container, row, "u2", true);
  assert.ok("error" in denied && /Só quem fez o desafio/.test(denied.error));
  const changed = await setLobbyLevel(container, row, "u1", true);
  assert.ok("row" in changed);
  row = changed.row;
  assert.ok(flatLevel(row));
  assert.ok(row.players.every((player) => player.picks.length === 0));
  assert.match(textOf(lobbyCard(container, row)), /todos no nível 50/);
  // voltar ao normal e de novo ao 50
  const normal = await setLobbyLevel(container, row, "u1", false);
  assert.ok("row" in normal && !flatLevel(normal.row));
  const again = await setLobbyLevel(container, (normal as { row: typeof row }).row, "u1", true);
  assert.ok("row" in again);
  row = again.row;
  // trocar o formato não perde o nível
  const double = await setLobbyFormat(container, row, "u1", "double");
  assert.ok("row" in double && flatLevel(double.row));
  const single = await setLobbyFormat(container, (double as { row: typeof row }).row, "u1", "single");
  assert.ok("row" in single);
  const started = await ready(container, single.row);
  const view = started.battle.view();
  for (const [userId, party] of Object.entries(real)) {
    const members = view.trainers.find((trainer) => trainer.id === userId)!.party;
    assert.equal(members.length, party.length);
    for (const [index, member] of members.entries()) {
      const expected = gen3Stats(party[index]!, FLAT_LEVEL);
      assert.equal(member.level, FLAT_LEVEL);
      assert.equal(member.maxHp, expected.hp);
      assert.equal(member.hp, expected.hp);
      const copy = atLevel(data, party[index]!, FLAT_LEVEL);
      assert.deepEqual(pokemonStats(copy, data.species(copy.species)!), expected);
      assert.equal(levelForExperience(data, data.species(copy.species)!.growthRate, copy.experience), FLAT_LEVEL);
    }
  }
  // um subiu (10 -> 50) e o outro desceu (80 -> 50)
  assert.ok(gen3Stats(real.u1[0]!, FLAT_LEVEL).hp > gen3Stats(real.u1[0]!, 10).hp);
  assert.ok(gen3Stats(real.u2[0]!, FLAT_LEVEL).hp < gen3Stats(real.u2[0]!, 80).hp);
  assert.match(textOf(await teamBattleCard(container, started.row, started.battle)), /Rever do meu lado/);
  // os Pokémon de verdade não mudam
  assert.deepEqual((await game.party("u1")).map((owned) => owned.data), real.u1);
  assert.deepEqual((await game.party("u2")).map((owned) => owned.data), real.u2);
});
