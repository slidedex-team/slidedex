import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "discord.js";
import "../campaign/emerald/parts.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokedexRepository } from "../../db/repositories/PokedexRepository.js";
import { PokemonRepository, type OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion, SaveRepository } from "../../db/saves.js";
import type { RegionId } from "../../domain/games.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg } from "../../domain/pokemon/egg.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { parsePc } from "../../site/pc.js";
import { resumeJourneys, siteJourney } from "../campaign/journeyService.js";
import { frontierState } from "../campaign/emerald/frontier.js";
import { newGame, newHoennGame, type CampaignState } from "../campaign/state.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { sitePcs, type SitePc, type SitePcEntry } from "./pc.js";
import { applyMove, entryAt, findEntry, firstFree, placeId, type Pcs, type Place } from "../../site/client/box.js";
import { parseRequests, type SiteRequest } from "./SiteRequests.js";
import { moveInBox, type BoxMove } from "./transfer.js";

const data = await GameData.load();
const text = await Translations.load();
const sprites = await SpriteRepository.load();
const OWNER = "123456789012345678";
const TREECKO = 252, POOCHYENA = 261, DEOXYS = 386;

const client = { users: { fetch: async () => ({ username: "ash" }) } } as unknown as Client;

async function setup() {
  const db = await openDatabase("file::memory:");
  const saves = new SaveRepository(db);
  await saves.load();
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data, text, sprites, saves, trainers, pokemon, bag, game, emojis: new EmojiRegistry(),
    battles: new BattleRepository(db), campaigns: new CampaignRepository(db), pokedex: new PokedexRepository(db), rooms: new RoomRepository(db), teamBattles: new TeamBattleRepository(db),
    permissions: { isOwner: (id: string) => id === OWNER },
    config: { discord: { prefix: "." } }, logger: { info() {}, warn() {} },
  } as unknown as Container;
  await resumeJourneys(client, container);
  const change = (region: RegionId, part: Partial<CampaignState>) =>
    inRegion(region, async () => container.campaigns.save(OWNER, { ...((await container.campaigns.get(OWNER))?.state ?? (region === "hoenn" ? newHoennGame() : newGame())), ...part }));
  for (const region of ["kanto", "hoenn"] as const) {
    await inRegion(region, () => game.register(OWNER, { trainerId: region === "kanto" ? 1 : 7, secretId: 2 }, { gender: region === "kanto" ? "male" : "female", clockOffset: 0 }));
    await change(region, {});
  }
  const add = (region: RegionId, species: number | PokemonInstance) =>
    inRegion(region, async () => {
      const otId = game.otId((await trainers.find(OWNER))!);
      const mon = typeof species === "number" ? createPokemon(data, { species, level: 20, versionGroup: region === "kanto" ? "firered-leafgreen" : "emerald", otId, shiny: false, heldItem: null }, seededRng(species)) : species;
      return (await game.addPokemon(OWNER, mon, null)).owned;
    });
  const look = async () => (await sitePcs(container, OWNER, "ash")) as { pc: SitePc; hoenn: SitePc };
  const mons = (region: RegionId) => inRegion(region, async () => [...(await pokemon.party(OWNER)), ...(await pokemon.boxed(OWNER))]);
  const all = async () => [await mons("kanto"), await mons("hoenn")].map((list) => list.map((owned) => owned.id).sort((a, b) => a - b));
  /** O pedido como sai do navegador, passa pelo site e chega ao bot. */
  const ask = (move: BoxMove) => siteJourney(container, parseRequests(JSON.parse(JSON.stringify({ pedidos: [{ id: "a", userId: OWNER, acao: "mover", ...move, at: 1 }] })))[0] as SiteRequest);
  /** Arrasta para um lugar; sem lugar, para a primeira vaga livre do outro save. */
  const send = async (de: RegionId, entry: SitePcEntry, to?: Place) => {
    const { pc, hoenn } = await look();
    const pcs = { kanto: pc, hoenn } as Pcs;
    const save = de === "kanto" ? "hoenn" : "kanto";
    const para = to ?? firstFree(pcs[save]!, save) ?? { save, box: 0, slot: 0 };
    const there = entryAt(pcs, para);
    return ask({ ref: entry.ref, de, para, ...(there ? { alvo: there.ref } : {}) } as BoxMove);
  };
  return { container, change, add, look, mons, all, send, ask };
}
const stored = (pc: SitePc) => pc.caixas.flatMap((box) => box.pokemon).filter((entry) => entry !== null);

