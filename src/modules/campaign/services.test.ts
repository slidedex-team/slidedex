import assert from "node:assert/strict";
import { test } from "node:test";
import { arrive, finishCredits, finishHallOfFame, mapEntry, reachable, resumeScript, routeTo, search, settle, walk, type Destination } from "./engine.js";
import { lcgRng } from "../../domain/pokemon/rng.js";
import { answerScript, giveEventTickets, startScript, type PartyMember, type ScriptHost } from "./script.js";
import { formatInches, monSize, monSizeHash } from "./sizeRecord.js";
import { newGame } from "./state.js";
import { loadWorld } from "./world.js";

function serviceHost(party: PartyMember[]) {
  const forgotten: [number, number][] = [];
  const massaged: number[] = [];
  const traded: { pokemonId: number; dex: number; nickname: string; item: string | null; ivs: number[] }[] = [];
  const host: ScriptHost = {
    world: loadWorld(),
    state: newGame(),
    playerName: "Ash",
    rivalName: "Blue",
    female: false,
    itemName: (constant) => constant,
    speciesDex: (constant) => ({ SPECIES_EGG: 412, SPECIES_MAGIKARP: 129, SPECIES_VENONAT: 48, SPECIES_TANGELA: 114 })[constant],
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
    tradeMon: async (pokemonId, dex, trade) => {
      traded.push({ pokemonId, dex, nickname: trade.nickname, item: trade.heldItem, ivs: trade.ivs });
    },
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
  return { host, forgotten, massaged, traded };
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

const lines = (host: ScriptHost) => host.state.frames.splice(0).map((frame) => frame.text).join("\n");

test("avaliação do Prof. Oak (prof_pc.c): uma frase a cada 10 capturados e a Pokédex completa sem o Mew", async () => {
  const { host } = serviceHost([]);
  const rate = async (caught: number, mew = false) => {
    host.pokedex = async () => ({ seen: caught, caught, mew, kanto: caught - (mew ? 1 : 0) >= 150 });
    host.state.vars.VAR_0x8009 = caught;
    await startScript(host, "PokedexRating_EventScript_ShowRatingMsg", mapEntry);
    return { text: lines(host), complete: host.state.vars.VAR_RESULT };
  };
  assert.match((await rate(3)).text, /muito o que fazer/);
  assert.match((await rate(15)).text, /HM do Flash/);
  assert.match((await rate(55)).text, /Exp\. Share/);
  assert.match((await rate(149)).text, /Professor Pokémon agora é você/);
  assert.deepEqual(await rate(150, true), { text: (await rate(149)).text, complete: 0 });
  const done = await rate(150);
  assert.match(done.text, /completa!/);
  assert.equal(done.complete, 1);
  assert.equal((await rate(151, true)).complete, 1);
});

test("designer de Celadon: com os 150 de Kanto mostra o diploma, e Continuar volta ao jogo", async () => {
  const { host } = serviceHost([]);
  host.pokedex = async () => ({ seen: 120, caught: 120 });
  await startScript(host, "CeladonCity_Condominiums_3F_EventScript_Designer", mapEntry);
  assert.match(lines(host), /não desista/);
  assert.equal(host.state.script, undefined);
  host.pokedex = async () => ({ seen: 150, caught: 150, kanto: true });
  await startScript(host, "CeladonCity_Condominiums_3F_EventScript_Designer", mapEntry);
  assert.match(lines(host), /Você completou a sua Pokédex/);
  assert.deepEqual(pauseOf(host), { kind: "diploma", national: false });
  await resumeScript(host);
  assert.equal(host.state.script, undefined);
});

test("troca da Norma (Cinnabar): escolhe o Venonat na equipe e recebe a Tangela TANGENY com a Stardust e os IVs do jogo", async () => {
  const party: PartyMember[] = [
    { id: 1, dex: 16, level: 9, name: "Pidgey" },
    { id: 2, dex: 48, level: 20, name: "Venonat" },
  ];
  const { host, traded } = serviceHost(party);
  const talk = async (index: number) => {
    await startScript(host, "CinnabarIsland_PokemonLab_Lounge_EventScript_Norma", mapEntry);
    await answerScript(host, 1, mapEntry);
    assert.deepEqual(pauseOf(host), { kind: "party", purpose: "choose" });
    host.state.vars.VAR_0x8004 = index;
    await resumeScript(host);
  };
  await talk(0);
  assert.deepEqual(traded, [], "o Pidgey não é o Venonat pedido");
  await talk(1);
  assert.deepEqual(traded, [{ pokemonId: 2, dex: 114, nickname: "TANGENY", item: "stardust", ivs: [22, 17, 25, 16, 23, 20] }]);
  assert.ok(host.state.flags.includes("FLAG_DID_TANGENY_TRADE"));
});


test("Hall of Fame e créditos: cura, fim de jogo, o time guardado, a cena na porta da Liga e o Continuar em Pallet Town", async () => {
  const party: PartyMember[] = [{ id: 1, dex: 4, level: 60, name: "Charmander" }];
  const { host } = serviceHost(party);
  let healed = 0;
  host.heal = async () => {
    healed++;
  };
  host.hallOfFameTeam = async () => ({ mons: [{ species: 6, nickname: "CHAMA", level: 60, personality: 1, otId: 12345, gender: "male" }], playMs: 3_600_000 });
  await mapEntry.enterMap(host, "MAP_POKEMON_LEAGUE_HALL_OF_FAME", 5, 12, "up");
  await settle(host);
  assert.deepEqual(pauseOf(host), { kind: "hall-of-fame" });
  assert.equal(healed, 1);
  assert.ok(host.state.flags.includes("FLAG_SYS_GAME_CLEAR"));
  assert.equal(host.state.respawn, "HEAL_LOCATION_PALLET_TOWN");
  assert.equal(host.state.hallOfFame?.length, 1);
  assert.equal(host.state.hallOfFame?.[0]?.mons[0]?.nickname, "CHAMA");
  await finishHallOfFame(host);
  assert.equal(host.state.map, "MAP_INDIGO_PLATEAU_EXTERIOR");
  assert.deepEqual(pauseOf(host), { kind: "credits" });
  assert.equal(host.state.vars.VAR_MAP_SCENE_INDIGO_PLATEAU_EXTERIOR, 0);
  await finishCredits(host);
  assert.equal(host.state.script, undefined);
  assert.equal(host.state.map, "MAP_PALLET_TOWN");
  assert.deepEqual([host.state.player.x, host.state.player.y], [6, 8]);
});

test("givemon com a equipe cheia: o Eevee vai para o PC (VAR_RESULT 1), dá para dar apelido e o texto diz a caixa", async () => {
  const party: PartyMember[] = [1, 2, 3, 4, 5, 6].map((id) => ({ id, dex: 16, level: 10, name: "Pidgey" }));
  const { host } = serviceHost(party);
  host.speciesDex = (constant) => ({ SPECIES_EEVEE: 133 })[constant];
  host.speciesName = (dex) => ({ 133: "Eevee", 16: "Pidgey" })[dex] ?? "?";
  host.giveMon = async () => 77;
  host.pcBoxOf = async () => 2;
  await startScript(host, "CeladonCity_Condominiums_RoofRoom_EventScript_EeveeBall", mapEntry);
  assert.equal(host.state.vars.VAR_PC_BOX_TO_SEND_MON, 2);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "nickname", pokemonId: 77 });
  await resumeScript(host);
  assert.match(lines(host), /CAIXA 3/);
  assert.equal(host.state.script, undefined);
});

