import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { newGame, type CampaignState } from "../campaign/state.js";
import { loadWorld } from "../campaign/world.js";
import { openSession, saveSession, buildScreen, type Session } from "../campaign/service.js";
import { BOT_HELP, BOT_HELP_TOPIC } from "./bot.js";
import { contextTopics, helpButton, helpCard, topicEntries } from "./card.js";
import { helpItems, mapHelpContext, progressOf, screenHelpContext } from "./context.js";
import { helpSystem, HELP_TOPICS } from "./data.js";
import { composeHelpScreen, helpFonts, helpWidth, wrapHelpText, HELP_ANSWER } from "./render.js";

const world = loadWorld();
const json = (payload: { components: unknown[] }) => JSON.stringify(payload.components.map((component) => (component as { toJSON(): unknown }).toJSON()));
const stateAt = (map: string, extra: Partial<CampaignState> = {}): CampaignState => ({ ...newGame(), map, ...extra });

test("AJUDA: todos os textos do help_system.inc estão traduzidos e cabem na tela do jogo", async () => {
  const { data, pt } = helpSystem();
  const fonts = await helpFonts();
  const fill = (text: string) => text.replace(/\{PLAYER\}/g, "ASH").replace(/\{STR_VAR_1\}/g, "PC DE ALGUÉM").replace(/\{P\}/g, ".");
  for (const [label, en] of Object.entries(data.texts)) {
    assert.equal(pt[label]?.en, en, label + ": o inglês mudou");
    assert.ok(pt[label]?.pt.trim(), label + ": sem tradução");
    assert.doesNotMatch(pt[label]!.pt, /\\[nlp]|CANCEL/, label + ": quebra do jogo ou CANCELAR no texto");
  }
  const oneLine = (text: string, label: string) => assert.ok(helpWidth(fill(text), fonts) <= 200, label + " passa da linha: " + text);
  const fits = (text: string, label: string, lines: number, width = HELP_ANSWER.width) => assert.ok(wrapHelpText(fill(text), fonts, width).length <= lines, label + " passa de " + lines + " linhas");
  for (const topic of Object.values(data.topics)) {
    oneLine(pt[topic.title]!.pt, topic.title);
    fits(pt[topic.description]!.pt, topic.description, 2, 204);
  }
  fits(pt[data.greeting]!.pt, data.greeting, 8);
  for (const items of Object.values(data.items)) {
    for (const item of Object.values(items)) {
      oneLine(pt[item.title]!.pt, item.title);
      fits(pt[item.body]!.pt, item.body, 7);
    }
  }
  oneLine(BOT_HELP_TOPIC.title, "bot");
  fits(BOT_HELP_TOPIC.description, "bot", 2, 204);
  for (const item of BOT_HELP) {
    oneLine(item.title, item.id);
    fits(item.body, item.id, 7);
  }
});

test("AJUDA sem botões do GBA: nenhum texto mostrado fala em botão A/B/L/R, START, SELECT ou direcional", () => {
  const { data, pt } = helpSystem();
  const gba = /bot(ão|ões) [ABLR]\b|\b(START|SELECT|L e R)\b|[Dd]irecional|\{[A-Z_]*(BUTTON|DPAD)[A-Z_]*\}|[Aa]pert(e|ar|ando)/;
  const progress = { flags: new Set(["FLAG_DEFEATED_BROCK", "FLAG_BADGE01_GET", "FLAG_BADGE02_GET", "FLAG_SYS_POKEDEX_GET"]), townMap: true, kantoCaught: 150 };
  const shown = new Set<string>([data.greeting]);
  for (const context of Object.keys(data.contexts)) {
    for (const topic of HELP_TOPICS) {
      for (const id of helpItems(context.replace(/^HELPCONTEXT_/, ""), topic, progress)) {
        const item = data.items[topic][id];
        if (item) shown.add(item.title).add(item.body);
      }
    }
  }
  assert.ok(shown.size > 100, "os textos de todos os contextos");
  for (const label of shown) assert.doesNotMatch(pt[label]?.pt ?? "", gba, label);
  for (const item of BOT_HELP) assert.doesNotMatch(item.body, gba, item.id);
  // o modo dos botões L e R (HELP_TERM_BUTTON_MODE) não existe no bot: o termo não aparece
  assert.ok(Object.keys(data.contexts).every((context) => !helpItems(context.replace(/^HELPCONTEXT_/, ""), "terms", progress).includes("HELP_TERM_BUTTON_MODE")));
});

