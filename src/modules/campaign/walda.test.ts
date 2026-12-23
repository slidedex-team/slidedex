import assert from "node:assert/strict";
import { test } from "node:test";
import type { Container } from "../../core/container.js";
import { openDatabase } from "../../db/client.js";
import { BagRepository } from "../../db/repositories/BagRepository.js";
import { BattleRepository } from "../../db/repositories/BattleRepository.js";
import { CampaignRepository } from "../../db/repositories/CampaignRepository.js";
import { PokemonRepository } from "../../db/repositories/PokemonRepository.js";
import { TrainerRepository } from "../../db/repositories/TrainerRepository.js";
import { inRegion } from "../../db/saves.js";
import { EmojiRegistry } from "../emojis/EmojiRegistry.js";
import { GameData } from "../gamedata/GameData.js";
import { FRIENDS_WALLPAPER } from "../hoenn-render/wallpaper.js";
import { Translations } from "../i18n/Translations.js";
import { SpriteRepository } from "../sprites/SpriteRepository.js";
import { TrainerService } from "../trainers/TrainerService.js";
import { emeraldAct, emeraldScreen } from "./emerald/screens.js";
import { friendsOf, waldaWallpaper, type WaldaWallpaper } from "./emerald/walda.js";
import { mapEntry, resumeScript, settle } from "./engine.js";
import { answerScript, startScript } from "./script.js";
import { buildScreen, openSession, pcBoxWallpaper, setPcBox, type Session } from "./service.js";

const DAD = "RustboroCity_Flat1_2F_EventScript_WaldasDad";
const LETTERS = "BCDFGHJKLMNPQRSTVWZbcdfghjkmnpqs";

/** O caminho de volta, pela receita dos geradores de frases: máscara, giro de key % 16 em 64 bits, giro de 21 em 72 bits e 5 bits por letra. */
function phraseFor(trainerId: number, { colors: [back, front], icon, pattern }: WaldaWallpaper, key: number): string {
  const [low, high] = [(value: number) => value & 255, (value: number) => value >> 8];
  const bytes = [low(back), high(back), low(front), high(front), icon, pattern, low(back) ^ low(front) ^ icon ^ high(trainerId), high(back) ^ high(front) ^ pattern ^ low(trainerId)];
  const mask = (key >> 4) | (key & 0xf0);
  const right = (value: bigint, size: bigint, by: bigint) => ((value >> by) | (value << (size - by))) & ((1n << size) - 1n);
  const packed = bytes.reduce((value, byte) => (value << 8n) | BigInt(byte ^ mask), 0n);
  const turned = right((right(packed, 64n, BigInt(key % 16)) << 8n) | BigInt(key), 72n, 21n);
  // os 3 bits que faltam na última letra são os 3 primeiros
  const bits = (turned << 3n) | (turned >> 69n);
  return Array.from({ length: 15 }, (_, i) => LETTERS[Number((bits >> BigInt(70 - i * 5)) & 31n)]).join("");
}

const RED = 31 | (5 << 5) | (5 << 10);
const BLUE = 3 | (6 << 5) | (28 << 10);
const PIKACHU: WaldaWallpaper = { colors: [RED, BLUE], icon: 9, pattern: 11 };

test("a frase guarda as cores, o ícone e o desenho, e só serve para um número de treinador", () => {
  for (let key = 0; key < 256; key++) {
    const paper: WaldaWallpaper = { colors: [(key * 257) & 0x7fff, (key * 4099) & 0x7fff], icon: key % 30, pattern: key % 16 };
    const phrase = phraseFor(0xbeef, paper, key);
    assert.deepEqual(waldaWallpaper(0xbeef, phrase), paper, phrase);
    assert.equal(waldaWallpaper(0xbeee, phrase), undefined);
  }
  const phrase = phraseFor(12345, PIKACHU, 0x5a);
  for (const wrong of [phrase.slice(1), phrase + "B", "a" + phrase.slice(1), phrase.toLowerCase(), "CADÊ? ACHOU!", ""]) assert.equal(waldaWallpaper(12345, wrong), undefined, wrong);
});

