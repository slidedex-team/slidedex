import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../../core/container.js";
import { openDatabase } from "../../../db/client.js";
import { BagRepository } from "../../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../../domain/pokemon/create.js";
import { EmojiRegistry } from "../../emojis/EmojiRegistry.js";
import { GameData } from "../../gamedata/GameData.js";
import { Translations } from "../../i18n/Translations.js";
import { heldMail } from "../../mail/mail.js";
import { SpriteRepository } from "../../sprites/SpriteRepository.js";
import { TrainerService } from "../../trainers/TrainerService.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { HOENN_TRADES } from "../ingameTrades.js";
import { player } from "../playthroughKit.js";
import { answerScript, startScript } from "../script.js";
import { openSession, type Session } from "../service.js";
import { newHoennGame } from "../state.js";
import { loadWorld } from "../world.js";

const data = await GameData.load();
const dexOf = (species: string) => data.species(species.slice(8).toLowerCase())!.dex;
const TRADERS: [string, string, string][] = [
  ["INGAME_TRADE_SEEDOT", "RustboroCity_House1", "FLAG_RUSTBORO_NPC_TRADE_COMPLETED"],
  ["INGAME_TRADE_PLUSLE", "FortreeCity_House1", "FLAG_FORTREE_NPC_TRADE_COMPLETED"],
  ["INGAME_TRADE_HORSEA", "PacifidlogTown_House3", "FLAG_PACIFIDLOG_NPC_TRADE_COMPLETED"],
  ["INGAME_TRADE_MEOWTH", "BattleFrontier_Lounge6", "FLAG_BATTLE_FRONTIER_TRADE_DONE"],
];

test("trocas com NPC de Hoenn: cada um pede o Pokémon dele, recusa outro e troca uma vez só", async () => {
  for (const [id, place, flag] of TRADERS) {
    const trade = HOENN_TRADES[id]!;
    const p = player(loadWorld("hoenn"));
    Object.assign(p, { state: newHoennGame(), playerName: "Brendan", speciesDex: dexOf, speciesName: (dex: number) => data.species(dex)!.name });
    const wanted = dexOf(trade.wanted);
    p.members.push({ id: 1, dex: 263, level: 20, moves: ["tackle"] }, { id: 2, dex: wanted, level: 20, moves: ["tackle"] });
    const traded: unknown[] = [];
    p.tradeMon = async (...args) => void traded.push(args);
    const talk = async (choice: number) => {
      p.state.frames = [];
      p.state.script = undefined;
      await startScript(p, place + "_EventScript_Trader", mapEntry);
      await settle(p);
      if (p.state.script) {
        await answerScript(p, 1, mapEntry);
        await settle(p);
        p.state.vars.VAR_0x8004 = choice;
        await resumeScript(p);
        await settle(p);
      }
      return p.state.frames.map((frame) => frame.text).join(" ");
    };
    await talk(0);
    assert.deepEqual(traded, [], id + ": o Zigzagoon não serve");
    assert.match(await talk(1), new RegExp(trade.nickname));
    assert.deepEqual(traded, [[2, dexOf(trade.given), trade]], id);
    assert.ok(p.state.flags.includes(flag), flag);
    await talk(1);
    assert.equal(traded.length, 1, id + ": só uma vez");
  }
});

test("trocas com NPC de Hoenn: o Pokémon vem com o treinador, os IVs, as condições e a carta do trade.h", async () => {
  const db = await openDatabase("file::memory:");
  const [trainers, pokemon, bag] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: await Translations.load(), sprites: await SpriteRepository.load(), trainers, pokemon, bag, game, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Brendan", null)) as Session;
  for (const trade of Object.values(HOENN_TRADES)) {
    const { owned } = await game.addPokemon("u1", createPokemon(data, { species: dexOf(trade.wanted), level: 20, versionGroup: "emerald", otId: 1, shiny: false, heldItem: null }), null);
    await session.host.tradeMon(owned.id, dexOf(trade.given), trade);
    const got = (await pokemon.findById(owned.id))!;
    const { ivs } = got.data;
    assert.deepEqual([ivs.hp, ivs.attack, ivs.defense, ivs.speed, ivs.spAttack, ivs.spDefense], trade.ivs);
    assert.deepEqual([got.data.species, got.data.level, got.data.nickname, got.data.otName, got.data.otGender, got.data.otId, got.data.heldItem], [dexOf(trade.given), 20, trade.nickname, trade.ot, trade.otGender, trade.otId, trade.heldItem]);
    assert.deepEqual(got.data.condition, trade.condition);
    const mail = trade.heldItem!.endsWith("-mail") ? heldMail(session.state, got) : undefined;
    assert.equal(mail?.author, trade.heldItem!.endsWith("-mail") ? trade.ot : undefined);
    if (mail) assert.equal(mail.words.length, 9);
  }
});
