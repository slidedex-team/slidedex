import assert from "node:assert/strict";
import { test } from "node:test";
import { lcgRng } from "../../../domain/pokemon/rng.js";
import { mapEntry, resumeScript, settle } from "../engine.js";
import { answerScript, objectGfx, objectVisible, setFlag, startScript, type ScriptHost } from "../script.js";
import { data, enterLobby, finish, foe, host, pauseOf, startChallenge, texts, world } from "./frontierKit.js";
import { apprenticeMons, apprenticeOf, type SavedApprentice } from "./apprentice.js";
import { finishWords } from "./easyChat.js";
import { frontierState } from "./frontier.js";
import { frontierData } from "./frontierData.js";

const TALK = "BattleFrontier_BattleTowerLobby_EventScript_Apprentice";
const LOBBY = "MAP_BATTLE_FRONTIER_BATTLE_TOWER_LOBBY";
const apprentice = world.maps[LOBBY]!.objects.find((object) => object.script === TALK)!;

type Answers = { choose?(options: string[], day: number): number; item?(day: number): string | undefined; speech?: string[] };

/** Um dia: entra no saguão, conversa e responde tudo. Devolve o que ele disse. */
async function visit(player: ScriptHost, answers: Answers, day = 0): Promise<string> {
  setFlag(player.state, "FLAG_DAILY_APPRENTICE_LEAVES", false);
  await enterLobby(player);
  assert.ok(objectVisible(player.state, apprentice), "ele espera no saguão");
  await startScript(player, TALK, mapEntry);
  const said: string[] = [];
  // sem um item, ele pergunta de novo: 0 abre a mochila outra vez e 1 fica sem nada
  let empty = false;
  for (let guard = 0; guard < 40; guard++) {
    await settle(player);
    said.push(texts(player));
    player.state.frames = [];
    const pause = pauseOf(player);
    if (!pause) break;
    if (pause.kind === "choice") await answerScript(player, empty ? 1 : (answers.choose?.(pause.options, day) ?? 0), mapEntry);
    else if (pause.kind === "give-item") {
      const item = answers.item?.(day);
      empty = !item;
      if (item) player.state.vars.VAR_ITEM_ID = item;
      player.state.vars.VAR_RESULT = item ? 1 : 0;
      await resumeScript(player);
    } else if (pause.kind === "words") {
      assert.match(finishWords(player, pause, undefined)!, /desistir/, "a frase é obrigatória");
      assert.equal(finishWords(player, pause, answers.speech ?? ["VENCI", "", ""]), undefined);
      await resumeScript(player);
    } else assert.fail("pausa inesperada: " + JSON.stringify(pause));
  }
  assert.equal(player.state.script, undefined, "a conversa acabou");
  const text = said.join("\n");
  assert.doesNotMatch(text, /STR_VAR|undefined|\{/);
  assert.ok(!objectVisible(player.state, apprentice), "ele vai embora até amanhã");
  return text;
}

/** Ensina um aprendiz até ele se formar. */
async function graduate(player: ScriptHost, answers: Answers = {}): Promise<SavedApprentice> {
  const number = player.state.apprentices?.[0]?.number ?? 0;
  for (let day = 0; day < 15; day++) {
    await visit(player, answers, day);
    const [last] = player.state.apprentices!;
    if (last && last.number > number) return last;
  }
  return assert.fail("ele nunca se formou");
}

test("aprendiz: no primeiro dia pede para aprender, não aceita um não e pergunta o nível; no mesmo dia ele não volta", async () => {
  const player = host();
  await enterLobby(player);
  const { id } = apprenticeOf(player);
  assert.ok([0, 1, 2, 3, 6, 7, 8, 9].includes(id), "o primeiro é um dos oito iniciais");
  const { facilityClass } = frontierData().apprentices[id]!;
  assert.equal(objectGfx(player.state, apprentice), frontierData().classes[facilityClass]!.gfx);
  const menus: string[][] = [];
  let refused = false;
  const text = await visit(player, { choose: (options) => (menus.push(options), options[0] === "Sim" ? (refused ? 0 : ((refused = true), 1)) : 1) });
  assert.deepEqual(menus.map((menu) => menu.length), [2, 2, 2], "o não repete a pergunta");
  assert.match(text, /Ash/);
  const now = apprenticeOf(player);
  assert.equal(now.lvl, 1, "nível livre");
  assert.equal(now.answered, 0);
  assert.equal(new Set(now.pairs.flat()).size, 6, "seis espécies diferentes para três perguntas");
  await enterLobby(player);
  assert.ok(!objectVisible(player.state, apprentice));
});

test("aprendiz: escolhe os três Pokémon, um por dia, e a resposta fica", async () => {
  const player = host();
  await visit(player, {});
  const now = apprenticeOf(player);
  const { species } = frontierData().apprentices[now.id]!;
  for (let day = 0; day < 3; day++) {
    const offered = now.pairs[day]!.map((index) => player.speciesName(species[index]!));
    const text = await visit(player, { choose: (options) => (assert.deepEqual(options, offered), day % 2) });
    assert.ok(text.includes(offered[0]!) && text.includes(offered[1]!));
  }
  assert.deepEqual(now.picks, [0, 1, 0]);
  assert.equal(now.questions.length, 9);
});

test("aprendiz: as nove perguntas seguem as regras do sorteio, em muitos sorteios", async () => {
  const valid = new Set(frontierData().apprenticeMoves);
  let asked = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const player = host();
    player.rng = lcgRng(seed * 7919);
    for (let day = 0; day < 4; day++) await visit(player, { choose: (options) => (options[0] === "Sim" ? 0 : seed % 2) });
    const now = apprenticeOf(player);
    const count = (kind: string) => now.questions.filter((question) => question.kind === kind).length;
    assert.ok(count("item") <= 3 && count("move") <= 5 && count("first") <= 1 && count("speech") <= 1);
    const items = now.questions.filter(({ kind }) => kind === "item").map(({ mon }) => mon);
    assert.equal(new Set(items).size, items.length, "um item por Pokémon");
    for (const mon of [0, 1, 2]) {
      const moves = now.questions.filter((question) => question.kind === "move" && question.mon === mon);
      assert.equal(new Set(moves.map(({ slot }) => slot)).size, moves.length, "um golpe por lugar");
      assert.equal(new Set(moves.map(({ data: move }) => move)).size, moves.length, "nenhum golpe repetido");
      const species = data.species(frontierData().apprentices[now.id]!.species[now.pairs[mon]![now.picks[mon]!]!]!)!;
      const learnset = data.learnset(species.name, "emerald")!;
      for (const { data: move } of moves) {
        asked++;
        assert.ok(learnset.machine.includes(move!) || learnset.levelUp.some((entry) => entry.move === move), species.name + " aprende " + move);
      }
    }
    assert.ok(now.questions.filter(({ kind, data: move }) => kind === "move" && !valid.has(move!)).length === 0, "só golpes que valem a pena");
  }
  assert.ok(asked > 100);
});