test("AJUDA: o contexto vem do mapa como no SetHelpContextForMap", () => {
  assert.equal(mapHelpContext(stateAt("MAP_PALLET_TOWN"), world), "OVERWORLD");
  assert.equal(mapHelpContext(stateAt("MAP_ROUTE1"), world), "OVERWORLD");
  assert.equal(mapHelpContext(stateAt("MAP_ROUTE1", { surfing: true }), world), "SURFING");
  assert.equal(mapHelpContext(stateAt("MAP_VIRIDIAN_FOREST"), world), "DUNGEON");
  assert.equal(mapHelpContext(stateAt("MAP_MT_MOON_B2F"), world), "DUNGEON");
  assert.equal(mapHelpContext(stateAt("MAP_PALLET_TOWN_PLAYERS_HOUSE_2F"), world), "PLAYERS_HOUSE");
  assert.equal(mapHelpContext(stateAt("MAP_PALLET_TOWN_PROFESSOR_OAKS_LAB"), world), "OAKS_LAB");
  assert.equal(mapHelpContext(stateAt("MAP_VIRIDIAN_CITY_POKEMON_CENTER_1F"), world), "POKECENTER");
  assert.equal(mapHelpContext(stateAt("MAP_VIRIDIAN_CITY_MART"), world), "MART");
  assert.equal(mapHelpContext(stateAt("MAP_PEWTER_CITY_GYM"), world), "GYM");
  assert.equal(mapHelpContext(stateAt("MAP_PEWTER_CITY_MUSEUM_1F"), world), "INDOORS");
  // as câmaras de Tanoby só contam como caverna depois de FLAG_SYS_UNLOCKED_TANOBY_RUINS
  assert.notEqual(mapHelpContext(stateAt("MAP_SEVEN_ISLAND_TANOBY_RUINS_MONEAN_CHAMBER"), world), "DUNGEON");
  assert.equal(mapHelpContext(stateAt("MAP_SEVEN_ISLAND_TANOBY_RUINS_MONEAN_CHAMBER", { flags: ["FLAG_SYS_UNLOCKED_TANOBY_RUINS"] }), world), "DUNGEON");
  assert.equal(screenHelpContext(stateAt("MAP_PALLET_TOWN_PLAYERS_HOUSE_2F", { script: { pause: { kind: "pc", where: "bedroom" } } as never }), world), "BEDROOM_PC");
});

test("AJUDA: os itens aparecem conforme o progresso (IsHelpSystemSubmenuEnabled) e os termos básicos entram depois do Brock", () => {
  const start = progressOf(newGame());
  assert.deepEqual(helpItems("PLAYERS_HOUSE", "whatToDo", start), ["HELP_WHAT_SHOULD_I_BE_DOING", "HELP_CANT_GET_OUT_OF_ROOM"]);
  const early = progressOf({ ...newGame(), flags: ["FLAG_SYS_POKEMON_GET", "FLAG_VISITED_OAKS_LAB"] });
  assert.ok(helpItems("PLAYERS_HOUSE", "whatToDo", early).includes("HELP_CANT_FIND_PERSON_I_WANT"));
  assert.ok(!helpItems("OVERWORLD", "whatToDo", early).includes("HELP_WHAT_IS_A_GYM"));
  assert.ok(!helpItems("WILD_BATTLE", "howTo", early).includes("HELP_USING_SHIFT"), "TROCAR só depois de capturar outro além do inicial");
  assert.ok(helpItems("WILD_BATTLE", "howTo", progressOf({ ...newGame(), flags: ["FLAG_SYS_POKEMON_GET"] }, {}, 2)).includes("HELP_USING_SHIFT"));
  const brock = progressOf({ ...newGame(), flags: ["FLAG_SYS_POKEMON_GET", "FLAG_DEFEATED_BROCK"] });
  const terms = helpItems("BAG", "terms", brock);
  assert.equal(new Set(terms).size, terms.length, "sem termos repetidos");
  assert.deepEqual(terms.slice(-helpSystem().data.basicTerms.length), helpSystem().data.basicTerms);
  // sem CANCEL: a janela de opções do bot não tem esse botão
  assert.ok(!helpItems("OPTIONS", "terms", brock).includes("HELP_TERM_CANCEL"));
  assert.ok(helpItems("OPTIONS", "terms", brock).includes("HELP_TERM_BATTLE_SCENE"));
  // sHelpSystemContextTopicOrder: SOBRE O JOGO vem primeiro; a tabela de tipos só na batalha e no Ginásio
  assert.deepEqual(contextTopics("POKECENTER", brock), ["about", "whatToDo", "howTo", "terms", "bot"]);
  assert.ok(contextTopics("WILD_BATTLE", brock).includes("types"));
  assert.ok(!contextTopics("OVERWORLD", brock).includes("types"));
  assert.deepEqual(topicEntries("WILD_BATTLE", "bot", brock).map((item) => item.id), ["buttons", "scene", "lost", "friends"]);
});

