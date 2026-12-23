import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { lcgRng, seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import type { FrontierBattle } from "../campaign/emerald/frontier.js";
import { frontierData } from "../campaign/emerald/frontierData.js";
import { brainParty, fillTrainerParty } from "../campaign/emerald/frontierParty.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { calculateBaseDamage, type BaseDamageParams } from "../../domain/battle/damage.js";
import { NpcBattle, WildBattle } from "../../domain/battle/index.js";
import { freshVolatile, type PyramidRules } from "../../domain/battle/state.js";
import { battleAction, battleMenu, continueIntro, currentBattleView, startBattle } from "./BattleService.js";
import { startFrontierBattle } from "./npcBattle.js";

const data = await GameData.load();
const textOf = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));

interface Note {
  outcome?: number;
  blackout: boolean;
  team?: PokemonInstance[];
  lastMoves?: { player?: string; foe?: string };
  lastSpecies?: { player?: number; foe?: number };
  used?: Record<string, number>;
}

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const notes: Note[] = [];
  const campaigns = { get: async () => undefined, badges: async () => [], noteBattle: async (_: string, note: Note) => void notes.push(note) };
  const container = { gameData: data, trainers, pokemon, bag, game, campaigns, battles: new BattleRepository(db), emojis: new EmojiRegistry(), sprites: { find: () => undefined }, config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  return { container, notes, trainers };
}

const member = (species: number, level: number, moves: string[], heldItem: string | null = null): PokemonInstance => ({
  ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 99, shiny: false }, seededRng(species)),
  moves: moves.map((move) => ({ move, pp: 10, ppUps: 0 })),
  heldItem,
});

const place = { userId: "u1", playerName: "Ash", guildId: "g", channelId: "c", seed: 0x5eed };

function battle(count: number, extra: Partial<FrontierBattle> = {}): FrontierBattle {
  const trainer = frontierData().trainers[0]!;
  const { trainerClass, pic } = frontierData().classes[trainer.facilityClass]!;
  return { facility: "tower", level: 50, foes: [{ name: trainer.name, trainerClass, pic, party: fillTrainerParty(lcgRng(9), { trainerId: 0, count, level: 50 }) }], playerWon: ["Boa luta!"], playerLost: ["Ganhei!"], ...extra };
}

async function play(container: Container): Promise<string[]> {
  const screens: string[] = [];
  for (let step = 0; step < 400; step++) {
    const row = await container.battles.get("u1");
    if (!row) return screens;
    const { view, npc } = currentBattleView(container, row);
    assert.ok(!npc?.shift, "o Battle Frontier não pergunta se quer trocar");
    assert.notEqual(view.awaiting, "move-learn");
    let payload;
    if (npc?.meta.intro) payload = await continueIntro(container, "u1");
    else if (npc?.double?.watching) payload = await battleAction(container, "u1", { kind: "watch" });
    else if (view.awaiting === "switch") payload = await battleAction(container, "u1", { kind: "send", partyIndex: view.party.find((entry) => !entry.fainted && !entry.active)!.partyIndex });
    else {
      const index = Math.max(0, view.player.moves.findIndex((slot) => slot.pp > 0 && !slot.disabled));
      payload = await battleAction(container, "u1", { kind: "move", index });
      const double = npc?.double;
      const targets = double?.view.requests.find((entry) => entry.position === double.acting)?.moves.find((entry) => entry.moveIndex === index)?.targets ?? [];
      if (targets.length > 1 && npc?.meta.frontier !== "palace") payload = await battleAction(container, "u1", { kind: "target", index, target: targets.find((target) => target.startsWith("foe"))! });
    }
    assert.ok(payload);
    screens.push(textOf(payload));
  }
  throw new Error("a batalha não terminou");
}

