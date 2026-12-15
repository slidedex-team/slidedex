import assert from "node:assert/strict";
import { test } from "node:test";
import { mapEntry, resumeScript } from "./engine.js";
import { answerScript, startScript, type PartyMember, type ScriptHost } from "./script.js";
import { formatInches, monSize, monSizeHash } from "./sizeRecord.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";

function serviceHost(party: PartyMember[]) {
  const forgotten: [number, number][] = [];
  const massaged: number[] = [];
  const host: ScriptHost = {
    world: loadWorld(),
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant,
    speciesDex: (constant) => ({ SPECIES_EGG: 412, SPECIES_MAGIKARP: 129 })[constant],
    speciesName: (dex) => ({ 4: "Charmander", 16: "Pidgey", 129: "Magikarp" })[dex] ?? "?",
    speciesHeight: (dex) => ({ 129: 9 })[dex],
    addItem: async () => true,
    removeItem: async () => true,
    hasItem: async () => false,
    giveMon: async () => undefined,
    heal: async () => {},
    pokedex: async () => ({ seen: 0, caught: 0 }),
    money: async () => 3000,
    spendMoney: async () => true,
    party: async () => party.map((member) => ({ ...member, moves: member.moves && [...member.moves] })),
    tradeMon: async () => {},
    moveName: (constant) => ({ scratch: "Scratch", growl: "Growl", ember: "Ember" })[constant] ?? constant,
    async massage(pokemonId) {
      massaged.push(pokemonId);
    },
    async forgetMove(pokemonId, index) {
      forgotten.push([pokemonId, index]);
      const member = party.find((entry) => entry.id === pokemonId)!;
      member.moves = member.moves!.filter((_, i) => i !== index);
    },
  };
  return { host, forgotten, massaged };
}

const pauseOf = (host: ScriptHost) => host.state.script?.pause;

test("Move Deleter (Fuchsia): escolhe o Pokémon na equipe, o golpe no resumo e ele esquece", async () => {
  const party: PartyMember[] = [{ id: 7, dex: 4, level: 12, name: "Charmander", moves: ["scratch", "growl", "ember"] }];
  const { host, forgotten } = serviceHost(party);
  await startScript(host, "FuchsiaCity_House3_EventScript_MoveDeleter", mapEntry);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "party", purpose: "choose" });
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.deepEqual(pauseOf(host), { kind: "forget-move", pokemonId: 7 });
  host.state.vars.VAR_0x8005 = 1;
  await resumeScript(host);
  assert.equal(host.state.strVars.STR_VAR_2, "Growl");
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(forgotten, [[7, 1]]);
  assert.deepEqual(party[0]!.moves, ["scratch", "ember"]);
  assert.equal(host.state.script, undefined);
});

test("Move Deleter: desistir na equipe ou no resumo não apaga nada, e com um golpe só ele recusa", async () => {
  const party: PartyMember[] = [{ id: 1, dex: 16, level: 5, name: "Pidgey", moves: ["growl"] }];
  const { host, forgotten } = serviceHost(party);
  await startScript(host, "FuchsiaCity_House3_EventScript_MoveDeleter", mapEntry);
  await answerScript(host, 1, mapEntry);
  host.state.vars.VAR_0x8004 = 6;
  await resumeScript(host);
  assert.equal(host.state.script, undefined, "desistiu na tela de equipe");
  await startScript(host, "FuchsiaCity_House3_EventScript_MoveDeleter", mapEntry);
  await answerScript(host, 1, mapEntry);
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.equal(host.state.script, undefined, "só sabe um golpe");
  assert.deepEqual(forgotten, []);
});

