import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { createPokemon } from "../../domain/pokemon/create.js";
import { createGiftEgg } from "../../domain/pokemon/egg.js";
import { seededRng } from "../../domain/pokemon/rng.js";
import { siteJourney } from "./journeyService.js";
import { movePc, pcNeighbors, releaseBlock, releaseFromPc } from "./pcMoves.js";
import { openSession, pcStorage, setPcBox, type Session } from "./service.js";
import type { CampaignState } from "./state.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { pcRef, type PcSpot } from "../trainers/pcSlots.js";
import { PC_BOX_SIZE } from "../trainers/storage.js";
import { TrainerService } from "../trainers/TrainerService.js";
import type { SitePc } from "../site/pc.js";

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
  const container = { gameData: data, text: translations, sprites, trainers, pokemon, bag, game, rooms, teamBattles: new TeamBattleRepository(db), battles: new BattleRepository(db), campaigns: new CampaignRepository(db), emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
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
  /** O PC de agora (as vagas e a equipe) e a conferência: cada Pokémon do banco está em um lugar só, e nenhum some. */
  const check = async (pc?: SitePc) => {
    const state = await saved();
    const { party, layout } = await pcStorage(container, USER, state);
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
    }
    return { state, party, layout, refAt: (spot: PcSpot) => {
      const owned = "party" in spot ? party[spot.party] : layout.slots[spot.box * PC_BOX_SIZE + spot.slot];
      return owned ? pcRef(USER, owned.id) : undefined;
    } };
  };
  return { container, session, game, pokemon, mon, add, addEgg, botState, check };
}

test("RELEASE: o Pokémon sai do PC ou da equipe de vez; o último que luta, o ovo e quem segura uma carta não saem", async () => {
  const { container, add, addEgg, pokemon, botState, check } = await setup();
  const lead = await add(4);
  const second = await add(16);
  const boxed = await add(19);
  await pokemon.setPartySlot(boxed.id, null);
  await botState(() => undefined);
  const release = async (id: number) => {
    let result!: Awaited<ReturnType<typeof releaseFromPc>>;
    await botState(async (state) => void (result = await releaseFromPc(container, USER, state, id)));
    await check();
    return result;
  };
  assert.match(((await release(boxed.id)) as { notice: string }).notice, /Rattata\*\* foi solto\. Tchau/);
  assert.equal(await pokemon.findById(boxed.id), undefined);
  assert.deepEqual(await release(boxed.id), { error: "Esse Pokémon não está mais no PC." }, "o segundo clique não solta outro");
  // da equipe: quem fica fecha o buraco
  assert.equal(((await release(lead.id)) as { released: boolean }).released, true);
  assert.deepEqual((await check()).party.map((owned) => [owned.id, owned.partySlot]), [[second.id, 0]]);
  assert.deepEqual(await release(second.id), { error: "É o seu último Pokémon!" });
  await addEgg();
  assert.deepEqual(await release(second.id), { error: "É o seu último Pokémon!" }, "o ovo não conta");
  const egg = (await check()).party[1]!;
  assert.deepEqual(await release(egg.id), { error: "Você não pode soltar um OVO." });
  const mail = await add(10);
  await pokemon.update(mail.id, { heldItem: "orange-mail" });
  assert.match(((await release(mail.id)) as { error: string }).error, /Retire a CARTA/);
  assert.ok(await pokemon.findById(mail.id));
  // o Pokémon de outra pessoa não sai por aqui
  assert.equal(await pokemon.release("outro", mail.id), false);
  assert.match(releaseBlock((await check()).party, (await pokemon.findById(second.id))!) ?? "livre", /livre/, "com a lagarta na equipe ele já pode sair");
});

test("RELEASE: o único que sabe Surf volta; com outro que sabe, ele vai embora", async () => {
  const { container, add, pokemon, botState } = await setup();
  await add(4);
  const surfer = await add(7);
  const surf = { move: "surf", pp: 15, ppUps: 0 };
  await pokemon.update(surfer.id, { moves: [surf] });
  await pokemon.setPartySlot(surfer.id, null);
  await botState(async (state) => {
    const back = (await releaseFromPc(container, USER, state, surfer.id)) as { released: boolean; notice: string };
    assert.equal(back.released, false);
    assert.match(back.notice, /voltou!/);
  });
  assert.ok(await pokemon.findById(surfer.id));
  const other = await add(54);
  await pokemon.update(other.id, { moves: [surf] });
  await botState(async (state) => assert.equal(((await releaseFromPc(container, USER, state, surfer.id)) as { released: boolean }).released, true));
  assert.equal(await pokemon.findById(surfer.id), undefined);
});