test("Battle Tower: vencer não dá EXP nem dinheiro, mostra a fala do adversário e devolve a equipe do desafio", async () => {
  const { container, notes, trainers } = await setup();
  const before = (await trainers.find("u1"))!.money;
  const team = [member(150, 100, ["psychic", "thunderbolt", "ice-beam", "flamethrower"], "leftovers")];
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(3) });
  assert.ok("row" in started);
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Você derrotou/);
  assert.match(final, /Boa luta!/);
  assert.equal((await trainers.find("u1"))!.money, before);
  assert.equal(notes[0]!.outcome, 1);
  assert.equal(notes[0]!.team![0]!.experience, team[0]!.experience);
  assert.deepEqual(notes[0]!.team![0]!.evs, team[0]!.evs);
  assert.ok(notes[0]!.team![0]!.moves.some((slot) => slot.pp < 10));
});

test("Battle Tower: perder mostra só a fala do adversário, sem apagar nem tirar dinheiro", async () => {
  const { container, notes, trainers } = await setup();
  const before = (await trainers.find("u1"))!.money;
  await startFrontierBattle(container, { ...place, team: [member(129, 5, ["splash"])], battle: battle(3) });
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Ganhei!/);
  assert.doesNotMatch(final, /apagou|pagou/);
  assert.equal((await trainers.find("u1"))!.money, before);
  assert.deepEqual([notes[0]!.outcome, notes[0]!.blackout], [2, false]);
});

test("Battle Tower: Desistir pergunta antes e termina com B_OUTCOME_FORFEITED", async () => {
  const { container, notes } = await setup();
  await startFrontierBattle(container, { ...place, team: [member(150, 50, ["psychic"])], battle: battle(3) });
  await continueIntro(container, "u1");
  assert.match(textOf((await battleMenu(container, "u1", { kind: "forfeit" }))!), /Quer desistir da partida/);
  const final = textOf((await battleAction(container, "u1", { kind: "run" }))!);
  assert.match(final, /Ash desistiu da batalha/);
  assert.doesNotMatch(final, /Ganhei!/);
  assert.equal(notes[0]!.outcome, 9);
});

test("Battle Tower: a mochila não pode ser usada, e o adversário rouba item com Thief", async () => {
  const { container, notes } = await setup();
  const thief = { ...fillTrainerParty(lcgRng(9), { trainerId: 0, count: 1, level: 50 })[0]!, species: 215, heldItem: null, moves: ["thief"] };
  const foes = [{ ...battle(1).foes[0]!, party: [thief] }];
  await startFrontierBattle(container, { ...place, team: [member(143, 50, ["splash"], "leftovers")], battle: battle(1, { foes }) });
  await continueIntro(container, "u1");
  assert.match(textOf((await battleAction(container, "u1", { kind: "item", item: "potion" }))!), /Não dá para usar itens agora/);
  await play(container);
  assert.equal(notes[0]!.team![0]!.heldItem, null);
});

test("Battle Tower: a Anabel luta com o nome, a foto e os Pokémon de prata dela", async () => {
  const { container } = await setup();
  const { mons, trainer } = frontierData().brains[0]!;
  const foes = [{ brain: trainer, name: "Anabel", trainerClass: "", pic: null, party: brainParty(lcgRng(3), mons[0]) }];
  const started = await startFrontierBattle(container, { ...place, team: [member(150, 50, ["psychic"])], battle: battle(3, { foes }) });
  assert.ok("row" in started);
  const { npc } = currentBattleView(container, started.row);
  assert.match(npc!.meta.name, /Anabel$/);
  assert.equal(npc!.meta.pic, "salon-maiden-anabel");
});

test("Battle Palace: Lutar não abre os golpes nem pergunta o alvo, e a batalha roda sozinha até o fim", async () => {
  const { container, notes } = await setup();
  const team = [member(143, 60, ["body-slam", "earthquake"]), member(94, 60, ["shadow-ball", "psychic"]), member(130, 60, ["surf", "strength"])];
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(3, { facility: "palace", double: true }) });
  assert.ok("row" in started);
  await continueIntro(container, "u1");
  const menu = textOf((await battleMenu(container, "u1", { kind: "main" }))!);
  assert.doesNotMatch(menu, /menu:fight/);
  assert.match(menu, /move:0/);
  const screens = await play(container);
  assert.doesNotMatch(screens.join("\n"), /target:/);
  assert.ok([1, 2, 3].includes(notes[0]!.outcome!));
});