test("Victory Road: a pedra no botão (MB_STRENGTH_BUTTON) abre a barreira de pedra e fica guardada no lugar", async () => {
  const { host } = serviceHost([]);
  await mapEntry.enterMap(host, "MAP_VICTORY_ROAD_1F", 18, 16, "right");
  await settle(host);
  assert.equal(host.state.session.tiles?.["12,14"]?.collision, 1, "a barreira começa fechada");
  host.state.session.objects.LOCALID_VICTORY_ROAD_1F_BOULDER = { x: 19, y: 16, facing: "down" };
  host.state.player = { ...host.state.player, x: 18, y: 16, facing: "right" };
  await arrive(host, { kind: "push", object: "LOCALID_VICTORY_ROAD_1F_BOULDER" });
  assert.equal(host.state.vars.VAR_MAP_SCENE_VICTORY_ROAD_1F, 100);
  assert.equal(host.state.session.tiles?.["12,14"]?.collision, 0, "a barreira abriu");
  assert.deepEqual(host.state.objectPerm.MAP_VICTORY_ROAD_1F?.LOCALID_VICTORY_ROAD_1F_BOULDER && [host.state.objectPerm.MAP_VICTORY_ROAD_1F.LOCALID_VICTORY_ROAD_1F_BOULDER.x, host.state.objectPerm.MAP_VICTORY_ROAD_1F.LOCALID_VICTORY_ROAD_1F_BOULDER.y], [20, 16]);
});

test("Seafoam 1F: a pedra empurrada para o buraco some daqui e aparece no B1F", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push("FLAG_HIDE_SEAFOAM_B1F_BOULDER_1");
  await mapEntry.enterMap(host, "MAP_SEAFOAM_ISLANDS_1F", 20, 8, "right");
  await settle(host);
  const boulder = host.world.maps.MAP_SEAFOAM_ISLANDS_1F!.objects.find((object) => object.flag === "FLAG_HIDE_SEAFOAM_1F_BOULDER_1")!;
  host.state.session.objects[boulder.id] = { x: 20, y: 8, facing: "down" };
  host.state.player = { ...host.state.player, x: 19, y: 8, facing: "right" };
  await arrive(host, { kind: "push", object: boulder.id });
  assert.ok(host.state.flags.includes("FLAG_HIDE_SEAFOAM_1F_BOULDER_1"));
  assert.ok(!host.state.flags.includes("FLAG_HIDE_SEAFOAM_B1F_BOULDER_1"));
});

const SEAFOAM_BOULDERS = ["FLAG_HIDE_SEAFOAM_B3F_BOULDER_1", "FLAG_HIDE_SEAFOAM_B3F_BOULDER_2", "FLAG_HIDE_SEAFOAM_B4F_BOULDER_1", "FLAG_HIDE_SEAFOAM_B4F_BOULDER_2"];

test("Seafoam B2F -> B3F: caindo na correnteza o jogador sai surfando, é levado até a cachoeira e chega no B4F", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push(...SEAFOAM_BOULDERS);
  await mapEntry.enterMap(host, "MAP_SEAFOAM_ISLANDS_B2F", 24, 8, "down");
  await settle(host);
  await arrive(host, { kind: "warp", map: "MAP_SEAFOAM_ISLANDS_B3F", warp: 5 });
  assert.equal(host.state.map, "MAP_SEAFOAM_ISLANDS_B4F");
  assert.deepEqual([host.state.player.x, host.state.player.y], [27, 18]);
  assert.equal(host.state.surfing, true);
  assert.equal(Number(host.state.vars.VAR_MAP_SCENE_SEAFOAM_ISLANDS_B4F), 0);
  assert.equal(host.state.script, undefined);
});

test("Seafoam B3F: com as duas pedras lá a correnteza para (layout novo) e o jogador fica surfando onde caiu", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push("FLAG_HIDE_SEAFOAM_B4F_BOULDER_1", "FLAG_HIDE_SEAFOAM_B4F_BOULDER_2");
  host.state.flags = host.state.flags.filter((flag) => flag !== "FLAG_HIDE_SEAFOAM_B3F_BOULDER_1" && flag !== "FLAG_HIDE_SEAFOAM_B3F_BOULDER_2");
  await mapEntry.enterMap(host, "MAP_SEAFOAM_ISLANDS_B2F", 24, 8, "down");
  await settle(host);
  await arrive(host, { kind: "warp", map: "MAP_SEAFOAM_ISLANDS_B3F", warp: 5 });
  assert.equal(host.state.map, "MAP_SEAFOAM_ISLANDS_B3F");
  assert.deepEqual([host.state.player.x, host.state.player.y], [23, 9]);
  assert.equal(host.state.surfing, true);
  assert.ok(host.state.flags.includes("FLAG_STOPPED_SEAFOAM_B3F_CURRENT"));
  assert.equal(Object.keys(host.state.session.tiles ?? {}).length, host.world.maps.MAP_SEAFOAM_ISLANDS_B3F!.layouts!.LAYOUT_SEAFOAM_ISLANDS_B3F_CURRENT_STOPPED!.length);
  assert.equal(host.state.vars.VAR_TEMP_1, 0);
  // sem correnteza, descer a partir dali não leva mais o jogador embora
  const found = search({ world: host.world, state: host.state });
  assert.equal(found.nodes.get("23,10")?.via, undefined);
});

test("Seafoam B3F -> B4F: pelo buraco, a correnteza leva o jogador e o joga na margem de cima", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push(...SEAFOAM_BOULDERS);
  await mapEntry.enterMap(host, "MAP_SEAFOAM_ISLANDS_B3F", 6, 18, "down");
  await settle(host);
  await arrive(host, { kind: "warp", map: "MAP_SEAFOAM_ISLANDS_B4F", warp: 2 });
  assert.equal(host.state.map, "MAP_SEAFOAM_ISLANDS_B4F");
  assert.deepEqual([host.state.player.x, host.state.player.y], [12, 12]);
  assert.equal(host.state.surfing, undefined);
  assert.equal(host.state.player.elevation, 3);
});