test("transferência: da caixa e da equipe de Kanto para o PC de Hoenn e de volta, com o treinador original, o item, as fitas e a Pokédex", async () => {
  const { container, add, look, mons, all, send } = await setup();
  const party: OwnedPokemon[] = [];
  for (const species of [1, 4, 7, 10, 13, 16]) party.push(await add("kanto", species));
  const pikachu = await add("kanto", { ...createPokemon(data, { species: 25, level: 30, versionGroup: "firered-leafgreen", otId: party[0]!.data.otId, shiny: true, heldItem: "light-ball" }, seededRng(5)), nickname: "Faísca" });
  await add("hoenn", TREECKO);
  const before = await look();
  assert.deepEqual([before.pc.equipe.length, stored(before.pc).length, before.hoenn.equipe.length, stored(before.hoenn).length], [6, 1, 1, 0]);
  assert.match(before.hoenn.amigos!, /^\d+-\d+-[0-9a-f]{6}-[0-9a-f]{6}$/);
  assert.equal(before.pc.amigos, undefined);
  assert.deepEqual([parsePc(JSON.parse(JSON.stringify(before.pc))), parsePc(JSON.parse(JSON.stringify(before.hoenn)))], [before.pc, before.hoenn], "a conferência do site deixa passar os dois inteiros");

  const sent = await send("kanto", stored(before.pc)[0]!);
  assert.equal(sent.recusa, undefined);
  assert.match(sent.aviso!, /Faísca.* foi para a .+ de Hoenn\.$/);
  assert.deepEqual([stored(sent.pc!).length, stored(sent.hoenn!).length], [0, 1]);
  const there = stored(sent.hoenn!)[0]!;
  assert.ok(!there.ovo);
  assert.deepEqual([there.nome, there.especie, there.shiny, there.item?.slug, there.ot.nome, there.ot.genero, there.nivel], ["Faísca", "pikachu", true, "light-ball", "ash", "male", 30]);
  const moved = (await mons("hoenn")).find((owned) => owned.id === pikachu.id)!;
  assert.deepEqual(moved.data, { ...pikachu.data, otName: "ash", otGender: "male" }, "é o mesmo Pokémon");
  assert.ok((await inRegion("hoenn", () => container.pokedex!.get(OWNER))).caught.has(25), "entrou na Pokédex de Hoenn");

  // o segundo da equipe de Kanto: os outros sobem uma vaga
  const again = await send("kanto", sent.pc!.equipe[1]!);
  assert.match(again.aviso!, /de Hoenn\.$/);
  const left = await inRegion("kanto", () => container.pokemon.party(OWNER));
  assert.deepEqual(left.map((owned) => [owned.id, owned.partySlot]), [0, 2, 3, 4, 5].map((slot, index) => [party[slot]!.id, index]));

  // e a volta
  const back = await send("hoenn", stored(again.hoenn!).find((entry) => entry.nome === "Faísca")!);
  assert.match(back.aviso!, /de Kanto\.$/);
  assert.equal(stored(back.pc!)[0]!.ref, stored(before.pc)[0]!.ref, "o apelido dele é o mesmo nos dois saves");
  const home = stored(back.pc!)[0]!;
  assert.ok(!home.ovo && home.ot.nome === "ash");
  const ids = await all();
  assert.deepEqual([ids[0]!.length, ids[1]!.length], [6, 2]);
  assert.equal(new Set(ids.flat()).size, 8);
});

test("Pokémon Box: qualquer espécie e o Ovo vão para qualquer save sem a National Dex, nos dois sentidos", async () => {
  const { add, look, all, send } = await setup();
  await add("kanto", 25);
  await add("kanto", 150);
  await add("kanto", createGiftEgg(data, 175, 1, seededRng(3)));
  for (const species of [25, TREECKO, DEOXYS]) await add("hoenn", species);
  const { pc, hoenn } = await look();
  assert.ok([...pc.equipe, ...hoenn.equipe].every((entry) => !entry.preso));
  for (const [de, entry] of [["kanto", pc.equipe[1]!], ["kanto", pc.equipe[2]!], ["hoenn", hoenn.equipe[1]!], ["hoenn", hoenn.equipe[2]!]] as const) assert.equal((await send(de, entry)).recusa, undefined);
  const after = await look();
  assert.deepEqual([stored(after.pc).map((entry) => entry.nome), stored(after.hoenn).map((entry) => entry.nome)], [["Treecko", "Deoxys"], ["Mewtwo", "Ovo"]]);
  assert.deepEqual((await all()).map((list) => list.length), [3, 3]);
});