test("Battle Arena: ninguém troca nem escolhe o próximo, e o árbitro aparece no registro", async () => {
  const { container, notes } = await setup();
  const team = [member(143, 50, ["splash", "rest"]), member(94, 50, ["splash"]), member(130, 50, ["splash"])];
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(3, { facility: "arena" }) });
  assert.ok("row" in started);
  await continueIntro(container, "u1");
  const party = textOf((await battleMenu(container, "u1", { kind: "party" }))!);
  assert.match(party, /o Pokémon só sai quando a luta dele é decidida/);
  assert.match(party, /"custom_id":"[^"]*switch:0"[^}]*"disabled":true|"disabled":true[^}]*"custom_id":"[^"]*switch:0"/);
  const screens = await play(container);
  assert.match(screens.join("\n"), /Árbitro/);
  assert.equal(notes[0]!.outcome, 2);
});

/** O selvagem da Battle Pike contra a equipe do desafio. */
async function pikeWild(container: Container, team: PokemonInstance[], foe: PokemonInstance) {
  const species = data.species(foe.species)!;
  const started = await startBattle(container, "u1", { guildId: "g", channelId: "c", region: "hoenn", versionGroup: "emerald", species, pokemon: foe, spawnedAt: 0 } as unknown as Parameters<typeof startBattle>[2], "c", { frontier: { facility: "pike", team }, seed: 0x5eed });
  assert.ok("row" in started);
  return started;
}

test("Battle Pike: vencer um selvagem não dá EXP nem registra na Pokédex, a mochila não abre e a cópia volta machucada", async () => {
  const { container, notes } = await setup();
  const seen: unknown[] = [];
  Object.assign(container, { pokedex: { markSeen: async (_: string, mons: unknown[]) => void seen.push(...mons), get: async () => undefined } });
  const team = [member(150, 50, ["psychic", "thunderbolt", "ice-beam", "flamethrower"])];
  const { payload } = await pikeWild(container, team, member(336, 46, ["toxic", "glare", "body-slam", "sludge-bomb"]));
  const buttons = textOf(payload);
  assert.match(buttons, /"disabled":true[^}]*"label":"Mochila"|"label":"Mochila"[^}]*"disabled":true/);
  assert.match(buttons, /Fugir/);
  const final = (await play(container)).at(-1)!;
  assert.doesNotMatch(final, /EXP/);
  assert.equal(notes[0]!.outcome, 1);
  assert.equal(notes[0]!.team![0]!.experience, team[0]!.experience);
  assert.ok(notes[0]!.team![0]!.moves.some((slot) => slot.pp < 10));
  assert.deepEqual(seen, []);
});

test("Battle Pike: perder para um selvagem não tira dinheiro, não manda ao Centro Pokémon e não muda a amizade", async () => {
  const { container, notes, trainers } = await setup();
  const before = (await trainers.find("u1"))!.money;
  const team = [member(129, 5, ["splash"])];
  await pikeWild(container, team, member(336, 46, ["body-slam", "body-slam", "body-slam", "body-slam"]));
  await play(container);
  assert.equal(notes[0]!.outcome, 2);
  assert.equal(notes[0]!.blackout, false);
  assert.equal(notes[0]!.team![0]!.hp, 0);
  assert.equal(notes[0]!.team![0]!.friendship, team[0]!.friendship);
  assert.equal((await trainers.find("u1"))!.money, before);
});

