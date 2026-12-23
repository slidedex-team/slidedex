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
import type { SiteRequest } from "./SiteRequests.js";
import { transferPokemon } from "./transfer.js";

const data = await GameData.load();
const text = await Translations.load();
const sprites = await SpriteRepository.load();
const OWNER = "123456789012345678";
const NATIONAL = "FLAG_SYS_NATIONAL_DEX";
const TREECKO = 252, POOCHYENA = 261, DEOXYS = 386;

const client = { users: { fetch: async () => ({ username: "ash" }) } } as unknown as Client;

async function setup(flags: Partial<Record<RegionId, string[]>> = {}) {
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
    await change(region, { flags: flags[region] ?? [] });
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
  const send = (de: RegionId, from: SitePc, entry: SitePcEntry) => siteJourney(container, { id: "a", userId: OWNER, acao: "transferir", ref: entry.ref, de, versao: from.versao, at: Date.now() } as SiteRequest);
  return { container, change, add, look, mons, all, send };
}
const stored = (pc: SitePc) => pc.caixas.flatMap((box) => box.pokemon).filter((entry) => entry !== null);

test("transferência: da caixa e da equipe de Kanto para o PC de Hoenn e de volta, com o treinador original, o item, as fitas e a Pokédex", async () => {
  const { container, add, look, mons, all, send } = await setup({ kanto: [NATIONAL], hoenn: [NATIONAL] });
  const party: OwnedPokemon[] = [];
  for (const species of [1, 4, 7, 10, 13, 16]) party.push(await add("kanto", species));
  const pikachu = await add("kanto", { ...createPokemon(data, { species: 25, level: 30, versionGroup: "firered-leafgreen", otId: party[0]!.data.otId, shiny: true, heldItem: "light-ball" }, seededRng(5)), nickname: "Faísca" });
  await add("hoenn", TREECKO);
  const before = await look();
  assert.deepEqual([before.pc.equipe.length, stored(before.pc).length, before.hoenn.equipe.length, stored(before.hoenn).length], [6, 1, 1, 0]);
  assert.match(before.hoenn.amigos!, /^\d+-\d+-[0-9a-f]{6}-[0-9a-f]{6}$/);
  assert.equal(before.pc.amigos, undefined);
  assert.deepEqual([parsePc(JSON.parse(JSON.stringify(before.pc))), parsePc(JSON.parse(JSON.stringify(before.hoenn)))], [before.pc, before.hoenn], "a conferência do site deixa passar os dois inteiros");

  const sent = await send("kanto", before.pc, stored(before.pc)[0]!);
  assert.equal(sent.recusa, undefined);
  assert.match(sent.aviso!, /Faísca.* foi para Hoenn: está na /);
  assert.deepEqual([stored(sent.pc!).length, stored(sent.hoenn!).length], [0, 1]);
  const there = stored(sent.hoenn!)[0]!;
  assert.ok(!there.ovo);
  assert.deepEqual([there.nome, there.especie, there.shiny, there.item?.slug, there.ot.nome, there.ot.genero, there.nivel], ["Faísca", "pikachu", true, "light-ball", "ash", "male", 30]);
  const moved = (await mons("hoenn")).find((owned) => owned.id === pikachu.id)!;
  assert.deepEqual(moved.data, { ...pikachu.data, otName: "ash", otGender: "male" }, "é o mesmo Pokémon");
  assert.ok((await inRegion("hoenn", () => container.pokedex!.get(OWNER))).caught.has(25), "entrou na Pokédex de Hoenn");

  // o segundo da equipe de Kanto: os outros sobem uma vaga
  const again = await send("kanto", sent.pc!, sent.pc!.equipe[1]!);
  assert.match(again.aviso!, /foi para Hoenn/);
  const left = await inRegion("kanto", () => container.pokemon.party(OWNER));
  assert.deepEqual(left.map((owned) => [owned.id, owned.partySlot]), [0, 2, 3, 4, 5].map((slot, index) => [party[slot]!.id, index]));

  // e a volta
  const back = await send("hoenn", again.hoenn!, stored(again.hoenn!).find((entry) => entry.nome === "Faísca")!);
  assert.match(back.aviso!, /foi para Kanto/);
  const home = stored(back.pc!)[0]!;
  assert.ok(!home.ovo && home.ot.nome === "ash");
  const ids = await all();
  assert.deepEqual([ids[0]!.length, ids[1]!.length], [6, 2]);
  assert.equal(new Set(ids.flat()).size, 8);
});

