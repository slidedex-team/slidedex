import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseScriptFile, type CampaignScripts } from "../../../tools/scraper/overworld/scripts.js";
import { paths } from "../../shared/paths.js";

/**
 * Textos de Hoenn dos mapas de N a W, do Battle Frontier e dos textos comuns (data/event_scripts.s, data/scripts e
 * data/text, menos trainers.inc). A comparação com o inglês do jogo precisa do pokeemerald em POKEEMERALD_DIR (um clone do
 * pret/pokeemerald); sem ele, fica pulada.
 */

const FILES = [
  "battle-arena",
  "battle-dome-tournament",
  "battle-dome",
  "battle-factory",
  "battle-tent-lobbies",
  "battle-tents",
  "battle-tower-apprentice",
  "berries",
  "berry-blender",
  "centro-pokemon",
  "concursos-apresentacoes",
  "concursos-resultados",
  "concursos-salao",
  "day-care",
  "event-tickets",
  "frontier-brains",
  "game-corner",
  "lilycove-lady",
  "lottery-corner",
  "match-call",
  "mauville-man",
  "move-tutors",
  "mystery-gift",
  "new-mauville",
  "oldale-town",
  "pacifidlog-town",
  "petalburg-city",
  "petalburg-woods",
  "poke-mart",
  "pokemon-news",
  "prof-birch",
  "route-101",
  "route-102",
  "route-103",
  "route-104",
  "route-109",
  "route-110",
  "route-111",
  "route-112",
  "route-113",
  "route-114",
  "route-115",
  "route-116",
  "route-117",
  "route-118",
  "route-119",
  "route-120",
  "routes-105-106",
  "routes-121-128",
  "rustboro-city",
  "rusturf-tunnel",
  "safari-zone",
  "seafloor-cavern",
  "secret-base-trainers",
  "secret-bases",
  "shoal-cave",
  "sistema-e-objetos",
  "sky-pillar",
  "slateport-city",
  "sootopolis-city",
  "ss-tidal",
  "trainer-hill",
  "trick-house",
  "tv",
  "verdanturf-town",
  "victory-road",
];
const PENDING = [
  "maps/BattleFrontier_BattlePalaceBattleRoom/scripts.inc",
  "maps/BattleFrontier_BattlePalaceCorridor/scripts.inc",
  "maps/BattleFrontier_BattlePalaceLobby/scripts.inc",
  "maps/BattleFrontier_BattlePikeCorridor/scripts.inc",
  "maps/BattleFrontier_BattlePikeLobby/scripts.inc",
  "maps/BattleFrontier_BattlePikeRoomFinal/scripts.inc",
  "maps/BattleFrontier_BattlePikeRoomNormal/scripts.inc",
  "maps/BattleFrontier_BattlePikeThreePathRoom/scripts.inc",
  "maps/BattleFrontier_BattlePyramidFloor/scripts.inc",
  "maps/BattleFrontier_BattlePyramidLobby/scripts.inc",
  "maps/BattleFrontier_BattlePyramidTop/scripts.inc",
  "maps/BattleFrontier_BattleTowerBattleRoom/scripts.inc",
  "maps/BattleFrontier_BattleTowerLobby/scripts.inc",
  "maps/BattleFrontier_BattleTowerMultiBattleRoom/scripts.inc",
  "maps/BattleFrontier_BattleTowerMultiPartnerRoom/scripts.inc",
  "maps/BattleFrontier_ExchangeServiceCorner/scripts.inc",
  "maps/BattleFrontier_Lounge1/scripts.inc",
  "maps/BattleFrontier_Lounge2/scripts.inc",
  "maps/BattleFrontier_Lounge3/scripts.inc",
  "maps/BattleFrontier_Lounge4/scripts.inc",
  "maps/BattleFrontier_Lounge5/scripts.inc",
  "maps/BattleFrontier_Lounge6/scripts.inc",
  "maps/BattleFrontier_Lounge7/scripts.inc",
  "maps/BattleFrontier_Lounge8/scripts.inc",
  "maps/BattleFrontier_Mart/scripts.inc",
  "maps/BattleFrontier_OutsideEast/scripts.inc",
  "maps/BattleFrontier_OutsideWest/scripts.inc",
  "maps/BattleFrontier_PokemonCenter_1F/scripts.inc",
  "maps/BattleFrontier_RankingHall/scripts.inc",
  "maps/BattleFrontier_ReceptionGate/scripts.inc",
  "maps/BattleFrontier_ScottsHouse/scripts.inc",
];
const MAX_LINE = 40;

type Texts = Record<string, { en: string; pt: string }>;
const load = (file: string) => JSON.parse(readFileSync(path.join(paths.root, "data", "translations", "pt-BR", "hoenn", file + ".json"), "utf8")) as Texts;
const entries = FILES.flatMap((file) => Object.entries(load(file)).map(([label, text]) => ({ file, label, ...text })));
/** O {PLUS} do Control Pad sai, como em Kanto: os botões da tela são os do bot. */
const codes = (text: string) => (text.match(/\{[^}]+\}/g) ?? []).filter((code) => code !== "{PLUS}").sort();
/** Os nomes entram no texto com até 7 letras (jogador e rival) ou 8 (STR_VAR, a conta do build dos textos); os outros códigos não ocupam lugar. */
const width = (line: string) => [...line.replace(/\{(?:PLAYER|RIVAL)\}/g, "1234567").replace(/\{STR_VAR_\d\}/g, "12345678").replace(/\{[^}]*\}/g, "")].length;

const DECOMP = process.env.POKEEMERALD_DIR ?? "";
const skip = DECOMP && existsSync(path.join(DECOMP, "data", "event_scripts.s")) ? false : "sem o pokeemerald; aponte POKEEMERALD_DIR para um clone";

test("textos de Hoenn, mapas de N a W e comuns: os mesmos rótulos e o mesmo inglês do Emerald", { skip }, () => {
  const data = path.join(DECOMP, "data");
  const maps = readdirSync(path.join(data, "maps")).filter((name) => /^([N-W]|BattleFrontier_)/.test(name)).map((name) => "maps/" + name + "/scripts.inc");
  const common = ["scripts", "text"].flatMap((dir) => readdirSync(path.join(data, dir)).filter((name) => name.endsWith(".inc") && name !== "trainers.inc").map((name) => dir + "/" + name));
  const into: CampaignScripts = { scripts: {}, texts: {}, next: {} };
  for (const file of [...maps, "event_scripts.s", ...common]) {
    if (!PENDING.includes(file) && existsSync(path.join(data, file))) parseScriptFile(readFileSync(path.join(data, file), "utf8"), into);
  }
  const labels = new Set(entries.map((entry) => entry.label));
  assert.equal(labels.size, entries.length, "rótulo em dois arquivos");
  assert.deepEqual(Object.keys(into.texts).filter((label) => !labels.has(label)), [], "rótulos sem tradução");
  assert.deepEqual(entries.filter((entry) => into.texts[entry.label] !== entry.en).map((entry) => entry.file + ": " + entry.label), [], "inglês diferente do jogo");
});

test("textos de Hoenn, mapas de N a W e comuns: português preenchido, com os códigos do inglês e linhas que cabem", () => {
  for (const { file, label, en, pt } of entries) {
    const where = file + ": " + label;
    assert.ok(pt.trim() || !en.trim(), where + " sem português");
    assert.deepEqual(codes(pt), codes(en), where + " com códigos diferentes");
    for (const line of pt.split(/\\[nlp]/)) assert.ok(width(line) <= MAX_LINE, where + " com linha longa: " + line);
  }
});