test("Battle Pike: na dupla são dois treinadores com um Pokémon cada, e quem já desmaiou fica no banco", async () => {
  const { container, notes } = await setup();
  const fainted = { ...member(129, 50, ["splash"]), hp: 0 };
  const team = [fainted, member(150, 100, ["psychic", "thunderbolt", "ice-beam", "flamethrower"]), member(249, 100, ["surf", "ice-beam", "psychic", "thunderbolt"])];
  const [foe] = battle(1).foes;
  const started = await startFrontierBattle(container, { ...place, team, battle: battle(1, { facility: "pike", foes: [foe!, { ...foe!, name: "OUTRO" }], playerWon: ["Boa luta!", "Também gostei!"] }) });
  assert.ok("row" in started);
  assert.deepEqual(currentBattleView(container, started.row).npc!.double!.view.positions.player?.species, 150);
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Boa luta! Também gostei!/);
  assert.equal(notes[0]!.outcome, 1);
  assert.equal(notes[0]!.team![0]!.hp, 0);
});

const multi = (partner: [number, string[]], foes: [number, string[]]): FrontierBattle => {
  const [foe] = battle(1).foes;
  const pair = ([species, moves]: [number, string[]], names: number[]) => names.map((offset) => ({ ...foe!.party[0]!, species: species + offset, moves, heldItem: null }));
  return battle(2, {
    foes: [{ ...foe!, party: pair(foes, [0, 1]) }, { ...foe!, name: "OUTRO", party: pair(foes, [0, 1]) }],
    partner: { name: "JOANA", trainerClass: foe!.trainerClass, pic: "lass", party: pair(partner, [0, 1]) },
    playerWon: ["Boa luta!", "Também gostei!"],
    playerLost: ["Ganhei!", "Ganhamos!"],
  });
};

test("Battle Tower Multi: quando os Pokémon do jogador caem, o parceiro segue sozinho, um turno por vez, e ainda pode vencer", async () => {
  const { container, notes } = await setup();
  const team = [member(101, 50, ["memento"]), member(101, 50, ["memento"])];
  const started = await startFrontierBattle(container, { ...place, team, battle: multi([150, ["psychic", "thunderbolt"]], [10, ["tackle"]]) });
  assert.ok("row" in started);
  const { npc } = currentBattleView(container, started.row);
  assert.deepEqual(npc!.meta.partner!.back, { front: "lass" });
  assert.match(npc!.meta.partner!.name, /Joana$/);
  assert.equal(npc!.meta.background, "link");
  let alone = 0;
  for (let step = 0; step < 100; step++) {
    const row = await container.battles.get("u1");
    if (!row) break;
    const { view, npc: info } = currentBattleView(container, row);
    if (!info!.double!.watching) {
      if (info!.meta.intro) await continueIntro(container, "u1");
      else if (view.awaiting === "switch") await battleAction(container, "u1", { kind: "send", partyIndex: 1 });
      else {
        const { targets } = info!.double!.view.requests[0]!.moves[0]!;
        await battleAction(container, "u1", targets.length > 1 ? { kind: "target", index: 0, target: targets.find((target) => target.startsWith("foe"))! } : { kind: "move", index: 0 });
      }
      continue;
    }
    alone++;
    assert.ok(view.party.every((entry) => entry.fainted));
    const card = textOf((await battleMenu(container, "u1", { kind: "main" }))!);
    assert.match(card, /"label":"Continuar"/);
    assert.doesNotMatch(card, /"label":"(Lutar|Mochila|Desistir)"/);
    await battleAction(container, "u1", { kind: "watch" });
    const after = await container.battles.get("u1");
    if (after) assert.equal(currentBattleView(container, after).view.turn, view.turn + 1);
  }
  assert.ok(alone > 0);
  assert.equal(notes[0]!.outcome, 1);
  assert.deepEqual(notes[0]!.team!.map((entry) => [entry.species, entry.hp]), [[101, 0], [101, 0]]);
});

test("Battle Tower Multi: a derrota só vem quando os quatro caem, com a fala dos dois adversários", async () => {
  const { container, notes } = await setup();
  const team = [member(129, 1, ["splash"]), member(129, 1, ["splash"])];
  await startFrontierBattle(container, { ...place, team, battle: multi([10, ["tackle"]], [150, ["psychic", "thunderbolt"]]) });
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Ganhei!/);
  assert.match(final, /Ganhamos!/);
  assert.equal(notes[0]!.outcome, 2);
});