test("Seafoam B4F: surfando, a correnteza arrasta o jogador bloco a bloco e um passo contra ela não sai do lugar", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push(...SEAFOAM_BOULDERS);
  await mapEntry.enterMap(host, "MAP_SEAFOAM_ISLANDS_B4F", 9, 13, "up");
  host.state.surfing = true;
  host.state.player = { ...host.state.player, x: 9, y: 13, elevation: 1 };
  const found = search({ world: host.world, state: host.state });
  assert.deepEqual(found.nodes.get("11,13")?.via?.map(({ x, y }) => [x, y]), [[10, 13]]);
  // para cima: sobe a correnteza, vira para leste na de cima e sobe até a parede
  const top = found.nodes.get("17,1");
  assert.ok(top?.via && top.via.length > 10);
  const route = routeTo({ world: host.world, state: host.state }, { key: "t", label: "t", emoji: "", goals: [{ x: 17, y: 1, facing: "up", arrival: { kind: "none" } }], targets: [] });
  assert.ok(route && route.path.every((node, index) => index === 0 || Math.abs(node.x - route.path[index - 1]!.x) + Math.abs(node.y - route.path[index - 1]!.y) === 1));
  // a correnteza para cima no canal do sul devolve o jogador
  host.state.player = { ...host.state.player, x: 27, y: 18 };
  assert.equal(search({ world: host.world, state: host.state }).nodes.get("27,19"), undefined);
  // parado em cima da correnteza (depois de uma luta), ele continua sendo levado
  host.state.player = { ...host.state.player, x: 10, y: 13 };
  await settle(host);
  assert.deepEqual([host.state.player.x, host.state.player.y], [11, 13]);
});

test("Trainer Fan Club (Saffron): virando Campeão ganha 3 fãs, a cena de boas-vindas roda e quem não é fã fica na mesa do fundo", async () => {
  const { host } = serviceHost([]);
  host.playHours = async () => 10;
  host.state.vars.VAR_0x8004 = 0;
  await startScript(host, "EventScript_SetDefeatedEliteFourFlagsVars", mapEntry);
  assert.equal(Number(host.state.vars.VAR_FANCLUB_FAN_COUNTER) >> 8, 0b111);
  assert.equal(host.state.vars.VAR_FANCLUB_LOSE_FAN_TIMER, 10);
  assert.ok(!host.state.flags.includes("FLAG_HIDE_SAFFRON_FAN_CLUB_BLACK_BELT"));
  await mapEntry.enterMap(host, "MAP_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB", 6, 15, "up");
  await settle(host);
  const text = () => host.state.frames.map((frame) => frame.text).join(" ");
  assert.match(text(), /fã-clube|FÃ-CLUBE|fãs/i);
  assert.equal(Number(host.state.vars.VAR_MAP_SCENE_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB), 2);
  assert.deepEqual(host.state.objectPerm.MAP_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB?.LOCALID_TRAINER_FAN_CLUB_BLACK_BELT && "moved", "moved");
  host.state.frames = [];
  host.state.vars.VAR_LAST_TALKED = "LOCALID_TRAINER_FAN_CLUB_BATTLE_GIRL";
  await startScript(host, "SaffronCity_PokemonTrainerFanClub_EventScript_CrushGirl", mapEntry);
  assert.match(text(), /torcer por você/);
  host.state.frames = [];
  host.state.vars.VAR_LAST_TALKED = "LOCALID_TRAINER_FAN_CLUB_BLACK_BELT";
  await startScript(host, "SaffronCity_PokemonTrainerFanClub_EventScript_BlackBelt", mapEntry);
  assert.match(text(), /Mestre do Dojo/);
});

test("Trainer Fan Club: vencer o Lance enche o contador e traz fã novo; a cada 12 horas sem jogar link, com 5 ou mais fãs, um vai embora", async () => {
  const { host } = serviceHost([]);
  host.state.vars.VAR_MAP_SCENE_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB = 2;
  host.state.vars.VAR_FANCLUB_FAN_COUNTER = 0x80 | (0b111 << 8) | 19;
  host.state.vars.VAR_0x8004 = 0;
  await startScript(host, "PokemonLeague_LancesRoom_EventScript_DefeatedLance", mapEntry);
  const counter = Number(host.state.vars.VAR_FANCLUB_FAN_COUNTER);
  assert.equal(counter & 0x7f, 20, "com 3 fãs o contador trava em 20");
  host.state.vars.VAR_FANCLUB_FAN_COUNTER = 0x80 | (0b11 << 8) | 19;
  host.state.vars.VAR_0x8004 = 0;
  await startScript(host, "PokemonLeague_LancesRoom_EventScript_DefeatedLance", mapEntry);
  const fans = (value: number) => [...Array(8).keys()].filter((bit) => (value >> (8 + bit)) & 1).length;
  assert.equal(fans(Number(host.state.vars.VAR_FANCLUB_FAN_COUNTER)), 3);
  assert.equal(Number(host.state.vars.VAR_FANCLUB_FAN_COUNTER) & 0x7f, 0);
  // 7 fãs, 40 horas desde a última vez: perde até ficar com 4 (um a cada 12 horas)
  host.playHours = async () => 40;
  host.state.vars.VAR_FANCLUB_FAN_COUNTER = 0x80 | (0b1111111 << 8);
  host.state.vars.VAR_FANCLUB_LOSE_FAN_TIMER = 0;
  await mapEntry.enterMap(host, "MAP_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB", 6, 15, "up");
  assert.equal(fans(Number(host.state.vars.VAR_FANCLUB_FAN_COUNTER)), 4);
  assert.equal(host.state.vars.VAR_FANCLUB_LOSE_FAN_TIMER, 40);
});

test("Seagallop: com o Rainbow Pass, o menu de Vermilion lista as ilhas (página 2 com Five a Seven) e o barco leva ao porto", async () => {
  const { host } = serviceHost([]);
  host.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F = 5;
  await mapEntry.enterMap(host, "MAP_VERMILION_CITY", 23, 31, "down");
  await settle(host);
  await startScript(host, "VermilionCity_EventScript_ChooseSeagallopDestRainbowPass", mapEntry);
  const choice = () => {
    const pause = pauseOf(host);
    return pause?.kind === "choice" ? pause.options : undefined;
  };
  assert.deepEqual(choice(), ["One Island", "Two Island", "Three Island", "Four Island", "Mais", "Sair"]);
  await answerScript(host, 4, mapEntry);
  assert.deepEqual(choice(), ["Five Island", "Six Island", "Seven Island", "Mais", "Sair"]);
  await answerScript(host, 1, mapEntry);
  await resumeScript(host);
  assert.equal(host.state.map, "MAP_SIX_ISLAND_HARBOR");
  assert.deepEqual([host.state.player.x, host.state.player.y], [8, 5]);
  assert.equal(host.state.strVars.STR_VAR_1, "7");
  assert.equal(host.state.script, undefined);
});