test("AJUDA: a tela do jogo muda entre tópicos, lista e resposta", async () => {
  const topics = await composeHelpScreen({ mode: "topics", items: ["Sobre este jogo", "Como eu faço isto?"], cursor: 0, description: "Explicações detalhadas." });
  const answer = await composeHelpScreen({ mode: "answer", title: "PS", body: "PS é a vitalidade do Pokémon." });
  const at = (image: { data: Uint8Array; width: number }, x: number, y: number) => [...image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)];
  // a caixa branca da descrição do tópico (2,14) e o azul escuro da resposta (HS_SetMainWindowBgBrightness(1))
  assert.deepEqual(at(topics, 200, 140), [255, 255, 255]);
  assert.deepEqual(at(answer, 200, 140), [0, 106, 180]);
  assert.deepEqual(at(topics, 2, 80), [0, 0, 0], "barras pretas dos lados");
});

test("AJUDA sem as dicas do GBA: a barra de cima só tem o \"AJUDA\" (nada de {A}PRÓXIMO, {A}OK, {B}VOLTAR)", async () => {
  const screens = await Promise.all([
    composeHelpScreen({ mode: "greeting", text: "Olá!" }),
    composeHelpScreen({ mode: "topics", items: ["Sobre este jogo"], cursor: 0, description: "Explicações." }),
    composeHelpScreen({ mode: "list", title: "Termos", items: ["PS", "PP"], cursor: 0 }),
    composeHelpScreen({ mode: "answer", title: "PS", body: "PS é a vitalidade do Pokémon." }),
  ]);
  for (const image of screens) {
    // HelpSystem_PrintTextRightAlign_Row52 escrevia de 104 + 0x7C para a esquerda: só o azul do fundo
    for (let y = 0; y < 16; y++) for (let x = 64; x < 232; x++) assert.deepEqual([...image.data.subarray((y * 240 + x) * 4, (y * 240 + x) * 4 + 3)], [0, 123, 197], "dica em " + x + "," + y);
  }
});

async function setup() {
  const data = await GameData.load();
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: await Translations.load(), sprites: await SpriteRepository.load(), trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  return { container, session };
}