test("transferência: sem a National Dex no destino só entra quem está na Pokédex de lá, e nenhum Ovo, nos dois sentidos", async () => {
  const { add, look, all, send, change } = await setup();
  for (const species of [25, 1]) await add("kanto", species);
  const egg = createGiftEgg(data, 175, 1, seededRng(3));
  await add("kanto", egg);
  for (const species of [TREECKO, POOCHYENA, 25]) await add("hoenn", species);
  const before = await all();
  const { pc, hoenn } = await look();
  assert.deepEqual(pc.equipe.map((entry) => entry.preso), [undefined, "Ele não está na Pokédex de Hoenn: só entra quando o seu save de lá tiver a National Dex.", "Um Ovo só entra em Hoenn quando o seu save de lá tiver a National Dex."]);
  assert.deepEqual(hoenn.equipe.map((entry) => Boolean(entry.preso)), [true, true, false]);
  assert.match((await send("kanto", pc, pc.equipe[1]!)).recusa!, /Pokédex de Hoenn/);
  assert.match((await send("kanto", pc, pc.equipe[2]!)).recusa!, /Um Ovo/);
  assert.match((await send("hoenn", hoenn, hoenn.equipe[0]!)).recusa!, /Pokédex de Kanto/);
  assert.deepEqual(await all(), before, "ninguém saiu do lugar");
  await change("kanto", { flags: [NATIONAL] });
  await change("hoenn", { flags: [NATIONAL] });
  const open = await look();
  assert.ok([...open.pc.equipe, ...open.hoenn.equipe].every((entry) => !entry.preso));
  assert.match((await send("kanto", open.pc, open.pc.equipe[2]!)).aviso!, /^O Ovo foi para Hoenn/);
  assert.match((await send("hoenn", open.hoenn, open.hoenn.equipe[0]!)).recusa!, /mudou depois que a página abriu/, "o PC de Hoenn ganhou o Ovo");
  assert.match((await send("hoenn", (await look()).hoenn, open.hoenn.equipe[0]!)).aviso!, /foi para Kanto/);
});

test("transferência: a carta, o último que luta na equipe, quem está na Day-Care e o PC cheio", async () => {
  const { container, add, look, all, send, change } = await setup({ hoenn: [NATIONAL] });
  const only = await add("kanto", 25);
  await add("kanto", { ...only.data, hp: 0 });
  await add("kanto", { ...only.data, heldItem: "orange-mail" });
  let { pc } = await look();
  assert.deepEqual(pc.equipe.map((entry) => entry.preso), [undefined, undefined, "Ele segura uma carta. Retire a carta antes."]);
  assert.match((await send("kanto", pc, pc.equipe[2]!)).recusa!, /carta/);
  // sem o da carta, só o primeiro luta
  const [, , mail] = await inRegion("kanto", () => container.pokemon.party(OWNER));
  await change("kanto", { daycare: { pokemonId: mail!.id } as never });
  await inRegion("kanto", () => container.pokemon.setPartyOrder(OWNER, [only.id, only.id + 1]));
  ({ pc } = await look());
  assert.equal(stored(pc).length, 0, "o da Day-Care não aparece no PC");
  assert.match((await send("kanto", pc, pc.equipe[0]!)).recusa!, /não sobra nenhum Pokémon/);
  assert.match((await send("kanto", pc, { ...pc.equipe[0]!, ref: "zzzz" })).recusa!, /não está mais no seu PC/);
  const fainted = await send("kanto", pc, pc.equipe[1]!);
  assert.match(fainted.aviso!, /foi para Hoenn/);
  const arrived = stored(fainted.hoenn!)[0]!;
  assert.ok(!arrived.ovo && arrived.ps.atual === arrived.ps.max, "a caixa enche o HP");

  await add("kanto", 25);
  while ((await all())[1]!.length < 426) await add("hoenn", POOCHYENA);
  const full = await look();
  assert.equal(stored(full.hoenn).length, 420);
  assert.equal(full.pc.equipe[0]!.preso, "O PC de Hoenn está cheio.");
  const count = (await all()).flat().length;
  assert.match((await send("kanto", full.pc, full.pc.equipe[0]!)).recusa!, /está cheio/);
  assert.equal((await all()).flat().length, count);
});

test("transferência: quem está num desafio do Battle Frontier fica até o fim dele", async () => {
  const { container, add, look, send, change } = await setup({ kanto: [NATIONAL], hoenn: [NATIONAL] });
  const inside = await add("hoenn", TREECKO);
  await add("hoenn", POOCHYENA);
  const state = (await inRegion("hoenn", () => container.campaigns.get(OWNER)))!.state;
  const frontier = { ...frontierState(state), selected: [inside.id] };
  await change("hoenn", { frontier: { ...frontier, team: [inside.data] } });
  const { hoenn } = await look();
  assert.deepEqual(hoenn.equipe.map((entry) => Boolean(entry.preso)), [true, false]);
  assert.match((await send("hoenn", hoenn, hoenn.equipe[0]!)).recusa!, /Battle Frontier/);
  await change("hoenn", { frontier });
  assert.match((await send("hoenn", hoenn, hoenn.equipe[0]!)).aviso!, /foi para Kanto/);
});