test("Sevii: depois da Volcano Badge o Bill leva o jogador de Cinnabar para One Island na Seagallop", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push("FLAG_BADGE07_GET", "FLAG_DEFEATED_BLAINE");
  host.state.flags = host.state.flags.filter((flag) => flag !== "FLAG_HIDE_CINNABAR_BILL");
  host.state.vars.VAR_MAP_SCENE_CINNABAR_ISLAND = 1;
  await mapEntry.enterMap(host, "MAP_CINNABAR_ISLAND", 18, 4, "down");
  await settle(host);
  for (let guard = 0; guard < 20 && host.state.script; guard++) {
    const pause = pauseOf(host);
    if (pause?.kind === "yesno") await answerScript(host, 1, mapEntry);
    else await resumeScript(host);
  }
  assert.equal(host.state.map, "MAP_ONE_ISLAND_HARBOR");
  assert.equal(host.state.script, undefined);
});

test("Sevii: depois de conhecer o Celio o PC fica fora do ar (FLAG_SYS_PC_STORAGE_DISABLED) até o porto de Three Island", async () => {
  const { host } = serviceHost([]);
  host.state.flags.push("FLAG_SYS_PC_STORAGE_DISABLED");
  host.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F = 1;
  await mapEntry.enterMap(host, "MAP_ONE_ISLAND_POKEMON_CENTER_1F", 7, 8, "up");
  await settle(host);
  host.state.frames = [];
  await arrive(host, { kind: "pc" });
  assert.equal(pauseOf(host), undefined, "o PC não abre");
  assert.match(lines(host), /serviços de sempre do PC/);
  await mapEntry.enterMap(host, "MAP_THREE_ISLAND_PORT", 8, 8, "down");
  await settle(host);
  assert.ok(!host.state.flags.includes("FLAG_SYS_PC_STORAGE_DISABLED"));
  await mapEntry.enterMap(host, "MAP_ONE_ISLAND_POKEMON_CENTER_1F", 7, 8, "up");
  await settle(host);
  await arrive(host, { kind: "pc" });
  assert.deepEqual(pauseOf(host), { kind: "pc" });
});

test("Centro Pokémon 2F: depois do tutorial da Teala o jogador continua andando (a elevação acompanha o applymovement)", async () => {
  const { host } = serviceHost([{ id: 1, dex: 1, level: 10 }]);
  host.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA = 1;
  await mapEntry.enterMap(host, "MAP_ROUTE4_POKEMON_CENTER_1F", 2, 6, "left");
  await settle(host);
  await arrive(host, { kind: "warp", map: "MAP_ROUTE4_POKEMON_CENTER_2F", warp: 0 } as never);
  await settle(host);
  assert.deepEqual([host.state.player.x, host.state.player.y], [1, 4], "a cena leva o jogador até o balcão");
  assert.equal(host.state.vars.VAR_MAP_SCENE_POKEMON_CENTER_TEALA, 2);
  // ObjectEventUpdateElevation: a escada é de altura 4 e o chão do balcão, de altura 3
  assert.equal(host.state.player.elevation, 3);
  assert.ok(reachable(host).some((route) => route.destination.key.startsWith("w:MAP_ROUTE4_POKEMON_CENTER_1F")), "a escada de volta está ao alcance");
});

test("Pokémon Mansion B1F: as duas estátuas são lugares diferentes no menu (a de baixo religa a chave do lado da escada)", async () => {
  const { host } = serviceHost([{ id: 1, dex: 1, level: 50 }]);
  await mapEntry.enterMap(host, "MAP_POKEMON_MANSION_B1F", 27, 6, "up");
  await settle(host);
  const calm = { next32: () => 0xfffffffe } as never;
  const map = host.world.maps.MAP_POKEMON_MANSION_B1F!;
  // chave desligada: a estátua de cima (27,5) está do lado; a de baixo (24,29) é a que liga a chave perto da escada
  const lower = reachable(host).find((route) => route.goal.arrival.kind === "bg" && map.bgs[(route.goal.arrival as { index: number }).index]?.y === 29);
  assert.ok(lower, "a estátua de baixo tem seu próprio lugar no menu");
  await arrive(host, walk(host, lower, calm).arrival);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  await settle(host);
  assert.ok(host.state.flags.includes("FLAG_POKEMON_MANSION_SWITCH_STATE"));
  const stairs = reachable(host).find((route) => route.destination.key === "w:MAP_POKEMON_MANSION_1F#4");
  assert.ok(stairs, "a escada do 1F está ao alcance");
  await arrive(host, walk(host, stairs, calm).arrival);
  await settle(host);
  assert.equal(host.state.map, "MAP_POKEMON_MANSION_1F");
  assert.ok(reachable(host).some((route) => route.destination.key.startsWith("w:MAP_CINNABAR_ISLAND")), "com a chave ligada, a saída do 1F está ao alcance");
});

test("Viridian Gym: pisando na seta o jogador sai girando por cima do chão até o bloco de parar", async () => {
  const { host } = serviceHost([]);
  await mapEntry.enterMap(host, "MAP_VIRIDIAN_CITY_GYM", 4, 17, "right");
  await settle(host);
  const found = search({ world: host.world, state: host.state });
  const landed = found.nodes.get("13,17");
  assert.ok(landed, "chega no MB_STOP_SPINNING da ponta");
  assert.deepEqual(landed.via?.map((node) => [node.x, node.y]), [[5, 17], [6, 17], [7, 17], [8, 17], [9, 17], [10, 17], [11, 17], [12, 17]]);
  assert.equal(found.prev.get("13,17"), "4,17");
});

function goTo(host: ScriptHost, x: number, y: number) {
  const destination: Destination = { key: "t", label: "t", emoji: "", targets: [], goals: [{ x, y, facing: host.state.player.facing, arrival: { kind: "none" } }] };
  const route = routeTo({ world: host.world, state: host.state }, destination);
  assert.ok(route, "caminho até " + x + "," + y);
  return walk(host, route, lcgRng(1));
}

test("Icefall Cave 1F: o gelo fino racha ao passar e o rachado vira buraco para o B1F", async () => {
  const { host } = serviceHost([]);
  await mapEntry.enterMap(host, "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F", 8, 15, "up");
  await settle(host);
  goTo(host, 8, 13);
  assert.deepEqual([host.state.player.x, host.state.player.y], [8, 13]);
  assert.equal(host.state.session.tiles?.["8,14"]?.metatile, "METATILE_SeafoamIslands_CrackedIce");
  assert.ok(host.state.flags.includes("FLAG_TEMP_9"));
  // SetIcefallCaveCrackedIceMetatiles: recarregando o mapa o gelo continua rachado
  host.state.session.tiles = {};
  await startScript(host, "FourIsland_IcefallCave_1F_OnLoad", mapEntry);
  assert.equal(host.state.session.tiles?.["8,14"]?.metatile, "METATILE_SeafoamIslands_CrackedIce");
  const back = goTo(host, 8, 15);
  assert.deepEqual(back.arrival, { kind: "none" });
  assert.deepEqual([host.state.player.x, host.state.player.y], [8, 14]);
  await arrive(host, back.arrival);
  assert.equal(host.state.map, "MAP_FOUR_ISLAND_ICEFALL_CAVE_B1F");
  assert.deepEqual([host.state.player.x, host.state.player.y], [8, 14]);
});

