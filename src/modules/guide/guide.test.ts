import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../shared/paths.js";
import { GYMS, guideTips, hoennStep, nextHoennFlag, storyStep, type GuideFacts } from "./rules.js";

const step = (...flags: string[]) => storyStep(new Set(flags));
const badges = (count: number) => GYMS.slice(0, count).map((gym) => gym.flag);

test("guia: o próximo passo segue a história pelas flags do save", () => {
  assert.equal(step().title, "Escolha o seu primeiro Pokémon");
  assert.equal(step("FLAG_SYS_POKEMON_GET").title, "Leve a encomenda do Prof. Oak");
  const started = ["FLAG_SYS_POKEMON_GET", "FLAG_SYS_POKEDEX_GET"];
  assert.equal(step(...started).title, "Vença o Brock");
  assert.equal(step(...started, ...badges(1)).title, "Vença a Misty");
  assert.equal(step(...started, ...badges(2)).title, "Ajude o Bill");
  assert.equal(step(...started, ...badges(2), "FLAG_GOT_SS_TICKET").title, "Embarque no S.S. Anne");
  assert.equal(step(...started, ...badges(2), "FLAG_GOT_SS_TICKET", "FLAG_GOT_HM01").title, "Vença o Lt. Surge");
  assert.equal(step(...started, ...badges(3)).title, "Vença a Erika");
  assert.equal(step(...started, ...badges(4)).title, "Resgate o Mr. Fuji");
  const fuji = [...started, ...badges(4), "FLAG_RESCUED_MR_FUJI"];
  const three = step(...fuji);
  assert.equal(three.title, "Faltam 3 insígnias");
  assert.match(three.text, /Koga em Fuchsia City \(Veneno\), Sabrina em Saffron City \(Psíquico\) e Blaine em Cinnabar Island \(Fogo\)/);
  assert.match(three.text, /chá/, "sem o chá, explica como entrar em Saffron");
  assert.doesNotMatch(step(...fuji, "FLAG_GOT_TEA").text, /chá/);
  assert.equal(step(...fuji, "FLAG_BADGE05_GET", "FLAG_BADGE07_GET").title, "Vença a Sabrina");
  assert.equal(step(...fuji, "FLAG_BADGE06_GET", "FLAG_BADGE07_GET").title, "Vença o Koga");
  assert.equal(step(...started, ...badges(7), "FLAG_RESCUED_MR_FUJI").title, "Volte a Viridian City");
  assert.equal(step(...started, ...badges(8), "FLAG_RESCUED_MR_FUJI").title, "Desafie a Elite dos Quatro");
  assert.equal(step(...started, ...badges(8), "FLAG_RESCUED_MR_FUJI", "FLAG_SYS_GAME_CLEAR").title, "Você é Campeão!");
});

test("guia: as dicas do que o jogador ainda não usou", () => {
  const facts: GuideFacts = { hasPokemon: true, badges: 2, linkBattles: 0, achievements: 3, hasTitle: false, chatStreak: 0, chatMessages: 0, seasonPoints: 0 };
  const ids = (extra: Partial<GuideFacts> = {}) => guideTips({ ...facts, ...extra }, ".").map((tip) => tip.id);
  assert.deepEqual(ids(), ["chat", "link", "title", "season", "site"]);
  assert.deepEqual(ids({ chatMessages: 40 }), ["streak", "link", "title", "season", "site"]);
  assert.deepEqual(ids({ chatMessages: 40, chatStreak: 3, linkBattles: 2, hasTitle: true, seasonPoints: 10 }), ["site"], "o site fica sempre por último");
  assert.ok(!ids({ hasPokemon: false, badges: 0 }).includes("link"), "sem Pokémon, nada de desafiar");
  assert.ok(guideTips(facts, "!")[0]!.text.includes("!conversa"), "com o prefixo do servidor");
});

test("o guia de Hoenn anda com a história do Emerald", () => {
  const story = readFileSync(path.join(paths.generatedData, "hoenn/campaign-scripts.json"), "utf8");
  const flags = new Set<string>();
  const titles: string[] = [];
  for (let step = hoennStep(flags); step.title !== "Você é Campeão!"; step = hoennStep(flags)) {
    titles.push(step.title);
    const flag = nextHoennFlag(flags)!;
    assert.ok(flag === "FLAG_SYS_GAME_CLEAR" || story.includes('"' + flag + '"'), flag);
    flags.add(flag);
  }
  assert.equal(new Set(titles).size, 26);
  assert.equal(titles[0], "Conheça a casa nova");
  assert.equal(titles.at(-1), "Desafie a Elite dos Quatro");
});
