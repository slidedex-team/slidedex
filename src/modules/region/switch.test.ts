import assert from "node:assert/strict";
import { test } from "node:test";
import region from "../../commands/game/region.js";
import register from "../../commands/trainer/register.js";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { RoomRepository } from "../../db/repositories/RoomRepository.js";
import { TeamBattleRepository } from "../../db/repositories/TeamBattleRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { gameOf, regionOf, SaveRepository } from "../../db/saves.js";
import { newGame, type CampaignState } from "../campaign/state.js";
import { formatClock, gameTime } from "../../domain/clock.js";
import { GameData } from "../gamedata/GameData.js";
import { clockButton, registerGenderButton } from "../registration/flow.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { switchRegion } from "./switch.js";

const data = await GameData.load();
const OWNER = "123456789012345678";
const PLAYER = "223456789012345678";

type Sent = { content?: string; components: { toJSON(): unknown }[] };
const textOf = (payload: Sent) => (payload.content ?? "") + JSON.stringify(payload.components.map((part) => part.toJSON()));

async function setup() {
  const db = await openDatabase("file::memory:");
  const saves = new SaveRepository(db);
  await saves.load();
  const trainers = new TrainerRepository(db);
  const pokemon = new PokemonRepository(db);
  const bag = new BagRepository(db);
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = {
    gameData: data, saves, trainers, pokemon, bag, game,
    battles: new BattleRepository(db), campaigns: new CampaignRepository(db), rooms: new RoomRepository(db), teamBattles: new TeamBattleRepository(db),
    permissions: { isOwner: (id: string) => id === OWNER },
    config: { discord: { prefix: "." } }, logger: { info() {}, warn() {} },
  } as unknown as Container;
  for (const id of [OWNER, PLAYER]) await game.register(id, { trainerId: 1, secretId: 2 }, { gender: "male", clockOffset: 90 });
  const run = async (id: string, ...args: string[]) => {
    const replies: string[] = [];
    const message = { author: { id, username: "ash" }, reply: async (payload: Sent) => void replies.push(textOf(payload)) };
    await region.execute({ message, args, prefix: ".", container } as never);
    return replies.join("\n");
  };
  return { container, saves, trainers, run };
}

test("região: enquanto Hoenn está fechado só o dono do bot troca, e para os outros o comando não responde", async () => {
  const { container, run } = await setup();
  assert.equal(await run(PLAYER, "hoenn"), "");
  assert.match(JSON.stringify(await switchRegion(container, PLAYER, "hoenn")), /ainda não abriu/);
  assert.equal(regionOf(PLAYER), "kanto");
  assert.match(await run(OWNER), /\*\*Kanto\*\* · você está aqui[\s\S]*Ir para Hoenn/);
});

test("região: entrar em Hoenn só pede o relógio: o personagem é o de Kanto, o treinador é novo e o de Kanto não muda", async () => {
  const { container, trainers, run } = await setup();
  await trainers.setMoney(OWNER, 77);
  const before = gameTime(90);
  const first = await run(OWNER, "hoenn");
  const now = gameTime(90);
  assert.doesNotMatch(first, /menino|menina/i, "ninguém cria outro personagem");
  assert.match(first, /mesmo de Kanto/);
  assert.match(first, /Acerte o relógio/);
  assert.ok(first.includes(formatClock(before)) || first.includes(formatClock(now)), "os ponteiros começam na hora do save de Kanto");
  assert.equal(gameOf(OWNER), "emerald");
  const updates: string[] = [];
  const show = async (payload: Sent) => void updates.push(textOf(payload));
  const click = { user: { id: OWNER, username: "ash" }, deferUpdate: async () => undefined, editReply: show, update: show };
  // a tela antiga, com os botões de menino e menina, ainda pode estar numa conversa: o personagem continua o de Kanto
  await registerGenderButton.execute(click as never, [OWNER, "female"], container);
  assert.match(updates[0]!, /Acerte o relógio/);
  assert.match(updates[0]!, /:male:/);
  assert.equal(await trainers.find(OWNER), undefined, "só começa depois do relógio");
  const minutes = String(now.hours * 60 + now.minutes);
  await clockButton.execute(click as never, [OWNER, "reg", "female", minutes, "ok"], container);
  assert.match(updates[1]!, /essa é a hora certa\?/);
  await clockButton.execute(click as never, [OWNER, "reg", "female", minutes, "yes"], container);
  assert.match(updates[2]!, /caminhão da mudança/);
  assert.doesNotMatch(updates.join(), /\.gif/);
  const hoenn = (await trainers.find(OWNER))!;
  assert.deepEqual([hoenn.gender, hoenn.money], ["male", 3000], "o personagem de Kanto, com os 3000 do começo");
  assert.ok(Math.abs(hoenn.clockOffset! - 90) <= 1, "a hora do save de Kanto");
  assert.match(await run(OWNER, "kanto"), /Agora você está em \*\*Kanto\*\*/);
  const kanto = (await trainers.find(OWNER))!;
  assert.deepEqual([kanto.gender, kanto.money], ["male", 77]);
  assert.equal(gameOf(OWNER), "firered-leafgreen");
  assert.match(await run(OWNER, "hoenn"), /Agora você está em \*\*Hoenn\*\*/, "o treinador de Hoenn já existe");
});