test("aprendiz: forma-se com a equipe, os golpes, o item e a frase que o jogador escolheu, e outro toma o lugar", async () => {
  for (const seed of [3, 11, 29, 57]) {
    const player = host();
    player.rng = lcgRng(seed);
    const pool = ["ITEM_LEFTOVERS", "ITEM_LEFTOVERS", "ITEM_CHOICE_BAND", "ITEM_LUM_BERRY", "ITEM_SITRUS_BERRY"];
    let shown = 0;
    let before = apprenticeOf(player);
    const menus = new Set<string>();
    const last = await graduate(player, {
      choose: (options) => {
        before = apprenticeOf(player);
        menus.add(options.join(" / "));
        return options[0] === "Sim" ? 0 : options.length - 1;
      },
      item: () => pool[shown++],
      speech: ["VENCI DE", "NOVO", "SIM"],
    });
    assert.equal(last.number, 1);
    assert.equal(last.lvl, 1);
    assert.equal(last.master, "Ash");
    assert.deepEqual(last.speech, ["VENCI DE", "NOVO", "SIM"]);
    assert.equal(last.id, before.id);
    const asked = before.questions.slice(0, last.questions);
    assert.ok(!asked.some(({ kind }) => kind === "speech"));
    assert.equal(before.lead, asked.some(({ kind }) => kind === "first") ? 2 : 0);
    last.party.forEach((member, position) => {
      const mon = (before.lead + position) % 3;
      assert.equal(member.species, frontierData().apprentices[last.id]!.species[before.pairs[mon]![1]]);
      for (const { slot, data: move } of asked.filter((question) => question.kind === "move" && question.mon === mon)) assert.equal(member.moves[slot!], move);
      assert.equal(member.moves.length, 4);
    });
    const items = last.party.map(({ item }) => item).filter(Boolean);
    assert.equal(new Set(items).size, items.length, "nenhum item repetido");
    assert.notEqual(apprenticeOf(player).id, last.id, "o próximo é outro");
    assert.equal(apprenticeOf(player).lvl, undefined);
    assert.ok(menus.has("Nível 50 / Nível Livre"), [...menus].join(", "));
    if (items.length && shown > 1) assert.ok(menus.has("Dar / Não precisa"), [...menus].join(", "));
  }
});

