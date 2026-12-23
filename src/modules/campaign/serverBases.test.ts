import assert from "node:assert/strict";
import { test } from "node:test";
import type { Guild } from "discord.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../db/saves.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { npcAction, npcMeta, startSecretBaseBattle } from "../battle/npcBattle.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { mixSecretBases, registeredBases, registryInput, registryText, type RegistryPause } from "./emerald/baseRegistry.js";
import { updatePerDay } from "./emerald/daily.js";
import { HIGH_TV, LOW_TV } from "./emerald/decorEffects.js";
import { renderRegistry } from "./emerald/decorScreen.js";
import { arrive, behaviorName, destinations, mapEntry, resumeScript, settle } from "./engine.js";
import { answerScript, sceneObjects, type ScriptHost } from "./script.js";
import { serverBases } from "./service.js";
import { newGame, newHoennGame, type CampaignState, type SecretBase } from "./state.js";
import { liveCell, loadWorld } from "./world.js";

const world = loadWorld("hoenn");
const data = await GameData.load();
const SHRUB = "SECRET_BASE_SHRUB1_1";

const baseOf = (userId: string, id: string, extra: Partial<SecretBase> = {}): SecretBase => ({ id, userId, trainerId: 6, name: userId, female: false, entered: 1, decorations: [], ...extra });
const ids = (state: CampaignState) => state.secretBases!.map((base) => base.userId ?? "eu");

function makeHost(friends: SecretBase[]) {
  const state: CampaignState = { ...newHoennGame(), map: "MAP_ROUTE119" };
  state.flags.push("FLAG_RECEIVED_SECRET_POWER");
  const clock = { days: 3, hours: 10, minutes: 0 };
  const host = {
    world, state, playerName: "Brendan", rivalName: "May", female: false, trainerId: 12347,
    itemName: (item: string) => item, speciesDex: () => undefined, speciesName: (dex: number) => "#" + dex,
    party: async () => [], heal: async () => undefined, abilities: { moves: {}, rods: [], items: [] },
    localTime: () => clock, serverBases: async () => structuredClone(friends),
  } as unknown as ScriptHost;
  return { host, state, clock };
}

const pauseOf = (state: CampaignState) => state.script?.pause;
const texts = (state: CampaignState) => state.frames.splice(0).map((frame) => frame.text);

async function go(host: ScriptHost, find: (key: string, label: string) => boolean): Promise<void> {
  const destination = destinations(host).find((entry) => find(entry.key, entry.label));
  assert.ok(destination, "opções: " + destinations(host).map((entry) => entry.key + " " + entry.label).join(" | "));
  const goal = destination.goals[0]!;
  Object.assign(host.state.player, { x: goal.x, y: goal.y, facing: goal.facing });
  await arrive(host, goal.arrival);
}

/** Lê os textos e responde às perguntas até o script acabar ou parar em outra coisa. */
async function play(host: ScriptHost, answers: number[]): Promise<string[]> {
  const { state } = host;
  const read = texts(state);
  for (let guard = 0; state.script && guard < 40; guard++) {
    const kind = state.script.pause?.kind;
    if (kind === "battle" || kind === "registry") return read;
    if (kind === "yesno" || kind === "choice") {
      if (!answers.length) return read;
      await answerScript(host, answers.shift()!, mapEntry);
    } else await resumeScript(host);
    await settle(host);
    read.push(...texts(state));
  }
  return read;
}

test("mistura de registros: uma base por treinador e por lugar, as registradas primeiro, e a do jogador ganha", () => {
  const state = newHoennGame();
  state.secretBases = [{ ...baseOf("eu", "SECRET_BASE_RED_CAVE1_1"), userId: undefined! }];
  delete state.secretBases[0]!.userId;
  mixSecretBases(state, [baseOf("ana", "SECRET_BASE_RED_CAVE1_1"), baseOf("bia", "SECRET_BASE_TREE1_1"), baseOf("caio", "SECRET_BASE_TREE1_1"), baseOf("davi", SHRUB)]);
  assert.deepEqual(ids(state), ["eu", "bia", "davi"]);
  state.secretBases[2]!.registered = true;
  state.secretBases[1]!.battled = true;
  // a Bia ficou sem base, o Davi se mudou e continua registrado, e o Caio pega o lugar da Bia
  mixSecretBases(state, [baseOf("caio", "SECRET_BASE_TREE1_1"), baseOf("davi", "SECRET_BASE_TREE2_1")]);
  assert.deepEqual(ids(state), ["eu", "davi", "caio"]);
  assert.deepEqual([state.secretBases[1]!.id, state.secretBases[1]!.registered, state.secretBases[2]!.battled], ["SECRET_BASE_TREE2_1", true, undefined]);
  // em outro servidor só a registrada continua
  const many = Array.from({ length: 30 }, (_, index) => baseOf("z" + index, "SECRET_BASE_YELLOW_CAVE" + ((index % 4) + 1) + "_" + index));
  mixSecretBases(state, many);
  assert.equal(state.secretBases.length, 20);
  assert.equal(state.secretBases[1]!.userId, "davi");
  assert.ok(!ids(state).includes("caio"));
});