const pyramid = (run = 128): PyramidRules => ({ run, pickup: { items: ["hyper-potion", "fluffy-tail", "cheri-berry", "ether", "lum-berry", "revive", "bright-powder", "shell-bell", "max-revive", "sacred-ash"], chances: [30, 40, 50, 60, 70, 80, 85, 90, 95, 100] }, open: true });

async function pyramidWild(container: Container, team: PokemonInstance[], foe: PokemonInstance, rules: PyramidRules, bag: Record<string, number>) {
  Object.assign(container, { text: { itemDescription: () => undefined } });
  const started = await startBattle(container, "u1", { guildId: "g", channelId: "c", region: "hoenn", versionGroup: "emerald", species: data.species(foe.species)!, pokemon: foe, spawnedAt: 0 } as unknown as Parameters<typeof startBattle>[2], "c", { seed: 1, frontier: { facility: "pyramid", team, bag, pyramid: rules } });
  assert.ok("row" in started);
  return started;
}

test("Battle Pyramid: na batalha a mochila é a Battle Bag, e o item gasto sai dela, não da mochila de verdade", async () => {
  const { container, notes } = await setup();
  await container.bag.add("u1", "hyper-potion", 5);
  const team = [{ ...member(150, 50, ["psychic", "thunderbolt", "ice-beam", "flamethrower"]), hp: 1 }];
  const { payload } = await pyramidWild(container, team, member(336, 5, ["splash"]), pyramid(), { "hyper-potion": 2, "bright-powder": 1 });
  assert.doesNotMatch(textOf(payload), /"disabled":true[^}]*"label":"Mochila"|"label":"Mochila"[^}]*"disabled":true/);
  const bag = textOf((await battleMenu(container, "u1", { kind: "bag" }))!);
  assert.match(bag, /Battle Bag/);
  assert.match(bag, /Hyper Potion ×2/);
  assert.match(textOf((await battleMenu(container, "u1", { kind: "bag", cursor: 1 }))!), /"disabled":true[^}]*"label":"Usar Bright ?Powder"|"label":"Usar Bright ?Powder"[^}]*"disabled":true/i);
  await battleAction(container, "u1", { kind: "item", item: "hyper-potion", partyIndex: 0 });
  await play(container);
  assert.deepEqual(notes[0]!.used, { "hyper-potion": 1 });
  assert.equal((await container.bag.get("u1"))["hyper-potion"], 5);
});

/** Só o motor, para repetir a batalha com muitas sementes. */
const wildBattle = (party: PokemonInstance[], wild: PokemonInstance, rules: PyramidRules, seed: number) =>
  WildBattle.start(data, { party, wild, bag: {}, versionGroup: "emerald", environment: "building", alreadyCaught: () => true, frontier: "pyramid", pyramid: rules, seed }).battle;

test("Battle Pyramid: a fuga depende do andar mesmo para quem é mais rápido ou tem Run Away, menos com a Smoke Ball", () => {
  const escapes = (mon: PokemonInstance, run: number) =>
    Array.from({ length: 200 }, (_, seed) => {
      const battle = wildBattle([mon], member(336, 50, ["splash"]), pyramid(run), (seed + 1) * 7919);
      battle.submit({ type: "run" });
      return battle.outcome?.type === "fled";
    }).filter(Boolean).length;
  const fast = escapes(member(150, 50, ["splash"]), 40);
  assert.ok(fast > 20 && fast < 140, String(fast));
  assert.ok(escapes(member(150, 50, ["splash"]), 80) > fast);
  const runner = escapes(member(19, 50, ["splash"]), 40);
  assert.ok(runner > 20 && runner < 140, String(runner));
  assert.equal(escapes(member(150, 50, ["splash"], "smoke-ball"), 1), 200);
});