test("transferência: não sai no meio de uma batalha, viagem, cena ou troca em nenhum dos dois saves, nem para quem não joga em Hoenn", async () => {
  const { container, add, look, all, send, change } = await setup({ hoenn: [NATIONAL] });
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
      const { recusa } = await transferPokemon(container, OWNER, "ash", { de: "kanto", ref: pc.equipe[0]!.ref, versao: pc.versao! }) as { recusa: string };
      assert.match(recusa, expected);
      assert.match(recusa, region === "kanto" ? /em Kanto/ : /em Hoenn/);
      await change(region, Object.fromEntries(Object.keys(part).map((key) => [key, undefined])));
    }
  }
  await container.rooms!.save("trade", "t1", { sides: [{ userId: OWNER }, { userId: "223456789012345678" }] }, Date.now() + 60_000);
  assert.match((await send("kanto", pc, pc.equipe[0]!)).recusa!, /uma troca/);
  await container.rooms!.delete("trade", "t1");
  // sem o nome da pessoa, o Pokémon iria com o treinador original errado
  await resumeJourneys({ users: { fetch: async () => Promise.reject(new Error("fora do ar")) } } as unknown as Client, container);
  assert.match((await send("kanto", pc, pc.equipe[0]!)).recusa!, /falar com o Discord/);
  assert.deepEqual(await all(), before);
  const closed = { ...container, permissions: { isOwner: () => false } } as unknown as Container;
  assert.match(((await transferPokemon(closed, OWNER, "ash", { de: "kanto", ref: pc.equipe[0]!.ref, versao: pc.versao! })) as { recusa: string }).recusa, /ainda não abriu/);
  assert.deepEqual(Object.keys(await sitePcs(closed, OWNER, "ash")), ["pc"], "o PC de Hoenn nem é lido");
  assert.ok((await sitePcs(closed, OWNER, "ash")).pc!.equipe.every((entry) => !("preso" in entry)));
  assert.deepEqual(await all(), before);
});

test("transferência: duas ao mesmo tempo não duplicam nem perdem ninguém, com ou sem a vez do jogador", async () => {
  const { container, add, look, all, send } = await setup({ kanto: [NATIONAL], hoenn: [NATIONAL] });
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
  const twice = await Promise.all([send("kanto", pc, stored(pc)[0]!), send("kanto", pc, stored(pc)[0]!)]);
  assert.deepEqual(twice.map((reply) => Boolean(reply.aviso)).sort(), [false, true]);
  await check();
  // um de cada lado
  ({ pc, hoenn } = await look());
  const crossed = await Promise.all([send("kanto", pc, pc.equipe[0]!), send("hoenn", hoenn, hoenn.equipe[0]!)]);
  assert.ok(crossed.filter((reply) => reply.aviso).length >= 1);
  await check();
  // sem a vez do jogador (dois processos): a transação e a linha travada seguram
  ({ pc, hoenn } = await look());
  const ask = (de: RegionId, from: SitePc, entry: SitePcEntry) => transferPokemon(container, OWNER, "ash", { de, ref: entry.ref, versao: from.versao! });
  const raw = await Promise.allSettled([ask("kanto", pc, pc.equipe[0]!), ask("kanto", pc, pc.equipe[0]!), ask("kanto", pc, pc.equipe[1]!), ask("hoenn", hoenn, hoenn.equipe[0]!)]);
  assert.ok(raw.some((result) => result.status === "fulfilled" && "aviso" in result.value));
  await check();
});

test("transferência: se algo falha no meio, nada muda em nenhum dos dois saves", async () => {
  const { container, add, look, all } = await setup({ hoenn: [NATIONAL] });
  for (const species of [25, 4]) await add("kanto", species);
  const before = await all();
  const { pc, hoenn } = await look();
  const { campaigns } = container;
  let saves = 0;
  const broken = Object.assign(Object.create(campaigns), { save: async (...args: Parameters<CampaignRepository["save"]>) => { if (++saves === 2) throw new Error("banco caiu"); return campaigns.save(...args); } });
  await assert.rejects(transferPokemon({ ...container, campaigns: broken } as Container, OWNER, "ash", { de: "kanto", ref: pc.equipe[0]!.ref, versao: pc.versao! }), /banco caiu/);
  assert.equal(saves, 2);
  assert.deepEqual(await all(), before);
  const after = await look();
  assert.deepEqual([after.pc, after.hoenn], [pc, hoenn]);
});

test("transferência: a forma do Deoxys é a do jogo em que ele está", async () => {
  const { add, look, mons, send } = await setup({ kanto: [NATIONAL], hoenn: [NATIONAL] });
  await add("kanto", 25);
  const deoxys = await add("kanto", DEOXYS);
  assert.equal(deoxys.data.form, "attack");
  const { pc } = await look();
  const sent = await send("kanto", pc, pc.equipe[1]!);
  const [there] = await mons("hoenn");
  assert.notEqual(there!.data.form, "attack");
  await send("hoenn", sent.hoenn!, stored(sent.hoenn!)[0]!);
  const back = (await mons("kanto")).find((owned) => owned.id === deoxys.id)!;
  assert.equal(back.data.form, "attack");
});