test("Icefall Cave B1F: no gelo o jogador escorrega até bater em algo e não para no meio", async () => {
  const { host } = serviceHost([]);
  await mapEntry.enterMap(host, "MAP_FOUR_ISLAND_ICEFALL_CAVE_B1F", 12, 4, "down");
  await settle(host);
  const found = search({ world: host.world, state: host.state });
  // de (14, 4) para baixo ele desliza a coluna inteira até a parede
  assert.equal(found.prev.get("14,13"), "14,4");
  assert.deepEqual(found.nodes.get("14,13")?.via?.map((node) => node.y), [5, 6, 7, 8, 9, 10, 11, 12]);
  assert.equal(found.nodes.has("14,8"), false, "não dá para parar no meio do gelo");
  // vindo de baixo (a escada do 1F), subir pela coluna 17 para na pedra de (17, 9)
  host.state.player = { ...host.state.player, x: 17, y: 14 };
  const below = search({ world: host.world, state: host.state });
  assert.equal(below.prev.get("17,10"), "17,14");
});

test("Sticker Man (Four Island): a bandeira de cada coisa para se gabar e os números em VAR_0x8004 e 0x8005", async () => {
  const { host } = serviceHost([]);
  await mapEntry.enterMap(host, "MAP_FOUR_ISLAND_HOUSE2", 4, 6, "up");
  host.state.vars.SLIDEDEX_STAT_ENTERED_HOF = 3;
  host.state.vars.SLIDEDEX_STAT_HATCHED_EGGS = 120;
  await startScript(host, "FourIsland_House2_EventScript_StickerMan", mapEntry);
  assert.equal(host.state.vars.VAR_0x8008, 3);
  assert.equal(host.state.vars.VAR_0x8004, 3);
  assert.equal(host.state.vars.VAR_0x8005, 120);
  assert.equal(host.state.vars.VAR_0x8006, 0);
});

test("casa da Lorelei: um boneco a mais a cada 25 entradas no Hall of Fame", async () => {
  const { host } = serviceHost([]);
  const dolls = ["FLAG_HIDE_LORELEI_HOUSE_MEOWTH_DOLL", "FLAG_HIDE_LORELEI_HOUSE_CHANSEY_DOLL", "FLAG_HIDE_LORELEIS_HOUSE_NIDORAN_F_DOLL"];
  host.state.flags.push(...dolls);
  host.state.vars.SLIDEDEX_STAT_ENTERED_HOF = 50;
  await startScript(host, "FourIsland_LoreleisHouse_OnTransition", mapEntry);
  assert.deepEqual(dolls.map((flag) => host.state.flags.includes(flag)), [false, false, true]);
});

test("Resort Gorgeous: a Selphy pede um Pokémon visto, guarda a recompensa e cansa depois de 250 passos", async () => {
  const { host } = serviceHost([]);
  host.seenSpecies = async () => new Set([25]);
  host.speciesByGen3Index = (index) => (index <= 251 ? index : undefined);
  host.rng = lcgRng(42);
  await startScript(host, "FiveIsland_ResortGorgeous_House_EventScript_RequestMon", mapEntry);
  assert.equal(host.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON, 25);
  assert.match(String(host.state.vars.VAR_RESORT_GORGEOUS_REWARD), /^ITEM_(LUXURY_BALL|BIG_PEARL|PEARL|STARDUST|STAR_PIECE|NUGGET|RARE_CANDY)$/);
  await mapEntry.enterMap(host, "MAP_FIVE_ISLAND", 10, 10, "down");
  const found = search({ world: host.world, state: host.state });
  const far = [...found.nodes.values()].find((node) => Math.abs(node.x - 10) + Math.abs(node.y - 10) >= 3)!;
  for (let i = 0; i < 130 && Number(host.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON) !== 0xffff; i++) {
    const target = host.state.player.x === 10 && host.state.player.y === 10 ? far : { x: 10, y: 10 };
    goTo(host, target.x, target.y);
  }
  assert.equal(host.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON, 0xffff);
});