test("AJUDA: o Menu do .jogar abre a ajuda do lugar numa mensagem só sua, com a saudação na primeira vez", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.map = "MAP_PALLET_TOWN";
  session.state.player = { x: 6, y: 8, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  await saveSession(session);
  assert.match(json(await buildScreen(session)), /"value":"f:help"/);
  const replies: { components: unknown[]; flags?: number }[] = [];
  const edits: string[] = [];
  const interaction = (values?: string[]) => ({
    user: { id: "u1", username: "Leaf" },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m1" },
    deferred: false,
    replied: false,
    values,
    isStringSelectMenu: () => Boolean(values),
    isButton: () => !values,
    isModalSubmit: () => false,
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
    async update(payload: { components: unknown[] }) {
      edits.push(json(payload));
    },
    async reply(payload: { components: unknown[]; flags?: number }) {
      replies.push(payload);
    },
  });
  await playButton.execute(interaction(["f:help"]) as never, ["u1", "field"], container);
  assert.equal(replies.length, 1);
  assert.ok((replies[0]!.flags ?? 0) & 64, "efêmera");
  assert.match(json(replies[0]!), /Sistema de AJUDA/);
  assert.match(json(replies[0]!), /ajd:u1:b:OVERWORLD/);
  assert.ok((await container.campaigns.get("u1"))!.state.flags.includes("FLAG_SYS_SAW_HELP_SYSTEM_INTRO"));
  // da segunda vez, direto nos tópicos do lugar (Pallet Town: campo)
  await playButton.execute(interaction(["f:help"]) as never, ["u1", "field"], container);
  const menu = json(replies[1]!);
  assert.match(menu, /Ajuda · Campo/);
  assert.match(menu, /ajd:u1:t:OVERWORLD/);
  assert.match(menu, /Como o bot funciona/);
  // escolher o tópico, a pergunta e voltar
  await helpButton.execute(interaction(["bot"]) as never, ["u1", "t", "OVERWORLD"], container);
  assert.match(edits.at(-1)!, /ajd:u1:i:OVERWORLD:bot:0/);
  assert.match(edits.at(-1)!, /Viajar/);
  await helpButton.execute(interaction(["journey"]) as never, ["u1", "i", "OVERWORLD", "bot", "0"], container);
  assert.match(edits.at(-1)!, /mapa do site/);
  assert.match(edits.at(-1)!, /ajd:u1:b:OVERWORLD:bot:0/);
  await helpButton.execute(interaction(["WILD_BATTLE"]) as never, ["u1", "c"], container);
  assert.match(edits.at(-1)!, /Ajuda · Batalha contra Pokémon selvagem/);
  await helpButton.execute(interaction() as never, ["u1", "x"], container);
  assert.match(edits.at(-1)!, /Ajuda fechada/);
  // de outra pessoa não abre
  await helpButton.execute({ ...interaction(), user: { id: "u2", username: "x" } } as never, ["u1", "t", "OVERWORLD"], container);
  assert.match(JSON.stringify(replies.at(-1)), /não é sua/);
});

test("Opções: a Cena de batalha (OPTIONS_BATTLE_SCENE_ON/OFF) liga e desliga e fica no save", async () => {
  const { container, session } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  session.state.map = "MAP_PALLET_TOWN";
  session.state.player = { x: 6, y: 8, facing: "down", elevation: 3 };
  session.state.session = { objects: {}, hidden: [], shown: [] };
  session.state.vars.VAR_MAP_SCENE_PALLET_TOWN_OAK = 3;
  await saveSession(session);
  assert.match(json(await buildScreen(session)), /Cena de batalha: LIGADA/);
  const edits: string[] = [];
  const interaction = {
    user: { id: "u1", username: "Leaf" },
    guildId: null,
    guild: null,
    channelId: "c",
    message: { id: "m1" },
    deferred: false,
    replied: false,
    isStringSelectMenu: () => false,
    isButton: () => true,
    isModalSubmit: () => false,
    async deferUpdate() {
      this.deferred = true;
    },
    async editReply(payload: { components: unknown[] }) {
      edits.push(json(payload));
      return { id: "m1" };
    },
  };
  await playButton.execute({ ...interaction } as never, ["u1", "opt", "scene"], container);
  assert.match(edits.at(-1)!, /Cena de batalha:\*\* DESLIGADA/);
  assert.match(edits.at(-1)!, /jg:u1:opt:scene/);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.battleSceneOff, true);
  await playButton.execute({ ...interaction } as never, ["u1", "opt", "scene"], container);
  assert.match(edits.at(-1)!, /Cena de batalha:\*\* LIGADA/);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.battleSceneOff, false);
  assert.equal((await container.campaigns.get("u1"))!.state.options?.battleStyle, undefined, "não mexe no estilo de batalha");
});

test("AJUDA: o card de cada contexto tem os tópicos do jogo e nenhuma imagem com CANCELAR", async () => {
  const { container } = await setup();
  const card = await helpCard(container, "u1", "Leaf", { context: "OPTIONS", topic: "terms" });
  const body = json(card);
  assert.equal(card.files.length, 1);
  assert.match(body, /attachment:\/\/ajuda\.png/);
  assert.doesNotMatch(body, /CANCELAR/);
  assert.match(body, /CENA DE BATALHA/);
});