test("Name Rater (Lavender): troca o apelido do escolhido e recusa Pokémon de troca", async () => {
  const party: PartyMember[] = [
    { id: 3, dex: 4, level: 12, name: "Charmander" },
    { id: 4, dex: 16, level: 9, name: "Pidgey", traded: true },
  ];
  const { host } = serviceHost(party);
  await startScript(host, "LavenderTown_House2_EventScript_NameRater", mapEntry);
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "party", purpose: "choose" });
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "nickname", pokemonId: 3, rename: true });
  party[0]!.name = "Chama";
  await resumeScript(host);
  assert.equal(host.state.strVars.STR_VAR_1, "Chama");
  assert.equal(host.state.script, undefined);

  await startScript(host, "LavenderTown_House2_EventScript_NameRater", mapEntry);
  await answerScript(host, 1, mapEntry);
  host.state.vars.VAR_0x8004 = 1;
  await resumeScript(host);
  assert.equal(host.state.script, undefined, "o nome de um Pokémon de troca não muda");
});

test("Daisy (depois da Liga): massagem no Pokémon escolhido e espera de 500 passos", async () => {
  const party: PartyMember[] = [{ id: 9, dex: 4, level: 40, name: "Charmander", friendship: 100 }];
  const { host, massaged } = serviceHost(party);
  host.state.flags.push("FLAG_SYS_GAME_CLEAR");
  host.state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER = 500;
  await startScript(host, "PalletTown_RivalsHouse_EventScript_GroomMon", mapEntry);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "party", purpose: "choose" });
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.deepEqual(massaged, [9]);
  assert.equal(host.state.vars.VAR_MASSAGE_COOLDOWN_STEP_COUNTER, 0);
  assert.equal(host.state.script, undefined);
});

test("tamanho do Pokémon (pokemon_size_record.c): hash dos IVs e da personalidade, faixas e polegadas", () => {
  assert.equal(monSizeHash(0, { hp: 0, attack: 0, defense: 0, speed: 0, spAttack: 0, spDefense: 0 }), 0);
  // hi = ((5 ^ 3) * 7) ^ 0x34 = 42 ^ 52 = 30; lo = ((2 ^ 9) * 4) ^ 0x12 = 44 ^ 18 = 62
  assert.equal(monSizeHash(0xab1234, { hp: 7, attack: 5, defense: 3, speed: 4, spAttack: 2, spDefense: 9 }), (30 << 8) + 62);
  assert.equal(monSize(9, 0), 261);
  assert.equal(monSize(9, 32710), 900);
  assert.equal(monSize(9, 65535), 1552);
  assert.equal(formatInches(900), "35,4");
  assert.equal(formatInches(261), "10,2");
});

test("Pescador da Rota 12: o primeiro Magikarp vira o recorde e ganha a Net Ball, um menor não", async () => {
  const party: PartyMember[] = [
    { id: 1, dex: 16, level: 9, name: "Pidgey" },
    { id: 2, dex: 129, level: 15, name: "Magikarp", sizeHash: 32710 },
  ];
  const { host } = serviceHost(party);
  host.state.flags.push("FLAG_GOT_SUPER_ROD");
  const talk = async (index: number) => {
    await startScript(host, "Route12_FishingHouse_EventScript_FishingGuruBrother", mapEntry);
    assert.deepEqual(pauseOf(host), { kind: "party", purpose: "choose" });
    host.state.vars.VAR_0x8004 = index;
    await resumeScript(host);
  };
  await talk(0);
  assert.equal(host.state.script, undefined, "o Pidgey não é um Magikarp");
  assert.ok(!host.state.flags.includes("FLAG_GOT_RECORD_SETTING_MAGIKARP"));
  await talk(1);
  assert.ok(host.state.flags.includes("FLAG_GOT_RECORD_SETTING_MAGIKARP"));
  assert.equal(host.state.vars.VAR_MAGIKARP_SIZE_RECORD, 32710);
  party[1]!.sizeHash = 100;
  await talk(1);
  assert.equal(host.state.strVars.STR_VAR_3, "35,4");
  assert.equal(host.state.strVars.STR_VAR_2, "13,8");
  assert.equal(host.state.vars.VAR_MAGIKARP_SIZE_RECORD, 32710);
});