test("Pokémon Box: solta em qualquer vaga, de caixa ou da equipe, e troca os dois de lugar se já tem alguém", async () => {
  const { add, look, mons, send, all } = await setup();
  const kanto = [];
  for (const species of [1, 4, 7, 10, 13, 16, 25]) kanto.push(await add("kanto", species));
  const hoenn = [await add("hoenn", TREECKO), await add("hoenn", POOCHYENA)];
  const at = async (place: Place) => entryAt(((pcs) => ({ kanto: pcs.pc, hoenn: pcs.hoenn }) as Pcs)(await look()), place)?.nome;
  const first = await look();
  // uma vaga escolhida, na caixa 5, e o buraco fica
  assert.match((await send("kanto", stored(first.pc)[0]!, { save: "kanto", box: 4, slot: 17 })).aviso!, /^.*Pikachu.* foi para a CAIXA 5\.$/);
  assert.equal(await at({ save: "kanto", box: 4, slot: 17 }), "Pikachu");
  assert.equal(await at({ save: "kanto", box: 0, slot: 0 }), undefined);
  // da caixa de Kanto para a vaga do Treecko, o primeiro da equipe de Hoenn: os dois trocam de save
  const swapped = await send("kanto", stored(first.pc)[0]!, { save: "hoenn", party: 0 });
  assert.match(swapped.aviso!, /trocaram de lugar/);
  assert.deepEqual([await at({ save: "hoenn", party: 0 }), await at({ save: "kanto", box: 4, slot: 17 })], ["Pikachu", "Treecko"]);
  assert.deepEqual((await mons("hoenn")).map((owned) => [owned.id, owned.partySlot]), [[kanto[6]!.id, 0], [hoenn[1]!.id, 1]]);
  // de uma equipe para a outra
  const { pc } = await look();
  assert.match((await send("kanto", pc.equipe[2]!, { save: "hoenn", party: 5 })).aviso!, /foi para a equipe de Hoenn/);
  assert.deepEqual([await at({ save: "hoenn", party: 2 }), await at({ save: "kanto", party: 2 }), await at({ save: "kanto", party: 4 }), await at({ save: "kanto", party: 5 })], ["Squirtle", "Caterpie", "Pidgey", undefined]);
  // a ordem da equipe
  await send("kanto", (await look()).pc.equipe[0]!, { save: "kanto", party: 3 });
  assert.deepEqual((await look()).pc.equipe.map((entry) => entry.nome), ["Weedle", "Charmander", "Caterpie", "Bulbasaur", "Pidgey"]);
  assert.equal((await all()).flat().length, 9);
});

test("Pokémon Box: a tela do navegador e o bot chegam ao mesmo PC em centenas de mudanças sorteadas", async () => {
  const { container, add, look, ask, all } = await setup();
  for (const species of [1, 4, 7, 10, 13, 16, 25, 133, 150]) await add("kanto", species);
  await add("kanto", createGiftEgg(data, 175, 1, seededRng(3)));
  for (const species of [TREECKO, POOCHYENA, 258]) await add("hoenn", species);
  const party = await inRegion("kanto", () => container.pokemon.party(OWNER));
  await inRegion("kanto", () => container.pokemon.update(party[1]!.id, { hp: 0 }));
  await inRegion("kanto", () => container.pokemon.update(party[2]!.id, { heldItem: "orange-mail" }));
  const every = (await all()).flat().sort((a, b) => a - b);
  const rng = seededRng(77);
  const roll = (max: number) => Math.floor((rng.next32() / 2 ** 32) * max);
  const shape = (pcs: Pcs) => (["kanto", "hoenn"] as const).map((save) => [pcs[save]!.equipe.map((entry) => entry.ref), pcs[save]!.caixas.map((box) => box.pokemon.map((entry) => entry?.ref ?? 0).join())]);
  let pcs = ((read) => ({ kanto: read.pc, hoenn: read.hoenn }) as Pcs)(await look());
  let [done, refused] = [0, 0];
  for (let turn = 0; turn < 250; turn++) {
    const refs = Object.values(pcs).flatMap((pc) => [...pc.equipe, ...pc.caixas.flatMap((box) => box.pokemon)]).flatMap((entry) => (entry ? [entry.ref] : []));
    const ref = refs[roll(refs.length)]!;
    const save = roll(2) ? "kanto" : "hoenn";
    const para: Place = roll(2) ? { save, party: roll(6) } : { save, box: roll(2), slot: roll(4) };
    const local = applyMove(pcs, ref, para);
    const there = entryAt(pcs, para);
    const reply = await ask({ ref, de: findEntry(pcs, ref)!.save, para, ...(there ? { alvo: there.ref } : {}) } as BoxMove);
    assert.equal("recusa" in local ? local.recusa : undefined, reply.recusa?.replaceAll("**", ""), placeId(para));
    const next = { kanto: reply.pc, hoenn: reply.hoenn } as Pcs;
    assert.deepEqual(shape("recusa" in local ? pcs : local.pcs), shape(next));
    pcs = next;
    if ("recusa" in local) refused++;
    else done++;
  }
  assert.ok(done > 100 && refused > 10, done + " feitas e " + refused + " recusadas");
  assert.deepEqual((await all()).flat().sort((a, b) => a - b), every);
});