test("aprendiz: os formados ficam em quatro lugares, e o mais antigo sai primeiro", async () => {
  const player = host();
  for (let number = 1; number <= 5; number++) assert.equal((await graduate(player)).number, number);
  assert.deepEqual(player.state.apprentices!.map((saved) => saved?.number), [5, 4, 2, 3]);
  // o de outro mestre não dá lugar aos do jogador
  player.state.apprentices![2] = { ...player.state.apprentices![2]!, otId: 99, number: 1 };
  await graduate(player);
  assert.deepEqual(player.state.apprentices!.map((saved) => saved?.number), [6, 4, 1, 5]);
});

test("aprendiz: o formado aparece na Battle Tower simples, na sequência certa, com as falas dele", async () => {
  const player = host();
  const saved: SavedApprentice = { id: 8, lvl: 0, number: 7, questions: 3, otId: 1, master: "Ana", speech: ["EU VENCI", "", "SIM"], party: [{ species: 315, item: "leftovers", moves: ["surf", "toxic", "protect", "rest"] }, { species: 254, item: null, moves: ["dig", "cut", "leech-seed", "leaf-blade"] }, { species: 257, item: null, moves: ["cut", "dig", "slash", "peck"] }] };
  player.state.apprentices = [null, saved, null, null];
  await startChallenge(player);
  const frontier = frontierState(player.state);
  for (let battle = 0; battle < 4; battle++) {
    assert.ok(frontier.opponent < 300, "ainda não é a vez dele");
    player.state.frames = [];
    await finish(player, 1);
    await settle(player);
    await answerScript(player, 0, mapEntry);
    await settle(player);
  }
  assert.equal(frontier.opponent, 401, "quatro vitórias: três perguntas respondidas");
  assert.match(texts(player).replace(/\s+/g, " "), /Ana/);
  assert.match(texts(player), /7/);
  const { foes, playerWon, playerLost } = foe(player);
  assert.equal(foes[0]!.name, "ANNIE");
  assert.deepEqual(foes[0]!.party.map((mon) => [mon.species, mon.heldItem]), [[315, "leftovers"], [254, null], [257, null]]);
  assert.deepEqual(playerWon, ["Que Pokémon durões você tem!"]);
  assert.deepEqual(playerLost, ["EU VENCI SIM"]);
  assert.equal(player.state.vars.VAR_OBJ_GFX_ID_0, "OBJ_EVENT_GFX_WOMAN_2");
});

test("aprendiz: a personalidade, os IVs e os EVs como em CreateApprenticeMon", () => {
  const saved: SavedApprentice = { id: 0, lvl: 0, number: 2, questions: 9, otId: 1, master: "Ana", speech: [], party: [{ species: 267, item: null, moves: ["gust"] }] };
  const [mon] = apprenticeMons({ gameData: data }, saved, [0]);
  // ALANN: 48585 = 0xBDC9 com os bytes trocados, mais SPECIES_BEAUTIFLY e o número
  assert.equal(mon!.personality, 0xc9bd + data.species(267)!.gen3Index + 2);
  assert.equal(mon!.otId, 48585);
  assert.deepEqual(mon!.evs, Array(6).fill(85));
});