test("Battle Pyramid: o Pickup acha os itens da rodada, contra selvagens e contra treinadores", () => {
  const picker = { ...member(263, 100, ["splash"]), abilitySlot: 0 as const };
  const team = () => [member(150, 100, ["psychic"]), picker, picker].map((mon) => ({ ...mon }));
  const found = { wild: new Set<string>(), trainer: new Set<string>() };
  const keep = (set: Set<string>, party: PokemonInstance[]) => party.forEach((mon) => mon.heldItem && set.add(mon.heldItem));
  for (let seed = 1; seed <= 150; seed++) {
    const wild = wildBattle(team(), member(66, 5, ["splash"]), pyramid(), seed * 104729);
    wild.submit({ type: "move", moveIndex: 0 });
    assert.equal(wild.outcome?.type, "foe-fainted");
    keep(found.wild, (JSON.parse(wild.serialize()) as { party: PokemonInstance[] }).party);
    const { battle: trainer } = NpcBattle.create(data, { format: "single", player: { id: "u1", party: team() }, trainer: { id: "t", party: [member(66, 5, ["splash"])], aiFlags: [], items: [] }, versionGroup: "emerald", environment: "building", prizeMoney: 0, frontier: "pyramid", pyramid: pyramid(), seed: seed * 104729 });
    trainer.submit("player", { type: "move", moveIndex: 0 });
    assert.equal(trainer.npcResult?.victory, true);
    keep(found.trainer, trainer.parties().u1!);
  }
  for (const items of Object.values(found)) {
    assert.ok(items.size > 3, [...items].join());
    for (const item of items) assert.ok(pyramid().pickup.items.includes(item), item);
  }
});

const latios = { side: "player", species: { dex: 381, types: ["dragon", "psychic"] }, instance: { status: null }, ability: "levitate", stats: { attack: 100, defense: 100, speed: 100, spAttack: 100, spDefense: 100 }, level: 50, hp: 100, maxHp: 100, types: ["dragon", "psychic"], volatile: freshVolatile(), hold: { effect: "SOUL_DEW", param: 0 } };
const soulDew = { attacker: latios, defender: { ...latios, side: "foe", hold: { effect: null, param: 0 } }, power: 80, type: "psychic", critical: false, defenderSide: null, weather: null, explosion: false, solarBeam: false, plusOnField: false, minusOnField: false } as unknown as BaseDamageParams;

test("Soul Dew não faz nada no Battle Frontier", () => {
  const plain = calculateBaseDamage({ ...soulDew, frontier: true });
  assert.ok(calculateBaseDamage(soulDew) > plain);
  assert.equal(plain, calculateBaseDamage({ ...soulDew, attacker: { ...soulDew.attacker, hold: { effect: null, param: 0 } } as typeof soulDew.attacker }));
});

test("Battle Dome: a batalha devolve o último golpe de cada lado, que a chave mostra", async () => {
  const { container, notes } = await setup();
  const [foe] = battle(2).foes;
  const party = foe!.party.map((mon) => ({ ...mon, moves: ["quick-attack"] }));
  await startFrontierBattle(container, { ...place, team: [member(150, 50, ["psychic"])], battle: battle(2, { facility: "dome", foes: [{ ...foe!, party }] }) });
  const final = (await play(container)).at(-1)!;
  assert.match(final, /Boa luta!/);
  assert.deepEqual([notes[0]!.outcome, notes[0]!.lastMoves], [1, { player: "psychic", foe: "quick-attack" }]);

  await startFrontierBattle(container, { ...place, team: [member(129, 5, ["splash"])], battle: battle(2, { facility: "dome", foes: [{ ...foe!, party }] }) });
  await play(container);
  assert.deepEqual([notes[1]!.outcome, notes[1]!.lastMoves?.foe], [2, "quick-attack"]);

  await startFrontierBattle(container, { ...place, team: [member(150, 50, ["psychic"])], battle: battle(2) });
  await play(container);
  assert.equal(notes[2]!.lastMoves, undefined);
  assert.deepEqual([notes[1]!.lastSpecies, notes[2]!.lastSpecies], [undefined, { player: 150, foe: battle(2).foes[0]!.party.at(-1)!.species }], "a Tower devolve os últimos Pokémon em campo");
});