test("PC no Discord: Resumo abre o do guardado e volta ao PC; Soltar pergunta antes e o Não não solta", async () => {
  const { container, add, pokemon, botState } = await setup();
  const { playButton } = await import("../../commands/game/play.js");
  const { summaryButton } = await import("../../commands/pokemon/party.js");
  (container as { guildSettings: unknown }).guildSettings = { get: async () => undefined };
  await add(4);
  const boxed = [await add(16), await add(19)];
  for (const owned of boxed) await pokemon.setPartySlot(owned.id, null);
  await botState((state) => void (state.script = { stack: [], pause: { kind: "pc" } }));
  const edits: string[] = [];
  const base = {
    user: { id: USER, username: "Leaf" },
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
    async editReply(payload: { components: { toJSON(): unknown }[] }) {
      edits.push(JSON.stringify(payload.components.map((component) => component.toJSON())));
      return { id: "m1" };
    },
  };
  const press = async (...args: (string | number)[]) => {
    await playButton.execute({ ...base } as never, [USER, ...args.map(String)], container);
    return edits.at(-1)!;
  };
  const [pidgey, rattata] = boxed;
  const box = await press("pcpick", pidgey!.id);
  assert.match(box, new RegExp('"custom_id":"jg:' + USER + ":pcsum:" + pidgey!.id + '"'));
  const summary = await press("pcsum", pidgey!.id);
  assert.match(summary, /Resumo de Pidgey/);
  assert.match(summary, /Voltar ao PC/);
  assert.doesNotMatch(summary, /partyact/, "o item e a equipe são do resumo da equipe");
  const next = /"custom_id":"psum:[^"]*:d:pc"/.exec(summary)![0].slice(13, -1).split(":").slice(1);
  assert.equal(next[1], String(rattata!.id), "o próximo da mesma caixa");
  await summaryButton.execute({ ...base } as never, next, container);
  assert.match(edits.at(-1)!, /Resumo de Rattata/);
  assert.match(edits.at(-1)!, new RegExp("jg:" + USER + ":pcpick:" + rattata!.id));
  assert.match(await press("pcrel", pidgey!.id), /Soltar .*Pidgey.*Ele vai embora para sempre.*"label":"Sim".*"label":"Não"/);
  assert.ok(await pokemon.findById(pidgey!.id), "a pergunta não solta");
  assert.match(await press("pcrelyes", pidgey!.id), /Pidgey\*\* foi solto/);
  assert.equal(await pokemon.findById(pidgey!.id), undefined);
  const { state } = (await container.campaigns.get(USER))!;
  assert.deepEqual(await pcNeighbors(container, USER, state, rattata!.id), [rattata!.id]);
  assert.match(await press("pcrel", (await container.game.party(USER))[0]!.id), /É o seu último Pokémon!/);
  // com o PC fechado, um botão antigo não solta ninguém
  await botState((saved) => void delete saved.script);
  await press("pcrelyes", rattata!.id);
  assert.ok(await pokemon.findById(rattata!.id));
});

test("PC (propriedade): milhares de operações misturadas, e a cada passo o conjunto de Pokémon é o mesmo do banco", async () => {
  const { container, game, pokemon, add, addEgg, botState, check } = await setup();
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
  const STEPS = 2000;
  for (let step = 0; step < STEPS; step++) {
    const now = await check();
    const boxed = now.layout.slots.filter((owned) => owned !== null);
    const roll = rng();
    let kind: string;
    if (roll < 0.35) {
      kind = "mover";
      await botState(async (state) => {
        if ("ok" in (await movePc(container, USER, state, spot(now.party.length), spot(now.party.length)))) kind += "-ok";
      });
    } else if (roll < 0.5) {
      kind = "caixa";
      await botState((state) => setPcBox(state, Math.floor(rng() * 14), rng() < 0.5 ? { name: pick(["", "FOGO", "ÁGUA", "Caixa 3", "Ó"])! } : { wallpaper: Math.floor(rng() * 16) }));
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
      const owned = pick([...boxed, ...now.party]);
      if (owned) await botState(async (state) => void (await releaseFromPc(container, USER, state, owned.id)));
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
  }
  await check((await siteJourney(container, { id: "fim", userId: USER, acao: "pc", at: Date.now() })).pc);
  assert.ok((counts["mover-ok"] ?? 0) > 100, JSON.stringify(counts));
});