test("base de outro treinador: a entrada aparece aberta, o dono está lá e batalha uma vez por dia, pelos scripts do mapa", async () => {
  const { host, state, clock } = makeHost([baseOf("Ana", SHRUB, { trainerId: 6, female: true, decorations: [{ id: "DECOR_RED_BRICK", x: 6, y: 5 }] })]);
  updatePerDay(host);
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "up");
  assert.equal(behaviorName(world, liveCell(world.maps[state.map]!, state.session.tiles, 5, 2)!), "MB_SECRET_BASE_SPOT_SHRUB_OPEN");
  const enter = async () => {
    await go(host, (_, label) => label === "Entrar na Secret Base de Ana");
    await play(host, []);
    assert.equal(state.map, "MAP_SECRET_BASE_SHRUB1");
  };
  await enter();
  assert.equal(state.script, undefined);
  assert.equal(Number(state.vars.VAR_CURRENT_SECRET_BASE), 1);
  assert.ok(Object.keys(state.session.tiles!).length > 1, "a base vem decorada");
  // GetSecretBaseOwnerType: 6 % 5 + 5 = 6, a GIRL_3
  const owner = () => sceneObjects(world, state).find((object) => object.gfx === "OBJ_EVENT_GFX_GIRL_3");
  assert.ok(owner(), "a dona está na base");
  const talk = (answers: number[]) => go(host, (key) => key.startsWith("o:")).then(() => play(host, answers));

  assert.ok((await talk([])).length > 0);
  assert.equal(state.script, undefined, "antes da Liga ela só conversa");
  state.flags.push("FLAG_SYS_GAME_CLEAR");
  await talk([0]);
  assert.equal(state.script, undefined);
  assert.equal(Number(state.vars.VAR_SECRET_BASE_LOW_TV_FLAGS), LOW_TV.DECLINED_BATTLE);
  assert.equal(state.secretBases![1]!.battled, undefined, "quem recusa ainda pode batalhar");

  await talk([1, 1]);
  assert.deepEqual(pauseOf(state), { kind: "battle", trainer: "TRAINER_SECRET_BASE", early: false, tower: true, secretBase: true });
  state.vars.SLIDEDEX_BATTLE_OUTCOME = 1;
  await resumeScript(host);
  await play(host, []);
  assert.equal(state.script, undefined);
  assert.equal(Number(state.vars.VAR_SECRET_BASE_LOW_TV_FLAGS), LOW_TV.BATTLED_WON);
  assert.equal(state.secretBases![1]!.battled, true);
  assert.ok(!state.flags.some((flag) => flag.includes("TRAINER_SECRET_BASE")));
  await talk([]);
  assert.equal(state.script, undefined, "hoje não tem outra");

  await go(host, (key) => key.startsWith("w:MAP_DYNAMIC"));
  await play(host, []);
  assert.equal(state.map, "MAP_ROUTE119");
  assert.deepEqual([state.vars.VAR_SECRET_BASE_LOW_TV_FLAGS, state.vars.VAR_SECRET_BASE_IS_NOT_LOCAL], [0, 0], "CheckLeftFriendsSecretBase");
  assert.equal(state.secretBases![1]!.battled, true, "a base nova que chega não apaga a batalha de hoje");
  clock.days++;
  updatePerDay(host);
  await enter();
  await talk([1, 1]);
  assert.equal(pauseOf(state)?.kind, "battle", "no dia seguinte ela batalha de novo");
});

