import assert from "node:assert/strict";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { pokemon as pokemonTable } from "../../db/schema.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg } from "../../domain/pokemon/egg.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { siteJourney } from "../campaign/journeyService.js";
import { movePc } from "../campaign/pcMoves.js";
import { openSession, pcStorage, type Session } from "../campaign/service.js";
import type { CampaignState } from "../campaign/state.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { closeRoom, restoreRooms, activeRoomOf } from "../minigames/MinigameService.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { pcRef, type PcSpot } from "../trainers/pcSlots.js";
import { PC_BOX_SIZE } from "../trainers/storage.js";
import { TrainerService } from "../trainers/TrainerService.js";
import type { SitePc } from "./pc.js";
import { PC_CHANGED } from "./pcWrite.js";
import type { SiteRequest, SiteResult } from "./SiteRequests.js";

const data = await GameData.load();
const translations = await Translations.load();
const sprites = await SpriteRepository.load();
const USER = "123456789012345678";

async function setup() {
  const db = await openDatabase("file::memory:");
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const rooms = new RoomRepository(db);
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, rooms, battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register(USER, { trainerId: 1, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const session = (await openSession(container, USER, "Leaf", null)) as Session;
  await container.campaigns.save(USER, session.state);
  const otId = game.otId(session.trainer);
  let seed = 1;
  const mon = (species = 16, level = 10) => createPokemon(data, { species, level, versionGroup: "firered-leafgreen", otId, shiny: false, heldItem: null }, seededRng(seed++));
  const add = async (species = 16) => (await game.addPokemon(USER, mon(species), null)).owned;
  const addEgg = async () => (await game.addPokemon(USER, createGiftEgg(data, 175, otId, seededRng(seed++)), null)).owned;
  /** O estado salvo no banco (o que o bot e o site leem a cada pedido). */
  const saved = async () => (await container.campaigns.get(USER))!.state;
  /** Muda o estado salvo, como uma tela do Discord faz (abre, mexe, salva). */
  const botState = async (change: (state: CampaignState) => void | Promise<void>) => {
    const state = await saved();
    await change(state);
    await pcStorage(container, USER, state);
    await container.campaigns.save(USER, state);
  };
  /** O PC de agora (a versão, as vagas e a equipe) e a conferência: cada Pokémon do banco está em um lugar só, e nenhum some. */
  const check = async (pc?: SitePc) => {
    const state = await saved();
    const { party, layout, version } = await pcStorage(container, USER, state);
    const all = (await pokemon.page(USER, 0, 5000)).items.map((owned) => owned.id).sort((a, b) => a - b);
    const away = state.daycare?.pokemonId ? [state.daycare.pokemonId] : [];
    const shown = [...party.map((owned) => owned.id), ...layout.slots.flatMap((owned) => (owned ? [owned.id] : [])), ...layout.overflow.map((owned) => owned.id), ...away];
    assert.equal(new Set(shown).size, shown.length, "ninguém aparece duas vezes");
    assert.deepEqual([...shown].sort((a, b) => a - b), all, "ninguém some");
    if (pc) {
      // o que o site recebe: as mesmas pessoas, nos mesmos lugares
      const refs = [...pc.equipe, ...pc.caixas.flatMap((box) => box.pokemon), ...(pc.semVaga ?? [])].flatMap((entry) => (entry ? [entry.ref] : []));
      const expected = [...party, ...layout.slots.filter((owned) => owned !== null), ...layout.overflow].map((owned) => pcRef(USER, owned!.id));
      assert.deepEqual(refs.sort(), expected.sort(), "a página mostra todo mundo uma vez");
      assert.equal(pc.versao, version);
    }
    return { state, party, layout, version, refAt: (spot: PcSpot) => {
      const owned = "party" in spot ? party[spot.party] : layout.slots[spot.box * PC_BOX_SIZE + spot.slot];
      return owned ? pcRef(USER, owned.id) : undefined;
    } };
  };
  let ids = 0;
  const ask = (fields: Partial<SiteRequest>) => siteJourney(container, { id: "w" + ids++, userId: USER, acao: "pcmover", at: Date.now(), ...fields } as SiteRequest) as Promise<Omit<SiteResult, "id" | "userId">>;
  /** Mover pelo site, com a versão de agora (ou a que vier) e o Pokémon que está em "de". */
  const move = async (de: PcSpot, para: PcSpot, versao?: string) => {
    const now = await check();
    return ask({ acao: "pcmover", versao: versao ?? now.version, de, para, ref: now.refAt(de) ?? "zz" });
  };
  return { db, container, session, game, pokemon, rooms, mon, add, addEgg, saved, botState, check, ask, move };
}

test("Pokémon Box: mover pelo site entre vagas, caixas e a equipe, dar nome e trocar o papel de parede; a resposta é o PC salvo", async () => {
  const { container, add, saved, check, ask, move, pokemon } = await setup();
  const lead = await add(4);
  const boxed = [await add(16), await add(19), await add(10)];
  for (const owned of boxed) await pokemon.setPartySlot(owned.id, null);
  // o save de antes (sem as vagas): a página abre igual ao Discord e a lista fica salva
  assert.equal((await saved()).pcSlots, undefined);
  const first = await siteJourney(container, { id: "r", userId: USER, acao: "pc", at: Date.now() });
  await check(first.pc);
  assert.deepEqual(first.pc!.caixas[0]!.pokemon.slice(0, 4).map((entry) => entry?.ref ?? null), [...boxed.map((owned) => pcRef(USER, owned.id)), null]);
  assert.deepEqual((await saved()).pcSlots, boxed.map((owned) => owned.id), "a migração ficou salva, na ordem de antes");

  // caixa para outra caixa
  let reply = await move({ box: 0, slot: 1 }, { box: 3, slot: 29 });
  assert.equal(reply.erro, undefined);
  assert.match(reply.aviso!, /foi para CAIXA 4, vaga 30/);
  await check(reply.pc);
  assert.equal(reply.pc!.caixas[3]!.pokemon[29]!.ref, pcRef(USER, boxed[1]!.id));
  assert.equal(reply.pc!.caixas[0]!.pokemon[1], null, "o buraco fica");
  // trocar de lugar
  reply = await move({ box: 0, slot: 0 }, { box: 3, slot: 29 });
  assert.match(reply.aviso!, /trocaram de lugar/);
  assert.deepEqual([reply.pc!.caixas[0]!.pokemon[0]!.ref, reply.pc!.caixas[3]!.pokemon[29]!.ref], [pcRef(USER, boxed[1]!.id), pcRef(USER, boxed[0]!.id)]);
  // da caixa para a equipe e de volta
  reply = await move({ box: 0, slot: 2 }, { party: 1 });
  assert.match(reply.aviso!, /entrou na equipe/);
  assert.equal(reply.pc!.equipe.length, 2);
  reply = await move({ party: 0 }, { box: 0, slot: 5 });
  assert.match(reply.aviso!, /guardado em CAIXA 1, vaga 6/);
  assert.deepEqual(reply.pc!.equipe.map((entry) => entry.ref), [pcRef(USER, boxed[2]!.id)]);
  await check(reply.pc);
  // a regra do jogo: o único da equipe não vai para a caixa
  reply = await move({ party: 0 }, { box: 0, slot: 7 });
  assert.match(reply.erro!, /sem nenhum Pokémon que lute/);
  // a carta não vai para a caixa (trocando o da equipe, que segura uma, pelo da vaga 6)
  await pokemon.update(boxed[2]!.id, { heldItem: "orange-mail" });
  reply = await move({ box: 0, slot: 5 }, { party: 0 });
  assert.match(reply.erro!, /carta/i);
  await pokemon.update(boxed[2]!.id, { heldItem: null });
  assert.equal((await move({ box: 0, slot: 5 }, { party: 0 })).erro, undefined, "sem a carta, a troca passa");
  assert.equal((await check()).refAt({ party: 0 }), pcRef(USER, lead.id));

  // nome e papel de parede (o nome passa pelos símbolos do jogo e o tamanho da caixa)
  let now = await check();
  reply = await ask({ acao: "pcnome", versao: now.version, caixa: 2, nome: "Fogo da Leaf" });
  assert.equal(reply.aviso, "A caixa 3 agora se chama Fogo da.");
  assert.equal(reply.pc!.caixas[2]!.nome, "Fogo da");
  now = await check();
  reply = await ask({ acao: "pcpapel", versao: now.version, caixa: 2, papel: 9 });
  assert.equal(reply.aviso, "Papel de parede de Fogo da: Fundo do mar.");
  assert.equal(reply.pc!.caixas[2]!.papel, 9);
  assert.deepEqual((await saved()).pcBoxes, { 2: { name: "Fogo da", wallpaper: 9 } });
  // a versão mudou com o nome: o pedido com a de antes é recusado, e a resposta traz o PC de agora
  reply = await ask({ acao: "pcpapel", versao: now.version, caixa: 2, papel: 1 });
  assert.equal(reply.erro, PC_CHANGED);
  assert.equal(reply.pc!.caixas[2]!.papel, 9);
});

test("Pokémon Box: versão velha recusada, dois pedidos ao mesmo tempo (um passa, o outro é recusado) e o Pokémon trocado por outro", async () => {
  const { add, check, move, ask, pokemon, botState, game } = await setup();
  await add(4);
  const boxed = [await add(16), await add(19)];
  for (const owned of boxed) await pokemon.setPartySlot(owned.id, null);
  await botState(() => undefined);
  const seen = (await check()).version;
  // no Discord, alguém mexe no PC depois de a página abrir: a escrita com a versão de antes não passa
  assert.equal(await game.withdraw(USER, (await pokemon.findById(boxed[1]!.id))!), "added");
  let reply = await move({ box: 0, slot: 0 }, { box: 1, slot: 0 }, seen);
  assert.equal(reply.erro, PC_CHANGED);
  assert.equal(reply.pc!.caixas[0]!.pokemon[1], null, "a resposta mostra o PC de agora");
  await check(reply.pc);
  // duas abas, o mesmo PC, dois pedidos juntos: o bot faz um por vez, e o segundo já vê a versão nova
  const now = (await check()).version;
  const [a, b] = await Promise.all([move({ box: 0, slot: 0 }, { box: 1, slot: 0 }, now), move({ box: 0, slot: 0 }, { box: 2, slot: 0 }, now)]);
  assert.deepEqual([a.aviso !== undefined, b.erro], [true, PC_CHANGED]);
  const after = await check(b.pc);
  assert.equal(after.refAt({ box: 1, slot: 0 }), pcRef(USER, boxed[0]!.id));
  assert.equal(after.refAt({ box: 2, slot: 0 }), undefined);
  // o Pokémon que veio no pedido não é o daquela vaga (mesma versão, ref de outro): recusado, nada muda
  const fresh = await check();
  reply = await ask({ acao: "pcmover", versao: fresh.version, de: { box: 1, slot: 0 }, para: { box: 4, slot: 0 }, ref: fresh.refAt({ party: 0 })! });
  assert.equal(reply.erro, PC_CHANGED);
  assert.equal((await check()).version, fresh.version);
  // um pedido vazio de vaga vazia
  reply = await move({ box: 9, slot: 9 }, { box: 4, slot: 0 });
  assert.match(reply.erro!, /PC mudou|Não há Pokémon/);
});

test("Pokémon Box: o bot recusa com frase clara durante batalha, troca, minijogo, script, PC aberto no Discord, viagem e com o Pokémon na Day-Care", async () => {
  const { container, add, check, move, ask, pokemon, botState, rooms } = await setup();
  await add(4);
  const boxed = [await add(16), await add(19)];
  for (const owned of boxed) await pokemon.setPartySlot(owned.id, null);
  await botState(() => undefined);
  const before = (await check()).version;
  const refused = async (pattern: RegExp, spot: PcSpot = { box: 1, slot: 0 }) => {
    const reply = await move({ box: 0, slot: 0 }, spot);
    assert.match(reply.erro ?? "", pattern);
    assert.equal((await check()).version, before, "nada mudou");
  };
  // batalha (no banco ou no save)
  const battles = container.battles;
  (container as { battles: unknown }).battles = { ...battles, get: async () => ({ id: 1 }) };
  await refused(/numa batalha agora/);
  (container as { battles: unknown }).battles = battles;
  await botState((state) => void (state.battle = { kind: "wild", early: false }));
  await refused(/numa batalha agora/);
  await botState((state) => void delete state.battle);
  // troca com outro jogador aberta (a sala fica no banco)
  await rooms.save("trade", "t1", { id: "t1", sides: [{ userId: "999999999999" }, { userId: USER }], expiresAt: Date.now() + 60_000 }, Date.now() + 60_000);
  await refused(/numa troca agora/);
  await rooms.delete("trade", "t1");
  // sala de minijogo
  await rooms.save("minigame", "m1", { id: "m1", kind: "berry-crush", guildId: "g", channelId: "c", players: [{ userId: USER, ready: false }], status: "lobby", createdAt: Date.now() }, Date.now() + 60_000);
  const [room] = await restoreRooms(container);
  assert.ok(activeRoomOf(USER));
  await refused(/sala de minijogo/);
  closeRoom(room!, "fim");
  await rooms.delete("minigame", "m1");
  // o PC aberto no Discord, e qualquer outro script
  await botState((state) => void (state.script = { pause: { kind: "pc" } } as never));
  await refused(/PC está aberto no Discord/);
  await botState((state) => void (state.script = { label: "x" } as never));
  await refused(/Termine o que está acontecendo/);
  await botState((state) => void delete state.script);
  // viajando: a equipe não muda (entre caixas pode)
  await botState((state) => void (state.journey = { key: "h:x", label: "Pewter City", until: Date.now() + 60_000 } as never));
  await refused(/viajando/, { party: 1 });
  assert.equal((await move({ box: 0, slot: 0 }, { box: 1, slot: 0 })).erro, undefined);
  await botState((state) => void delete state.journey);
  // o Pokémon foi para a Day-Care depois de a página abrir
  const now = await check();
  const ref = now.refAt({ box: 0, slot: 1 })!;
  await botState((state) => void (state.daycare = { pokemonId: boxed[1]!.id, steps: 0 }));
  const reply = await ask({ acao: "pcmover", versao: now.version, de: { box: 0, slot: 1 }, para: { box: 2, slot: 0 }, ref });
  assert.match(reply.erro!, /está na Day-Care/);
  await check(reply.pc);
  // sem jogo
  const none = await siteJourney(container, { id: "x", userId: "223456789012345678", acao: "pcmover", versao: "a", de: { box: 0, slot: 0 }, para: { box: 0, slot: 1 }, ref: "a", at: Date.now() });
  assert.match(none.erro!, /ainda não começou/);
});

test("Pokémon Box (propriedade): milhares de operações do bot e do site misturadas, e a cada passo o conjunto de Pokémon é o mesmo do banco", async () => {
  const { container, db, game, pokemon, add, addEgg, saved, botState, check, ask, move } = await setup();
  await game.register("u2", { trainerId: 3, secretId: 4 }, { gender: "male", clockOffset: 0 });
  for (let index = 0; index < 6; index++) await add(1 + index);
  for (let index = 0; index < 24; index++) await add(16 + (index % 5));
  await botState(() => undefined);
  let seedState = 2026;
  const rng = () => {
    seedState = (seedState + 0x6d2b79f5) | 0;
    let value = Math.imul(seedState ^ (seedState >>> 15), 1 | seedState);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(list: readonly T[]): T | undefined => (list.length ? list[Math.floor(rng() * list.length)] : undefined);
  const spot = (party: number): PcSpot => (rng() < 0.2 ? { party: Math.floor(rng() * Math.max(1, Math.min(6, party + 1))) } : { box: Math.floor(rng() * 3), slot: Math.floor(rng() * PC_BOX_SIZE) });
  const counts: Record<string, number> = {};
  let stale = (await check()).version;
  const STEPS = 2000;
  for (let step = 0; step < STEPS; step++) {
    const now = await check();
    const boxed = now.layout.slots.filter((owned) => owned !== null);
    const roll = rng();
    let kind: string;
    if (roll < 0.35) {
      kind = "site-mover";
      const from = spot(now.party.length);
      const reply = await move(from, spot(now.party.length), rng() < 0.1 ? stale : undefined);
      if (reply.pc) await check(reply.pc);
      if (reply.aviso) kind += "-ok";
    } else if (roll < 0.42) {
      kind = "site-caixa";
      const reply = await ask(rng() < 0.5 ? { acao: "pcnome", versao: now.version, caixa: Math.floor(rng() * 14), nome: pick(["", "FOGO", "ÁGUA", "Caixa 3", "Ó"])! } : { acao: "pcpapel", versao: now.version, caixa: Math.floor(rng() * 14), papel: Math.floor(rng() * 16) });
      assert.equal(reply.erro, undefined);
      await check(reply.pc);
    } else if (roll < 0.5) {
      kind = "discord-mover";
      await botState(async (state) => void (await movePc(container, USER, state, spot(now.party.length), spot(now.party.length))));
    } else if (roll < 0.6) {
      kind = "captura";
      if (!(await game.storageFull(USER))) await (rng() < 0.2 ? addEgg() : add(10 + Math.floor(rng() * 20)));
    } else if (roll < 0.67) {
      kind = "guardar";
      const owned = pick(now.party.slice(1));
      if (owned) await game.deposit(USER, owned);
    } else if (roll < 0.74) {
      kind = "retirar";
      const owned = pick(boxed);
      if (owned && now.party.length < 6) await game.withdraw(USER, owned);
    } else if (roll < 0.8) {
      kind = "day-care";
      await botState(async (state) => {
        if (state.daycare?.pokemonId) {
          // devolve pela equipe ou (equipe cheia) ele volta sem vaga e ganha a primeira livre
          const back = state.daycare.pokemonId;
          delete state.daycare;
          if ((await game.party(USER)).length < 6) await pokemon.setPartySlot(back, (await game.party(USER)).length);
        } else {
          const owned = pick(boxed);
          if (owned) state.daycare = { pokemonId: owned.id, steps: 0 };
        }
      });
    } else if (roll < 0.85) {
      kind = "troca";
      const mine = pick(now.party);
      const theirs = (await game.addPokemon("u2", createPokemon(data, { species: 25, level: 5, versionGroup: "firered-leafgreen", otId: 9, shiny: false, heldItem: null }, seededRng(step)), null)).owned;
      if (mine && now.party.length > 1) await pokemon.trade({ id: mine.id, ownerId: USER, newIndex: 10_000 + step, data: mine.data }, { id: theirs.id, ownerId: "u2", newIndex: 20_000 + step, data: theirs.data });
    } else if (roll < 0.9) {
      kind = "soltar";
      const owned = pick(boxed);
      if (owned) await db.delete(pokemonTable).where(eq(pokemonTable.id, owned.id));
    } else if (roll < 0.95) {
      kind = "chocar";
      const eggs = (await pokemon.page(USER, 0, 5000)).items.filter((owned) => owned.data.isEgg);
      const egg = pick(eggs);
      if (egg) await pokemon.update(egg.id, { isEgg: false });
    } else {
      kind = "evoluir";
      const owned = pick(now.party);
      if (owned) await pokemon.update(owned.id, { species: owned.data.species === 16 ? 17 : owned.data.species });
    }
    counts[kind] = (counts[kind] ?? 0) + 1;
    if (rng() < 0.3) stale = now.version;
  }
  await check((await siteJourney(container, { id: "fim", userId: USER, acao: "pc", at: Date.now() })).pc);
  assert.ok((counts["site-mover-ok"] ?? 0) > 100, JSON.stringify(counts));
  void saved;
});