test("Pokémon Box: a carta, o último que luta na equipe, quem está na Day-Care, o lugar que mudou e a equipe cheia", async () => {
  const { container, add, look, all, send, ask, change } = await setup();
  const only = await add("kanto", 25);
  await add("kanto", { ...only.data, hp: 0 });
  await add("kanto", { ...only.data, heldItem: "orange-mail" });
  let { pc } = await look();
  assert.match((await send("kanto", pc.equipe[2]!)).recusa!, /segura uma carta/);
  assert.match((await send("kanto", pc.equipe[2]!, { save: "kanto", box: 0, slot: 0 })).recusa!, /segura uma carta/);
  assert.equal((await send("kanto", pc.equipe[2]!, { save: "kanto", party: 1 })).recusa, undefined, "dentro da equipe a carta não atrapalha");
  // sem o da carta, só o primeiro luta
  await change("kanto", { daycare: { pokemonId: pc.equipe[2] && (await inRegion("kanto", () => container.pokemon.party(OWNER)))[1]!.id } as never });
  await inRegion("kanto", () => container.pokemon.setPartyOrder(OWNER, [only.id, only.id + 1]));
  ({ pc } = await look());
  assert.equal(stored(pc).length, 0, "o da Day-Care não aparece no PC");
  assert.match((await send("kanto", pc.equipe[0]!)).recusa!, /sem nenhum Pokémon que lute/);
  assert.match((await send("kanto", { ...pc.equipe[0]!, ref: "zzzz" })).recusa!, /não está mais no seu save/);
  const fainted = await send("kanto", pc.equipe[1]!);
  assert.match(fainted.aviso!, /de Hoenn/);
  const arrived = stored(fainted.hoenn!)[0]!;
  assert.ok(!arrived.ovo && arrived.ps.atual === 0, "a Box não cura");
  assert.match((await send("hoenn", arrived, { save: "kanto", party: 0 })).recusa!, /sem nenhum Pokémon que lute/, "trocar o único que luta por um desmaiado");

  // o lugar que a pessoa viu vazio (ou com outro) mudou no jogo: nada acontece
  const before = await all();
  assert.match((await ask({ ref: arrived.ref, de: "hoenn", para: { save: "kanto", party: 0 } })).recusa!, /mudou no jogo/);
  assert.match((await ask({ ref: arrived.ref, de: "hoenn", para: { save: "hoenn", box: 1, slot: 0 }, alvo: "abc" })).recusa!, /mudou no jogo/);
  assert.match((await ask({ ref: arrived.ref, de: "hoenn", para: { save: "hoenn", box: 14, slot: 0 } })).recusa!, /Escolha o Pokémon de novo/);
  assert.deepEqual(await all(), before);

  for (const species of [1, 4, 7, 10, 13, 16]) await add("kanto", species);
  const full = await look();
  assert.equal(full.pc.equipe.length, 6);
  while ((await all())[1]!.length < 426) await add("hoenn", POOCHYENA);
  const packed = await look();
  assert.equal(stored(packed.hoenn).length, 420);
  assert.match((await send("kanto", packed.pc.equipe[1]!, { save: "hoenn", box: 13, slot: 29 })).aviso!, /trocaram de lugar/, "com o PC cheio ainda dá para trocar");
});