async function newSession(): Promise<Session> {
  const data = await GameData.load();
  const db = await openDatabase("file::memory:");
  const [trainers, pokemon, bag, battles, campaigns] = [new TrainerRepository(db), new PokemonRepository(db), new BagRepository(db), new BattleRepository(db), new CampaignRepository(db)];
  const game = new TrainerService(data, trainers, pokemon, bag);
  const container = { gameData: data, text: await Translations.load(), sprites: await SpriteRepository.load(), trainers, pokemon, bag, game, battles, campaigns, emojis: new EmojiRegistry(), config: { discord: { prefix: "." } } } as unknown as Container;
  await game.register("u1", { trainerId: 12345, secretId: 2 }, { gender: "female", clockOffset: 0 });
  const opened = await openSession(container, "u1", "May", null);
  if ("error" in opened) throw new Error("sem sessão");
  Object.assign(opened.state, { script: undefined, frames: [], map: "MAP_RUSTBORO_CITY_FLAT1_2F" });
  return opened;
}

/** Fala com o pai: phrase undefined é recusar na hora do Sim ou Não, null é o botão de não conhecer nenhuma. */
async function tell(session: Session, phrase: string | null | undefined): Promise<string> {
  const { host, state } = session;
  const read: string[] = [];
  const flush = async () => {
    await settle(host);
    for (const frame of state.frames.splice(0)) read.push(frame.text);
  };
  await startScript(host, DAD, mapEntry);
  await flush();
  for (let guard = 0; state.script && guard < 40; guard++) {
    const kind = state.script.pause?.kind;
    if (kind === "yesno") await answerScript(host, phrase === undefined ? 0 : 1, mapEntry);
    else if (kind === "walda") {
      assert.ok(await emeraldScreen(session, "### x"));
      if (phrase !== null) assert.ok((await emeraldAct(session, ["write"], [])).modal);
      await emeraldAct(session, phrase === null ? ["no"] : ["words"], [phrase ?? ""]);
    } else await resumeScript(host);
    await flush();
  }
  assert.equal(state.script, undefined, "o script acabou");
  assert.doesNotMatch(read.join("\n"), /STR_VAR|undefined/);
  return read.join("\n").replace(/\s+/g, " ");
}

test("Walda: a frase certa libera o papel de parede no PC, e uma ruim depois tira a opção mas não muda as caixas", async () => {
  await inRegion("hoenn", async () => {
    const session = await newSession();
    const { state } = session;
    const walda = () => state.walda;
    await tell(session, undefined);
    assert.equal(walda(), undefined);
    assert.match(await tell(session, null), /CADÊ\? ACHOU!/, "sem frase nenhuma o pai inventa uma");
    assert.deepEqual(walda(), { phrase: "CADÊ? ACHOU!" });
    assert.match(await tell(session, "banana"), /banana/);
    assert.equal(walda()!.unlocked, false);

    const pc = async (wallpaper: number) => {
      state.script = { stack: [], pause: { kind: "pc" } } as unknown as typeof state.script;
      const screen = JSON.stringify((await buildScreen(session, { pc: { box: 0, wallpaper } })).components);
      state.script = undefined;
      return screen;
    };
    assert.doesNotMatch(await pc(0), /Amigos/);
    setPcBox(state, 0, { wallpaper: FRIENDS_WALLPAPER });
    assert.equal(pcBoxWallpaper(state, 0), 0, "ainda trancado");

    const phrase = phraseFor(12345, PIKACHU, 0x5a);
    assert.match(await tell(session, phrase), /Amigos/);
    assert.deepEqual(walda(), { phrase, unlocked: true, ...PIKACHU });
    assert.deepEqual(friendsOf(state), { pattern: 11, icon: 9, colors: [[255, 41, 41], [24, 49, 231]] });
    assert.match(await pc(FRIENDS_WALLPAPER), /Amigos/);
    setPcBox(state, 0, { wallpaper: FRIENDS_WALLPAPER });
    assert.equal(pcBoxWallpaper(state, 0), FRIENDS_WALLPAPER);

    await tell(session, phrase);
    await tell(session, "");
    assert.deepEqual([walda()!.phrase, walda()!.unlocked], [phrase, true], "a mesma frase, ou nenhuma, não muda nada");

    await tell(session, "outra");
    assert.deepEqual(walda(), { phrase: "outra", unlocked: false, ...PIKACHU });
    assert.doesNotMatch(await pc(0), /Amigos/);
    assert.equal(pcBoxWallpaper(state, 0), FRIENDS_WALLPAPER, "a caixa continua com o papel dela");
  });
});
