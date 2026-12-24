import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg } from "../../domain/pokemon/egg.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { openSession, setPcBox, type Session } from "../campaign/service.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { parsePc } from "../../site/pc.js";
import { sitePc, type SitePcMon } from "./pc.js";
import { parseRequests } from "./SiteRequests.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();

test("Pokémon Box no bot: as caixas como o PC do Discord (sem a equipe e a Day-Care), o resumo sem IVs e EVs e o ovo sem a espécie", async () => {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, battles: new BattleRepository(db), teamBattles: new TeamBattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  assert.equal(await sitePc(container, "u1", "Leaf"), undefined, "sem jogo");
  await game.register("u1", { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, "u1", "Leaf", null)) as Session;
  const otId = game.otId(session.trainer);
  const add = async (instance: Parameters<TrainerService["addPokemon"]>[1]) => (await game.addPokemon("u1", instance, null)).owned;
  const mon = (species: number, seed = species) => createPokemon(data, { species, level: 20, versionGroup: "firered-leafgreen", otId, shiny: false, heldItem: null }, seededRng(seed));
  await container.campaigns.save("u1", session.state);
  const empty = await sitePc(container, "u1", "Leaf");
  assert.deepEqual([empty!.caixas.length, empty!.equipe.length, empty!.caixas.flatMap((box) => box.pokemon).filter(Boolean).length], [14, 0, 0], "o PC vazio");

  // 6 na equipe, depois o PC: um Pikachu com apelido e item, um ovo, um na Day-Care e um Mewtwo
  for (const species of [1, 4, 7, 10, 13, 16]) await add(mon(species));
  const pikachu = await add({ ...mon(25), nickname: "Faísca", heldItem: "light-ball", shiny: true });
  await add(createGiftEgg(data, 175, otId, seededRng(3)));
  const away = await add(mon(19));
  await add(mon(150));
  session.state.daycare = { pokemonId: away.id } as never;
  setPcBox(session.state, 0, { name: "FOGO", wallpaper: 5 });
  await container.campaigns.save("u1", session.state);

  const pc = (await sitePc(container, "u1", "Leaf"))!;
  assert.equal(pc.equipe.length, 6);
  assert.deepEqual([pc.caixas[0]!.nome, pc.caixas[0]!.papel, pc.caixas[1]!.nome, pc.caixas[1]!.papel], ["FOGO", 5, "CAIXA 2", 1]);
  const first = pc.caixas[0]!.pokemon;
  assert.equal(first.length, 30);
  const [faisca, ovo, mewtwo, nothing] = first as [SitePcMon, unknown, SitePcMon, unknown];
  assert.equal(nothing, null, "o da Day-Care não fica na caixa");
  assert.deepEqual([faisca.nome, faisca.especie, faisca.numero, faisca.nomeEspecie, faisca.shiny, faisca.item?.slug, faisca.nivel, faisca.ot.nome, faisca.ot.id], ["Faísca", "pikachu", 25, "Pikachu", true, "light-ball", 20, "Leaf", String(otId & 0xffff).padStart(5, "0")]);
  assert.deepEqual(faisca.tipos, ["electric"]);
  assert.ok(faisca.golpes.length > 0 && faisca.golpes.every((move) => move.slug && move.ppMax >= move.pp));
  assert.match(faisca.memo, /^Natureza .+\. /);
  assert.ok(faisca.atributos.veloc > 0 && faisca.ps.max > 0);
  assert.equal(mewtwo.especie, "mewtwo");
  assert.deepEqual(Object.keys(ovo as object).sort(), ["frase", "memo", "nome", "ovo", "ref"]);
  // o ref (qual Pokémon nas escritas do site) é um apelido curto, não o número do banco
  assert.match((ovo as { ref: string }).ref, /^[a-z0-9]{1,8}$/);
  assert.notEqual(faisca.ref, String(pikachu.id));
  assert.match((ovo as { memo: string }).memo, /viajante/);
  const json = JSON.stringify(pc);
  for (const hidden of ["ivs", "evs", "personality", "togepi", '"id":' + pikachu.id]) assert.ok(!json.includes(hidden), hidden);
  // o que o bot manda passa inteiro pela conferência do site
  assert.deepEqual(parsePc(JSON.parse(json)), pc);
  assert.deepEqual(parseRequests({ pedidos: [{ id: "a1", userId: "123456789012345678", acao: "pc", at: 1 }] }).map((request) => request.acao), ["pc"]);
});