test("Pokémon Box: as caixas mudam a qualquer momento; a equipe não muda numa batalha, viagem, cena, Liga ou torre", async () => {
  const { add, look, send, change } = await setup();
  for (const species of [1, 4, 7, 10, 13, 16, 25, 133]) await add("kanto", species);
  await add("hoenn", TREECKO);
  const cases: [Partial<CampaignState>, RegExp][] = [
    [{ battle: { kind: "wild", early: false } }, /uma batalha em Kanto/],
    [{ journey: { key: "x" } as never }, /uma viagem em Kanto/],
    [{ map: "MAP_POKEMON_LEAGUE_LANCES_ROOM" }, /um desafio em Kanto/],
    [{ map: "MAP_TRAINER_TOWER_3F" }, /um desafio em Kanto/],
  ];
  for (const [part, expected] of cases) {
    await change("kanto", part);
    const { pc } = await look();
    assert.match(pc.equipePresa!, expected);
    assert.match((await send("kanto", pc.equipe[0]!, { save: "kanto", party: 1 })).recusa!, expected);
    assert.match((await send("kanto", stored(pc)[0]!, { save: "kanto", party: 1 })).recusa!, expected);
    const free = await send("kanto", stored(pc)[0]!, { save: "kanto", box: 3, slot: cases.findIndex(([, other]) => other === expected) });
    assert.equal(free.recusa, undefined, "entre as caixas pode");
    await change("kanto", { battle: undefined, journey: undefined, map: "MAP_PALLET_TOWN" });
  }
  await change("kanto", { map: "MAP_TRAINER_TOWER_LOBBY" });
  assert.equal((await look()).pc.equipePresa, undefined);
  // o save de Hoenn não prende o de Kanto
  await change("hoenn", { battle: { kind: "wild", early: false } });
  const { pc } = await look();
  assert.equal((await send("kanto", pc.equipe[0]!, { save: "kanto", party: 1 })).recusa, undefined);
  assert.match((await send("kanto", stored(pc)[0]!, { save: "hoenn", party: 0 })).recusa!, /uma batalha em Hoenn/);
});

test("transferência: quem está num desafio do Battle Frontier fica até o fim dele", async () => {
  const { container, add, look, send, change } = await setup();
  const inside = await add("hoenn", TREECKO);
  await add("hoenn", POOCHYENA);
  const state = (await inRegion("hoenn", () => container.campaigns.get(OWNER)))!.state;
  const frontier = { ...frontierState(state), selected: [inside.id] };
  await change("hoenn", { frontier: { ...frontier, team: [inside.data] } });
  const { hoenn } = await look();
  assert.deepEqual(hoenn.equipe.map((entry) => Boolean(entry.preso)), [true, false]);
  assert.match((await send("hoenn", hoenn.equipe[0]!)).recusa!, /Battle Frontier/);
  await change("hoenn", { frontier });
  assert.match((await send("hoenn", hoenn.equipe[0]!)).aviso!, /de Kanto/);
});

test("transferência: a equipe não muda no meio de uma batalha, viagem, cena ou troca em nenhum dos dois saves, e nada vai para Hoenn de quem não joga lá", async () => {
  const { container, add, look, all, send, change } = await setup();
  await add("kanto", 25);
  await add("kanto", 4);
  const before = await all();
  const { pc } = await look();
  const cases: [Partial<CampaignState>, RegExp][] = [
    [{ battle: { kind: "wild", early: false } }, /uma batalha/],
    [{ journey: { key: "x" } as never }, /uma viagem/],
    [{ script: {} as never }, /uma cena do jogo/],
    [{ link: { members: [OWNER], mode: "trade" } as never }, /Cable Club/],
  ];
  for (const region of ["kanto", "hoenn"] as const) {
    for (const [part, expected] of cases) {
      await change(region, part);
      const { recusa } = (await moveInBox(container, OWNER, "ash", { de: "kanto", ref: pc.equipe[0]!.ref, para: { save: "hoenn", party: 0 } })) as { recusa: string };
      assert.match(recusa, expected);
      assert.match(recusa, region === "kanto" ? /em Kanto/ : /em Hoenn/);
      await change(region, Object.fromEntries(Object.keys(part).map((key) => [key, undefined])));
    }
  }
  await container.rooms!.save("trade", "t1", { sides: [{ userId: OWNER }, { userId: "223456789012345678" }] }, Date.now() + 60_000);
  assert.match((await send("kanto", pc.equipe[0]!)).recusa!, /uma troca/);
  await container.rooms!.delete("trade", "t1");
  // sem o nome da pessoa, o Pokémon iria com o treinador original errado
  await resumeJourneys({ users: { fetch: async () => Promise.reject(new Error("fora do ar")) } } as unknown as Client, container);
  assert.match((await send("kanto", pc.equipe[0]!)).recusa!, /falar com o Discord/);
  assert.deepEqual(await all(), before);
  const closed = { ...container, permissions: { isOwner: () => false } } as unknown as Container;
  assert.match(((await moveInBox(closed, OWNER, "ash", { de: "kanto", ref: pc.equipe[0]!.ref, para: { save: "hoenn", box: 0, slot: 0 } })) as { recusa: string }).recusa, /ainda não abriu/);
  assert.deepEqual(Object.keys(await sitePcs(closed, OWNER, "ash")), ["pc"], "o PC de Hoenn nem é lido");
  assert.ok((await sitePcs(closed, OWNER, "ash")).pc!.equipe.every((entry) => !("preso" in entry)));
  assert.deepEqual(await all(), before);
});