test("região: quem ainda não criou o personagem em Kanto não entra em Hoenn", async () => {
  const { container, trainers, run } = await setup();
  const NEW = "323456789012345678";
  Object.assign(container, { permissions: { isOwner: () => true } });
  assert.match(await run(NEW, "hoenn"), /Crie o seu em Kanto primeiro/);
  assert.equal(regionOf(NEW), "kanto");
  // quem já estava em Hoenn sem personagem não cria um por lá
  await container.saves!.activate(NEW, "hoenn");
  const replies: string[] = [];
  await register.execute({ message: { author: { id: NEW, username: "novato" }, reply: async (payload: Sent) => void replies.push(textOf(payload)) }, container } as never);
  assert.match(replies[0]!, /Crie o seu em Kanto primeiro/);
  const updates: string[] = [];
  const show = async (payload: Sent) => void updates.push(textOf(payload));
  await clockButton.execute({ user: { id: NEW, username: "novato" }, deferUpdate: async () => undefined, editReply: show, update: show } as never, [NEW, "reg", "male", "600", "yes"], container);
  assert.match(updates[0]!, /Crie o seu em Kanto primeiro/);
  assert.equal(await trainers.find(NEW), undefined);
  await run(NEW, "kanto");
  assert.equal(regionOf(NEW), "kanto");
});

test("região: não troca no meio de uma batalha, viagem, cena, sala ou troca", async () => {
  const { container } = await setup();
  const { campaigns, battles, rooms } = container;
  const tryIt = async () => JSON.stringify(await switchRegion(container, OWNER, "hoenn"));
  const cases: [Partial<CampaignState>, RegExp][] = [
    [{ journey: { key: "x" } as never }, /uma viagem/],
    [{ link: { members: [OWNER, PLAYER], mode: "trade" } as never }, /Cable Club/],
    [{ script: {} as never }, /uma cena do jogo/],
    [{ battle: { kind: "wild", early: false } }, /uma batalha/],
  ];
  for (const [part, expected] of cases) {
    await campaigns.save(OWNER, { ...newGame(), ...part });
    assert.match(await tryIt(), expected);
  }
  await campaigns.save(OWNER, newGame());
  await battles.save({ userId: OWNER, guildId: "g", channelId: "c", messageId: null, partyIds: [], state: "{}", log: [], updatedAt: new Date() });
  assert.match(await tryIt(), /uma batalha/);
  await battles.delete(OWNER);
  await rooms!.save("trade", "t1", { sides: [{ userId: PLAYER }, { userId: OWNER }] }, Date.now() + 60_000);
  assert.match(await tryIt(), /uma troca/);
  assert.equal(regionOf(OWNER), "kanto", "nada mudou");
  await rooms!.delete("trade", "t1");
  assert.deepEqual(await switchRegion(container, OWNER, "hoenn"), { region: "hoenn", started: false });
});

test("região: Hoenn abre para todos quando o dono libera, e trancando de novo quem está lá ainda volta para Kanto", async () => {
  const { container, run } = await setup();
  let open = false;
  // estar na lista do teste fechado (ou ter vencido a Liga) não adianta a entrada de ninguém
  Object.assign(container, { access: { isOpen: async () => false, allowed: async () => true, hoennOpen: async () => open } });
  assert.equal(await run(PLAYER, "hoenn"), "");
  assert.match(JSON.stringify(await switchRegion(container, PLAYER, "hoenn")), /ainda não abriu/);
  open = true;
  assert.match(await run(PLAYER), /\*\*Kanto\*\* · você está aqui/);
  assert.deepEqual(await switchRegion(container, PLAYER, "hoenn"), { region: "hoenn", started: false });
  assert.equal(regionOf(PLAYER), "hoenn");
  open = false;
  assert.match(await run(PLAYER), /Ir para Kanto/, "quem já estava em Hoenn não fica preso");
  assert.deepEqual(await switchRegion(container, PLAYER, "kanto"), { region: "kanto", started: true });
  assert.equal(await run(PLAYER, "hoenn"), "");
  assert.match(JSON.stringify(await switchRegion(container, PLAYER, "hoenn")), /ainda não abriu/);
  Object.assign(container, { access: { hoennOpen: async () => Promise.reject(new Error("banco fora do ar")) } });
  assert.match(JSON.stringify(await switchRegion(container, PLAYER, "hoenn")), /ainda não abriu/);
});