test("registro: registrar pelo PC da base visitada, ver a lista, apagar e voltar ao PC", async () => {
  const { host, state } = makeHost([baseOf("Ana", SHRUB)]);
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "up");
  await go(host, (_, label) => label === "Entrar na Secret Base de Ana");
  await play(host, []);
  const pc = (answers: number[]) => go(host, (key) => key === "m:SecretBase_EventScript_RecordMixingPC").then(() => play(host, answers));
  const empty = await pc([1]);
  assert.ok(empty.includes("O registro está vazio."), empty.join(" | "));
  assert.deepEqual((pauseOf(state) as { options: string[] }).options, ["Registrar", "Registro", "Informações", "Cancelar"], "volta ao menu do PC");
  const read = await play(host, [0, 1]);
  assert.ok(read.some((line) => line.includes("Secret Base de") && line.includes("Ana")), read.join(" | "));
  assert.equal(state.script, undefined);
  assert.deepEqual(registeredBases(state).map((entry) => entry.index), [1]);
  assert.ok(state.flags.includes("FLAG_SECRET_BASE_REGISTRY_ENABLED"));

  await pc([1]);
  const pause = () => state.script!.pause as RegistryPause;
  assert.equal(pause().kind, "registry");
  await registryInput(host, pause(), "pick", "1", mapEntry);
  assert.ok((await renderRegistry(host, pause(), { scale: 1 })).length > 1000);
  await registryInput(host, pause(), "delete", undefined, mapEntry);
  assert.equal(registryText(host, pause()), "Quer apagar a Base de Ana do registro?");
  await registryInput(host, pause(), "no", undefined, mapEntry);
  assert.equal(registeredBases(state).length, 1);
  await registryInput(host, pause(), "pick", "1", mapEntry);
  await registryInput(host, pause(), "delete", undefined, mapEntry);
  await registryInput(host, pause(), "yes", undefined, mapEntry);
  assert.equal(registeredBases(state).length, 0);
  assert.equal(registryText(host, pause()), "Os dados do registro foram apagados.");
  await registryInput(host, pause(), "back", undefined, mapEntry);
  await play(host, [3]);
  assert.equal(state.script, undefined, "Cancelar desliga o PC");
});

test("as bases do servidor vêm do save de Hoenn de cada um, e só de quem é do servidor", async () => {
  const db = await openDatabase("memory:");
  const campaigns = new CampaignRepository(db);
  const trainers = new TrainerRepository(db);
  const own = (id: string): SecretBase => ({ id, trainerId: 9, name: "x", female: true, entered: 2, decorations: [] });
  for (const [userId, id] of [["1", SHRUB], ["2", "SECRET_BASE_TREE1_1"], ["3", "SECRET_BASE_TREE2_1"], ["4", ""]] as const) {
    await inRegion("hoenn", async () => {
      await trainers.create(userId, { trainerId: 9, secretId: 1 }, { gender: "female", clockOffset: 0 });
      await campaigns.save(userId, { ...newHoennGame(), secretBases: [own(id)] });
    });
  }
  await trainers.create("5", { trainerId: 5, secretId: 1 }, { gender: "male", clockOffset: 0 });
  await campaigns.save("5", newGame());
  const guild = { id: "g-bases", members: { cache: new Map(), fetch: async ({ user }: { user: string }) => (user === "3" ? undefined : { user: { username: "n" + user } }) } } as unknown as Guild;
  const container = { campaigns } as unknown as Container;
  assert.deepEqual(await serverBases(container, "1", guild), [{ id: "SECRET_BASE_TREE1_1", userId: "2", trainerId: 9, name: "n2", female: true, entered: 2, decorations: [] }]);
  assert.equal(await serverBases(container, "1", null), undefined);
});