test("transferência: duas ao mesmo tempo não duplicam nem perdem ninguém, com ou sem a vez do jogador", async () => {
  const { container, add, look, all, send } = await setup();
  for (const species of [1, 4, 7, 10, 13, 16, 25, 133]) await add("kanto", species);
  for (const species of [TREECKO, POOCHYENA, 258]) await add("hoenn", species);
  const every = (await all()).flat().sort((a, b) => a - b);
  const check = async () => {
    const ids = (await all()).flat();
    assert.deepEqual([...ids].sort((a, b) => a - b), every);
    const { pc, hoenn } = await look();
    assert.equal(stored(pc).length + pc.equipe.length + stored(hoenn).length + hoenn.equipe.length, every.length, "todos aparecem uma vez nas telas");
  };
  // o mesmo Pokémon duas vezes (dois cliques)
  let { pc, hoenn } = await look();
  const twice = await Promise.all([send("kanto", stored(pc)[0]!), send("kanto", stored(pc)[0]!)]);
  assert.deepEqual(twice.map((reply) => Boolean(reply.aviso)).sort(), [false, true]);
  await check();
  // um de cada lado
  ({ pc, hoenn } = await look());
  const crossed = await Promise.all([send("kanto", pc.equipe[0]!), send("hoenn", hoenn.equipe[0]!)]);
  assert.ok(crossed.filter((reply) => reply.aviso).length >= 1);
  await check();
  // sem a vez do jogador (dois processos): a transação e a linha travada seguram
  ({ pc, hoenn } = await look());
  const ask = (de: RegionId, entry: SitePcEntry) => {
    const save = de === "kanto" ? "hoenn" : "kanto";
    return moveInBox(container, OWNER, "ash", { de, ref: entry.ref, para: firstFree((de === "kanto" ? hoenn : pc) as never, save)! });
  };
  const raw = await Promise.allSettled([ask("kanto", pc.equipe[0]!), ask("kanto", pc.equipe[0]!), ask("kanto", pc.equipe[1]!), ask("hoenn", hoenn.equipe[0]!)]);
  assert.ok(raw.some((result) => result.status === "fulfilled" && "aviso" in result.value));
  await check();
});

test("transferência: se algo falha no meio, nada muda em nenhum dos dois saves", async () => {
  const { container, add, look, all } = await setup();
  for (const species of [25, 4]) await add("kanto", species);
  const before = await all();
  const { pc, hoenn } = await look();
  const { campaigns } = container;
  let saves = 0;
  const broken = Object.assign(Object.create(campaigns), { save: async (...args: Parameters<CampaignRepository["save"]>) => { if (++saves === 2) throw new Error("banco caiu"); return campaigns.save(...args); } });
  await assert.rejects(moveInBox({ ...container, campaigns: broken } as Container, OWNER, "ash", { de: "kanto", ref: pc.equipe[0]!.ref, para: { save: "hoenn", box: 0, slot: 0 } }), /banco caiu/);
  assert.equal(saves, 2);
  assert.deepEqual(await all(), before);
  const after = await look();
  assert.deepEqual([after.pc, after.hoenn], [pc, hoenn]);
});

test("transferência: a forma do Deoxys é a do jogo em que ele está", async () => {
  const { add, look, mons, send } = await setup();
  await add("kanto", 25);
  const deoxys = await add("kanto", DEOXYS);
  assert.equal(deoxys.data.form, "attack");
  const { pc } = await look();
  const sent = await send("kanto", pc.equipe[1]!);
  const [there] = await mons("hoenn");
  assert.notEqual(there!.data.form, "attack");
  await send("hoenn", stored(sent.hoenn!)[0]!);
  const back = (await mons("kanto")).find((owned) => owned.id === deoxys.id)!;
  assert.equal(back.data.form, "attack");
});