test("National Dex: depois do Hall of Fame, com 60 capturados de Kanto e One Island no mapa, o Oak liga a National Dex", async () => {
  const { host } = serviceHost([]);
  host.pokedex = async () => ({ seen: 70, caught: 60, nationalSeen: 72, nationalCaught: 61 });
  host.state.flags.push("FLAG_SYS_GAME_CLEAR", "FLAG_WORLD_MAP_ONE_ISLAND");
  await mapEntry.enterMap(host, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB", 6, 6, "up");
  await startScript(host, "PalletTown_ProfessorOaksLab_EventScript_ProfOak", mapEntry);
  for (let i = 0; i < 80 && host.state.script; i++) await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_SYS_NATIONAL_DEX"));
  assert.equal(host.state.vars.VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB, 8);
  // com a National Dex o Oak dá as duas notas: GetPokedexCount com VAR_0x8004 = 1 conta a nacional
  await startScript(host, "PokedexRating_EventScript_RateInPerson", mapEntry);
  for (let i = 0; i < 40 && host.state.script; i++) await resumeScript(host);
  assert.equal(host.state.vars.VAR_0x8009, 61);
});

test("National Dex: com menos de 60 capturados o Oak só dá a nota", async () => {
  const { host } = serviceHost([]);
  host.pokedex = async () => ({ seen: 70, caught: 59 });
  host.state.flags.push("FLAG_SYS_GAME_CLEAR", "FLAG_WORLD_MAP_ONE_ISLAND");
  await mapEntry.enterMap(host, "MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB", 6, 6, "up");
  await startScript(host, "PalletTown_ProfessorOaksLab_EventScript_ProfOak", mapEntry);
  for (let i = 0; i < 80 && host.state.script; i++) await resumeScript(host);
  assert.ok(!host.state.flags.includes("FLAG_SYS_NATIONAL_DEX"));
});

test("Bilhetes da versão de Switch: depois do Hall of Fame vêm a MysticTicket e a AuroraTicket, e o Seagallop leva a Navel Rock e à Birth Island", async () => {
  const { host } = serviceHost([]);
  const bag = new Map<string, number>();
  host.addItem = async (constant, quantity) => (bag.set(constant, (bag.get(constant) ?? 0) + quantity), true);
  host.hasItem = async (constant) => (bag.get(constant) ?? 0) > 0;
  assert.equal(await giveEventTickets(host), false, "antes do Hall of Fame não tem bilhete");
  host.state.flags.push("FLAG_SYS_GAME_CLEAR");
  assert.equal(await giveEventTickets(host), true);
  assert.equal(await giveEventTickets(host), false, "só uma vez");
  assert.deepEqual([...bag], [["ITEM_MYSTIC_TICKET", 1], ["ITEM_AURORA_TICKET", 1]]);
  assert.match(host.state.frames.map((frame) => frame.text).join(" "), /MysticTicket e a AuroraTicket/);
  host.state.frames = [];
  host.state.vars.VAR_MAP_SCENE_ONE_ISLAND_POKEMON_CENTER_1F = 5;
  await mapEntry.enterMap(host, "MAP_VERMILION_CITY", 23, 31, "down");
  await settle(host);
  await startScript(host, "VermilionCity_EventScript_ChooseSeagallopDestRainbowPass", mapEntry);
  const pause = pauseOf(host);
  assert.deepEqual(pause?.kind === "choice" ? pause.options : undefined, ["Sevii Islands", "Navel Rock", "Birth Island", "Sair"]);
  await answerScript(host, 2, mapEntry);
  await resumeScript(host);
  assert.equal(host.state.map, "MAP_BIRTH_ISLAND_HARBOR");
  assert.equal(host.state.script, undefined);
});

test("Birth Island: o triângulo anda a cada toque; com os passos certos 10 vezes o Deoxys acorda, e passos demais voltam ao começo", async () => {
  const { host } = serviceHost([]);
  host.speciesDex = (constant) => (constant === "SPECIES_DEOXYS" ? 386 : undefined);
  await mapEntry.enterMap(host, "MAP_BIRTH_ISLAND_EXTERIOR", 15, 20, "up");
  await settle(host);
  const triangle = () => {
    const live = host.state.session.objects.LOCALID_BIRTH_ISLAND_EXTERIOR_ROCK;
    const perm = host.state.objectPerm.MAP_BIRTH_ISLAND_EXTERIOR?.LOCALID_BIRTH_ISLAND_EXTERIOR_ROCK;
    assert.deepEqual(live, perm);
    return perm ? [perm.x, perm.y] : undefined;
  };
  const touch = async (steps: number) => {
    host.state.vars.VAR_DEOXYS_INTERACTION_STEP_COUNTER = steps;
    await startScript(host, "BirthIsland_Exterior_EventScript_Triangle", mapEntry);
    while (host.state.script) await resumeScript(host);
  };
  await touch(0);
  assert.deepEqual(triangle(), [11, 14]);
  assert.equal(host.state.vars.VAR_DEOXYS_INTERACTION_NUM, 1);
  await touch(9);
  assert.equal(host.state.vars.VAR_DEOXYS_INTERACTION_NUM, 0, "9 passos passam do limite de 4");
  assert.deepEqual(triangle(), [15, 12]);
  for (let count = 0; count < 10; count++) await touch(3);
  assert.equal(host.state.vars.VAR_DEOXYS_INTERACTION_NUM, 10);
  assert.deepEqual(triangle(), [15, 10]);
  await startScript(host, "BirthIsland_Exterior_EventScript_Triangle", mapEntry);
  for (let guard = 0; guard < 20 && host.state.script && pauseOf(host)?.kind !== "wild"; guard++) await resumeScript(host);
  assert.ok(host.state.flags.includes("FLAG_SYS_DEOXYS_AWAKENED"));
  assert.deepEqual(pauseOf(host) && { kind: pauseOf(host)!.kind, species: (pauseOf(host) as { species?: number }).species }, { kind: "wild", species: 386 });
});

test("Atividade: a insígnia nova e o Hall of Fame avisam o canal uma vez só", async () => {
  const { host } = serviceHost([{ id: 1, dex: 6, level: 60, name: "Charizard" }]);
  const events: unknown[] = [];
  host.activity = (event) => events.push(event);
  host.hallOfFameTeam = async () => ({ mons: [{ species: 6, nickname: "Charizard", level: 60, personality: 0, otId: 0, gender: "male" }] });
  for (let round = 0; round < 2; round++) {
    await startScript(host, "PewterCity_Gym_EventScript_DefeatedBrock", mapEntry);
    for (let guard = 0; guard < 30 && host.state.script; guard++) await resumeScript(host);
  }
  assert.deepEqual(events, [{ kind: "badge", badge: 1 }]);
});

test("Seven Island: o treinador do e-Reader é outro jogador; o jogador escolhe 3 Pokémon, desce para a sala e luta, e ouve a despedida", async () => {
  const { host } = serviceHost([{ id: 1, dex: 4, level: 50, name: "Charmander" }]);
  const visitor = { userId: "2", name: "misty", female: true, greeting: "Vamos lá amiga", won: "Você venceu!", lost: "Eu venci!" };
  host.visitingTrainer = async () => visitor;
  await mapEntry.enterMap(host, "MAP_SEVEN_ISLAND_HOUSE_ROOM1", 4, 6, "up");
  await settle(host);
  assert.equal(host.state.vars.VAR_TEMP_1, 1, "com visitante a velha sai da frente da porta");
  host.state.vars.VAR_FACING = 2;
  await startScript(host, "SevenIsland_House_Room1_EventScript_OldWoman", mapEntry);
  const step = async () => {
    for (let guard = 0; guard < 30 && host.state.script; guard++) {
      const pause = pauseOf(host);
      if (pause) return pause;
      await resumeScript(host);
    }
    return pauseOf(host);
  };
  assert.match(host.state.frames.map((frame) => frame.text).join(" "), /misty/);
  assert.equal((await step())?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(await step(), { kind: "party", purpose: "half" });
  host.state.strVars.SLIDEDEX_HALF_PARTY = "1";
  await answerScript(host, 1, mapEntry);
  assert.equal((await step())?.kind, "yesno", "quer salvar antes?");
  await answerScript(host, 1, mapEntry);
  for (let guard = 0; guard < 10 && pauseOf(host)?.kind !== "battle"; guard++) {
    const pause = await step();
    if (pause?.kind === "yesno") await answerScript(host, 1, mapEntry);
    else if (!host.state.script) await settle(host);
  }
  assert.equal(host.state.map, "MAP_SEVEN_ISLAND_HOUSE_ROOM2");
  assert.equal(host.state.vars.VAR_OBJ_GFX_ID_0, "OBJ_EVENT_GFX_GREEN_NORMAL");
  assert.deepEqual(pauseOf(host), { kind: "battle", trainer: "EREADER", early: false, tower: true, ereader: true });
  assert.match(host.state.frames.map((frame) => frame.text).join(" "), /Vamos lá amiga/);
  host.state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  host.state.frames = [];
  await resumeScript(host);
  assert.match(host.state.frames.map((frame) => frame.text).join(" "), /Você venceu!/);
});

test("Resort Gorgeous: a Selphy começa ouvindo o desejo e, depois de mostrar o Pokémon, volta a SPECIES_NONE sem contar passos", async () => {
  const party: PartyMember[] = [{ id: 1, dex: 25, level: 30, name: "Pikachu" }];
  const { host } = serviceHost(party);
  host.seenSpecies = async () => new Set([25]);
  host.speciesByGen3Index = (index) => (index <= 251 ? index : undefined);
  host.rng = lcgRng(7);
  // FiveIsland_ResortGorgeous_House/scripts.inc: goto_if_ne VAR_RESORT_GORGEOUS_REQUESTED_MON, SPECIES_NONE (0)
  await mapEntry.enterMap(host, "MAP_FIVE_ISLAND_RESORT_GORGEOUS_HOUSE", 4, 7, "up");
  host.state.frames = [];
  await startScript(host, "FiveIsland_ResortGorgeous_House_EventScript_Selphy", mapEntry);
  assert.match(host.state.frames.map((frame) => frame.text).join(" "), /Por favor, ouça o meu desejo/);
  assert.equal(host.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON, 25);
  host.state.vars.VAR_FACING = 2;
  await startScript(host, "FiveIsland_ResortGorgeous_House_EventScript_Selphy", mapEntry);
  while (host.state.script) await resumeScript(host);
  // setvar VAR_RESORT_GORGEOUS_REQUESTED_MON, SPECIES_NONE: sem pedido, IncrementResortGorgeousStepCounter não conta
  assert.equal(host.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON, 0);
  await mapEntry.enterMap(host, "MAP_FIVE_ISLAND", 10, 10, "down");
  const found = search({ world: host.world, state: host.state });
  const far = [...found.nodes.values()].find((node) => Math.abs(node.x - 10) + Math.abs(node.y - 10) >= 3)!;
  for (let i = 0; i < 130; i++) goTo(host, ...((host.state.player.x === 10 && host.state.player.y === 10 ? [far.x, far.y] : [10, 10]) as [number, number]));
  assert.equal(host.state.vars.VAR_RESORT_GORGEOUS_REQUESTED_MON, 0, "sem pedido ela não cansa de esperar");
  await mapEntry.enterMap(host, "MAP_FIVE_ISLAND_RESORT_GORGEOUS_HOUSE", 4, 7, "up");
  host.state.frames = [];
  await startScript(host, "FiveIsland_ResortGorgeous_House_EventScript_Selphy", mapEntry);
  const text = host.state.frames.map((frame) => frame.text).join(" ");
  assert.match(text, /Por favor, ouça o meu desejo/);
  assert.doesNotMatch(text, /Cansei de esperar/);
});

test("Rocket Warehouse: o Admin2Trigger vira o Admin para o jogador e a batalha começa ali, sem dar outro passo", async () => {
  const { host } = serviceHost([{ id: 1, dex: 25, level: 50, name: "Pikachu" }]);
  host.state.flags.push("FLAG_TRAINER_TEAM_ROCKET_ADMIN", "FLAG_TRAINER_TEAM_ROCKET_GRUNT_42", "FLAG_TRAINER_TEAM_ROCKET_GRUNT_47", "FLAG_TRAINER_TEAM_ROCKET_GRUNT_48");
  await mapEntry.enterMap(host, "MAP_FIVE_ISLAND_ROCKET_WAREHOUSE", 21, 11, "right");
  await settle(host);
  assert.equal(host.state.script, undefined, "o Admin olha para a direita (MOVEMENT_TYPE_FACE_RIGHT)");
  const result = goTo(host, 22, 11);
  assert.deepEqual(result.arrival, { kind: "script", label: "FiveIsland_RocketWarehouse_EventScript_Admin2Trigger" });
  await arrive(host, result.arrival);
  // o coord event só vira o Admin (WalkInPlaceFasterLeft); o CheckForTrainersWantingBattle do quadro seguinte o vê
  assert.equal(host.state.vars.VAR_MAP_SCENE_ROCKET_WAREHOUSE, 1);
  const pause = pauseOf(host);
  assert.equal(pause?.kind === "battle" && pause.trainer, "TRAINER_TEAM_ROCKET_ADMIN_2");
  assert.equal(host.state.vars.VAR_LAST_TALKED, "LOCALID_WAREHOUSE_ADMIN2");
  assert.deepEqual([host.state.player.x, host.state.player.y], [22, 11]);
});

test("Sevault Canyon: a Dança do Chansey cura a equipe uma vez por visita (DID_CHANSEY_DANCE é a FLAG_TEMP_2)", async () => {
  const { host } = serviceHost([{ id: 1, dex: 25, level: 50, name: "Pikachu" }]);
  let heals = 0;
  host.heal = async () => {
    heals++;
  };
  const dance = async () => {
    await startScript(host, "SevenIsland_SevaultCanyon_House_EventScript_ChanseyDanceMan", mapEntry);
    while (pauseOf(host)?.kind === "yesno") await answerScript(host, 1, mapEntry);
    while (host.state.script) await resumeScript(host);
  };
  await mapEntry.enterMap(host, "MAP_SEVEN_ISLAND_SEVAULT_CANYON_HOUSE", 4, 7, "up");
  await dance();
  assert.equal(heals, 1);
  assert.ok(host.state.flags.includes("FLAG_TEMP_2"));
  await dance();
  assert.equal(heals, 1, "na mesma visita ele só chama para dançar");
  // ClearTempFieldEventData: saindo e voltando, a FLAG_TEMP_2 zera e ele dança de novo
  await mapEntry.enterMap(host, "MAP_SEVEN_ISLAND_SEVAULT_CANYON", 14, 61, "down");
  await mapEntry.enterMap(host, "MAP_SEVEN_ISLAND_SEVAULT_CANYON_HOUSE", 4, 7, "up");
  await dance();
  assert.equal(heals, 2);
});

test("Braille: o poema da Sapphire Room vira uma fala só e as direções do Dotted Hole aparecem em português", async () => {
  const { host } = serviceHost([]);
  await mapEntry.enterMap(host, "MAP_SIX_ISLAND_DOTTED_HOLE_SAPPHIRE_ROOM", 6, 9, "up");
  await settle(host);
  host.state.frames = [];
  await startScript(host, "SixIsland_DottedHole_SapphireRoom_EventScript_BrailleMessage", mapEntry);
  const poem = host.state.frames.map((frame) => frame.text);
  assert.equal(poem.length, 1);
  assert.match(poem[0]!, /^Os pontinhos em braille dizem:\n“QUE AS DUAS PEDRAS BRILHANTES, UMA VERMELHA, UMA AZUL, LIGUEM O PASSADO\. .* POR VOCÊ\.”$/);
  host.state.frames = [];
  await mapEntry.enterMap(host, "MAP_SIX_ISLAND_DOTTED_HOLE_B1F", 5, 5, "up");
  await settle(host);
  host.state.frames = [];
  await startScript(host, "SixIsland_DottedHole_B1F_EventScript_BrailleUp", mapEntry);
  assert.match(host.state.frames.map((frame) => frame.text).join(" "), /“CIMA”/);
});

test("Move Maniac (Two Island): com os dois cogumelos pergunta qual entregar e só cobra depois de ensinar (TwoIsland_House/scripts.inc)", async () => {
  const party: PartyMember[] = [{ id: 7, dex: 4, level: 20, name: "Charmander", moves: ["scratch", "growl", "ember", "smokescreen"] }];
  const { host } = serviceHost(party);
  const removed: [string, number][] = [];
  host.hasItem = async (constant, quantity) => (constant === "ITEM_BIG_MUSHROOM" && quantity === 1) || (constant === "ITEM_TINY_MUSHROOM" && quantity <= 2);
  host.removeItem = async (constant, quantity) => {
    removed.push([constant, quantity]);
    return true;
  };
  host.relearnableMoves = async () => ["metal-claw"];
  await startScript(host, "TwoIsland_House_EventScript_MoveManiac", mapEntry);
  assert.equal(pauseOf(host)?.kind, "yesno");
  await answerScript(host, 1, mapEntry);
  assert.deepEqual(pauseOf(host), { kind: "party", purpose: "relearn" });
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.deepEqual(pauseOf(host), { kind: "relearn", pokemonId: 7 });
  assert.deepEqual(removed, [], "nada é cobrado antes de ensinar");
  host.state.vars.VAR_0x8004 = 1;
  await resumeScript(host);
  // MULTICHOICE_MUSHROOMS (script_menu.c:411): gText_2Tinymushrooms e gText_1BigMushroom (strings.c:530-531)
  assert.deepEqual(pauseOf(host), { kind: "choice", options: ["2 TinyMushrooms", "1 Big Mushroom"], x: 0, y: 0 });
  await answerScript(host, 0, mapEntry);
  assert.deepEqual(removed, [["ITEM_TINY_MUSHROOM", 2]]);
  assert.equal(host.state.script, undefined);

  removed.length = 0;
  await startScript(host, "TwoIsland_House_EventScript_MoveManiac", mapEntry);
  await answerScript(host, 1, mapEntry);
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  host.state.vars.VAR_0x8004 = 0;
  await resumeScript(host);
  assert.deepEqual(pauseOf(host), { kind: "party", purpose: "relearn" }, "desistiu do golpe: volta para a escolha do Pokémon");
  host.state.vars.VAR_0x8004 = 6;
  await resumeScript(host);
  assert.deepEqual(removed, []);
  assert.equal(host.state.script, undefined);
});

test("Game Corner de Celadon: a foto (₽50) guarda a equipe e o tom no cartão (UpdateTrainerCardPhotoIcons)", async () => {
  const party: PartyMember[] = [
    { id: 1, dex: 25, level: 12, name: "Pikachu" },
    { id: 2, dex: 4, level: 5, egg: true },
  ];
  const { host } = serviceHost(party);
  await startScript(host, "CeladonCity_GameCorner_EventScript_PhotoPrinter", mapEntry);
  await answerScript(host, 1, mapEntry);
  assert.equal(pauseOf(host)?.kind, "choice");
  await answerScript(host, 2, mapEntry);
  // field_specials.c:1710: a espécie (o ovo vira SPECIES_EGG) de cada lugar, 0 nos vazios, e o tom em VAR_0x8004
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((slot) => host.state.vars["VAR_TRAINER_CARD_MON_ICON_" + slot]), [25, 412, 0, 0, 0, 0]);
  assert.equal(host.state.vars.VAR_TRAINER_CARD_MON_ICON_TINT_IDX, 2);
  assert.equal(host.state.script, undefined);
});

test("Game Corner de Celadon: a foto guarda o Unown com a letra da personalidade (SpeciesToMailSpecies)", async () => {
  const party: PartyMember[] = [
    { id: 1, dex: 201, level: 10, name: "Unown", personality: 1 },
    { id: 2, dex: 201, level: 10, name: "Unown", personality: 0 },
    { id: 3, dex: 201, level: 10, name: "Unown", personality: 0x03030302 },
  ];
  const { host } = serviceHost(party);
  await startScript(host, "CeladonCity_GameCorner_EventScript_PhotoPrinter", mapEntry);
  await answerScript(host, 1, mapEntry);
  await answerScript(host, 0, mapEntry);
  // mail_data.c:75: UNOWN_OFFSET (30000) + GetUnownLetterByPersonality; letra 1 = B, 0 = A, 254 % 28 = 2 = C
  assert.deepEqual([1, 2, 3, 4].map((slot) => host.state.vars["VAR_TRAINER_CARD_MON_ICON_" + slot]), [30001, 30000, 30002, 0]);
});

test("Hall of Fame: a primeira entrada conta 1 (GAME_STAT_ENTERED_HOF) e a estreia do cartão não muda quando os times velhos saem", async () => {
  const party: PartyMember[] = [{ id: 1, dex: 4, level: 60, name: "Charmander" }];
  const { host } = serviceHost(party);
  host.hallOfFameTeam = async () => ({ mons: [{ species: 6, nickname: "CHAMA", level: 60, personality: 1, otId: 12345, gender: "male" }], playMs: 3_600_000 });
  await mapEntry.enterMap(host, "MAP_POKEMON_LEAGUE_HALL_OF_FAME", 5, 12, "up");
  await settle(host);
  assert.equal(host.state.vars.SLIDEDEX_STAT_ENTERED_HOF, 1);
  assert.equal(host.state.vars.SLIDEDEX_STAT_FIRST_HOF_PLAY_MS, 3_600_000);

  // save antigo com os 50 times guardados (HALL_OF_FAME_MAX_TEAMS) e sem o tempo da estreia
  const old = serviceHost(party).host;
  old.hallOfFameTeam = host.hallOfFameTeam;
  old.state.hallOfFame = Array.from({ length: 50 }, (_, i) => ({ at: "2026-01-01T00:00:00.000Z", playMs: (i + 1) * 1000, mons: [] }));
  old.state.vars.SLIDEDEX_STAT_ENTERED_HOF = 50;
  await mapEntry.enterMap(old, "MAP_POKEMON_LEAGUE_HALL_OF_FAME", 5, 12, "up");
  await settle(old);
  assert.equal(old.state.hallOfFame?.length, 50);
  assert.equal(old.state.hallOfFame?.[0]?.playMs, 2000, "o time mais velho saiu");
  assert.equal(old.state.vars.SLIDEDEX_STAT_ENTERED_HOF, 51);
  assert.equal(old.state.vars.SLIDEDEX_STAT_FIRST_HOF_PLAY_MS, 1000, "a estreia continua a do primeiro time");
});