test("batalha com o dono: a equipe dele com IVs 15, EXP e 20x o nível de prêmio, e os itens voltam no fim", async () => {
  const mon = (species: number, level: number, extra: Partial<PokemonInstance> = {}): PokemonInstance => ({ ...createPokemon(data, { species, level, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }, seededRng(species)), ...extra });
  const db = await openDatabase("memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const battles = new BattleRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const notes: Record<string, unknown>[] = [];
  const campaigns = { get: async () => undefined, badges: async () => [], noteBattle: async (_user: string, result: Record<string, unknown>) => void notes.push(result) };
  const container = { gameData: data, trainers, pokemon, bag, battles, game, campaigns, emojis: new EmojiRegistry() } as unknown as Container;
  for (const [index, userId] of ["eu", "ana"].entries()) await inRegion("hoenn", () => game.register(userId, { trainerId: index + 1, secretId: 2 }, { gender: "male", clockOffset: 0 }));
  await inRegion("hoenn", () => game.addPokemon("ana", mon(263, 7, { heldItem: "oran-berry", moves: [{ move: "thief", pp: 1, ppUps: 3 }] }), null));
  await inRegion("hoenn", async () => {
    await game.addPokemon("eu", mon(384, 60, { heldItem: "leftovers", moves: [{ move: "tackle", pp: 35, ppUps: 0 }] }), null);
    const before = (await trainers.find("eu"))!.money;
    const started = await startSecretBaseBattle(container, { userId: "eu", playerName: "Eu", guildId: "g", channelId: "c", owner: { userId: "ana", name: "Ana", type: 6 }, defeat: "Perdi!", seed: 3, field: { environment: "building", background: "building" } });
    assert.ok("row" in started);
    const meta = npcMeta(started.row.state);
    assert.deepEqual([meta.pic, meta.name.endsWith(" Ana")], ["school-kid-f", true]);
    const saved = JSON.parse(started.row.state) as { trainers: Record<string, { party: PokemonInstance[] }> | { party: PokemonInstance[] }[] };
    const foe = Object.values(saved.trainers).flatMap((trainer) => trainer.party).find((member) => member.species === 263)!;
    assert.deepEqual([foe.level, foe.heldItem, foe.shiny, new Set(Object.values(foe.ivs)), foe.moves], [7, "oran-berry", false, new Set([15]), [{ move: "thief", pp: 10, ppUps: 0 }]]);
    let row = started.row;
    let log: string[] = [];
    for (let turn = 0; turn < 10; turn++) {
      const acted = await npcAction(container, row, { kind: "move", index: 0 } as never);
      log = acted.log;
      if (acted.finished) break;
      row = acted.row!;
    }
    assert.ok(log.some((line) => line.includes("Perdi!")), log.join(" | "));
    assert.deepEqual([notes[0]!.outcome, notes[0]!.blackout], [1, false]);
    assert.equal((await trainers.find("eu"))!.money, before + 140);
    const mine = (await game.party("eu"))[0]!.data;
    assert.equal(mine.heldItem, "leftovers");
    assert.ok(mine.experience > mon(384, 60).experience, "a batalha dá EXP");
  });
});

test("móveis e pôsteres da base de outro treinador: cada tipo examinado vira assunto do programa de TV sobre a visita", async () => {
  const decorations = [
    { id: "DECOR_SMALL_DESK", x: 2, y: 6 }, { id: "DECOR_HEAVY_DESK", x: 5, y: 5 }, { id: "DECOR_RED_PLANT", x: 9, y: 5 }, { id: "DECOR_GLASS_ORNAMENT", x: 3, y: 5 },
    { id: "DECOR_FENCE_WIDTH", x: 9, y: 7 }, { id: "DECOR_TIRE", x: 2, y: 8 }, { id: "DECOR_RED_BRICK", x: 6, y: 8 }, { id: "DECOR_BALL_POSTER", x: 5, y: 1 },
  ];
  const { host, state } = makeHost([baseOf("Ana", SHRUB, { female: true, decorations })]);
  updatePerDay(host);
  await mapEntry.enterMap(host, "MAP_ROUTE119", 5, 3, "up");
  await go(host, (_, label) => label === "Entrar na Secret Base de Ana");
  await play(host, []);
  const options = () => destinations(host).filter((entry) => entry.key.startsWith("fu:"));
  assert.deepEqual(options().map((entry) => entry.label).sort(), ["Examinar a cerca", "Examinar a mesa", "Examinar a planta", "Examinar o enfeite de vidro", "Examinar o pôster", "Examinar os pneus", "Examinar os tijolos"]);
  for (let left = 7; left > 0; left--) {
    assert.equal(options().length, left);
    // de baixo para cima, como quem está de frente para o móvel
    const goal = options()[0]!.goals.find((entry) => entry.facing === "up")!;
    Object.assign(state.player, { x: goal.x, y: goal.y, facing: goal.facing });
    await arrive(host, goal.arrival);
    assert.deepEqual(await play(host, []), [], "o jogo não mostra nada");
  }
  assert.equal(Number(state.vars.VAR_SECRET_BASE_LOW_TV_FLAGS), LOW_TV.PLANT | LOW_TV.GLASS_ORNAMENT | LOW_TV.POSTER);
  assert.equal(Number(state.vars.VAR_SECRET_BASE_HIGH_TV_FLAGS), HIGH_TV.DESK | HIGH_TV.FENCE | HIGH_TV.TIRE | HIGH_TV.BRICK);

  // na própria base eles não contam, e nem aparecem
  state.vars.VAR_CURRENT_SECRET_BASE = 0;
  assert.equal(options().length, 0);
});
