import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { paths } from "../../src/shared/paths.js";

/**
 * Fidelidade das falas traduzidas ao pokefirered: nenhum placeholder some ou troca, nada fica em inglês, os nomes
 * seguem uma grafia só (GLOSSARY.md), os tipos usam os nomes em português, a fala não termina cortada e as cópias das
 * falas de treinador em trainers.json batem com campaign.json.
 */

interface Text {
  file: string;
  key: string;
  en: string;
  pt: string;
}

const DIR = path.join(paths.translations, "pt-BR");

/** effects.json é escrito do zero: o "en" é só a chave do efeito. */
function texts(): Text[] {
  const found: Text[] = [];
  for (const file of readdirSync(DIR).filter((name) => name.endsWith(".json") && name !== "effects.json")) {
    const walk = (node: unknown, key: string): void => {
      if (typeof node === "string") {
        // trainer-tower.json é um mapa plano inglês -> português
        if (file === "trainer-tower.json") found.push({ file, key, en: key, pt: node });
        return;
      }
      if (!node || typeof node !== "object") return;
      const entry = node as { en?: unknown; pt?: unknown };
      if (typeof entry.en === "string" && typeof entry.pt === "string") {
        found.push({ file, key, en: entry.en, pt: entry.pt });
        return;
      }
      for (const [child, value] of Object.entries(node)) walk(value, key ? key + "." + child : child);
    };
    walk(JSON.parse(readFileSync(path.join(DIR, file), "utf8")), "");
  }
  return found;
}

/**
 * Os placeholders que viram texto na tela (formatText, fillQuestLogText e o fill da Ajuda). Os outros códigos do
 * charmap ({PLAY_BGM}, {MUS_*}, {PAUSE ..}, {FONT_*}, {KUN}, {PLUS}, {CIRCLE_n}) o bot descarta ou troca por botões.
 * {DE STR_VAR_n} é o {STR_VAR_n} com a preposição contraída ("do Ginásio", "da casa").
 */
const TEXT_PLACEHOLDER = /\{(?:DE )?(PLAYER|RIVAL|STR_VAR_\d|PKMN|DYNAMIC 0x0\d)\}/g;

/** Os casos em que o texto em português não precisa do placeholder, com o motivo. */
const PLACEHOLDER_EXCEPTIONS: Record<string, string> = {
  // "{PLAYER} left PEWTER CITY's PEWTER MUSEUM OF SCIENCE": o nome do lugar em português já diz a cidade
  "quest-log.json LeftTownsLocationForNextDestination": "{STR_VAR_1}",
  // {PLAYER} é o nome do item do menu do GBA; no Discord o Cartão de Treinador abre com o comando .perfil
  "help-system.json Help_Text_HowToUsePlayer": "{PLAYER}",
};

export function placeholderDiff(en: string, pt: string): string[] {
  const count = (text: string): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const match of text.matchAll(TEXT_PLACEHOLDER)) counts.set("{" + match[1] + "}", (counts.get("{" + match[1] + "}") ?? 0) + 1);
    return counts;
  };
  const a = count(en);
  const b = count(pt);
  return [...new Set([...a.keys(), ...b.keys()])].filter((token) => (a.get(token) ?? 0) !== (b.get(token) ?? 0)).sort();
}

/** Palavras do inglês que não existem em português sem acento (maiúsculas ou não). Duas delas no mesmo texto = frase em inglês. */
const ENGLISH_WORDS = new Set(
  "the you your you're i'm don't can't won't it's that's what with this that have are was were and of is my will would just not but they their we our he she his her if get got who where when why how to be there".split(" "),
);

export function englishWords(pt: string): string[] {
  const words = (pt.replace(/\{[^}]*\}/g, " ").match(/[\p{L}']+/gu) ?? []).map((word) => word.toLowerCase());
  return [...new Set(words.filter((word) => ENGLISH_WORDS.has(word)))];
}

/** A grafia do jogo em CAIXA ALTA (POKéMON, TRAINER) só sobra quando o texto foi copiado sem traduzir. */
const GAME_CAPS = /POKéMON|POKé BALL|POKéDEX|\bTRAINER\b|PROF\. OAK/;

/** As grafias erradas de cada nome e a certa (GLOSSARY.md: lugares e nomes próprios em inglês, termos em português). */
const NAMES: Array<{ wrong: RegExp; right: string; skip?: string[] }> = [
  { wrong: /Elite Four|Elite dos 4|Elite 4/, right: "Elite dos Quatro" },
  { wrong: /Pokémon League|Liga Pokemon\b/, right: "Liga Pokémon" },
  { wrong: /Hall of Fame|Salão da Fama/i, right: "Hall da Fama" },
  { wrong: /Trainer Card|Cartão do Treinador/, right: "Cartão de Treinador" },
  { wrong: /\bRota (Marítima )?\d/, right: "Route N / Sea Route N" },
  { wrong: /Team Rocket|Time Rocket|Gangue Rocket/, right: "Equipe Rocket" },
  { wrong: /Professor Oak|Prof Oak\b|Professor Carvalho/, right: "Prof. Oak" },
  { wrong: /Pokémon Center\b|Centro Pokemon\b/, right: "Centro Pokémon" },
  { wrong: /Pokébola|Poké Bola|Pokéball/, right: "Poké Ball" },
  { wrong: /Zona Saf[aá]ri/, right: "Safari Zone" },
  { wrong: /\bDay Care\b|\bDaycare\b/, right: "Day-Care" },
  { wrong: /Dicas para Treinadores/, right: "Dicas de Treinador" },
  // a tela do Fame Checker traduz os rótulos das fontes ("Museu de Pewter · Revista Pokémon")
  { wrong: /Revista Pokémon(?! Fan)/, right: "Pokémon Journal", skip: ["fame-checker.json"] },
  { wrong: /Pokémon Journal(?:\\[pnl]|\s)+(?:Especial|Matéria especial):/, right: "Pokémon Journal: Reportagem especial" },
  { wrong: /Treinadores vencedores/, right: "Treinadores vitoriosos" },
  { wrong: /Futuro Campeão/, right: "Futuro campeão" },
];

export function wrongNames(file: string, pt: string): string[] {
  return NAMES.filter((name) => !name.skip?.includes(file) && name.wrong.test(pt)).map((name) => name.right);
}

/** Os tipos em português (GLOSSARY.md). */
const TYPES = new Set(["Normal", "Lutador", "Voador", "Venenoso", "Terrestre", "Pedra", "Inseto", "Fantasma", "Aço", "Fogo", "Água", "Planta", "Elétrico", "Psíquico", "Gelo", "Dragão", "Sombrio"]);

export function wrongTypes(pt: string): string[] {
  return [...pt.matchAll(/\b(?:do|dos|de|o|os) tipos? ([A-ZÀ-Ú]\p{L}*)/gu)].map((match) => match[1]!).filter((type) => !TYPES.has(type));
}

/** TM e HM são "a Máquina Técnica" / "a Máquina Oculta": "a TM39", "recebeu a HM01". */
export function masculineMachine(pt: string): string | undefined {
  return /\b(?:o|O|do|no|ao|pelo|um|esse|este|desse|deste|nesse|neste|seu|meu)\s+(?:TM|HM)\d+/.exec(pt)?.[0];
}

/** O fim da fala sem os códigos de música, fonte e pausa que vêm depois do texto. */
function ending(text: string): string {
  return text.replace(/\{(PLAY_BGM|MUS_|PAUSE|FONT_|RESUME_MUSIC|PLAY_SE|SE_|COLOR|SHADOW|KUN)[^}]*\}/g, "").replace(/(\\[pnl]|\s)+$/, "");
}

export function cutShort(en: string, pt: string): boolean {
  return ending(en).length >= 20 && /[.!?…]["”’)]?$/.test(ending(en)) && !/[.!?…]["”’)»]?$/.test(ending(pt));
}

test("nenhum texto traduzido perde ou troca um placeholder do original ({PLAYER}, {RIVAL}, {STR_VAR_n}...)", () => {
  const found = texts()
    .map((text) => ({ text, diff: placeholderDiff(text.en, text.pt).filter((token) => PLACEHOLDER_EXCEPTIONS[text.file + " " + text.key] !== token) }))
    .filter(({ diff }) => diff.length)
    .map(({ text, diff }) => text.file + " " + text.key + " " + diff.join(","));
  assert.deepEqual(found, []);
});

test("nenhum texto fica em inglês", () => {
  const found: string[] = [];
  for (const text of texts()) {
    const words = englishWords(text.pt);
    if (words.length >= 2) found.push(text.file + " " + text.key + " (" + words.join(", ") + ")");
    // a Ajuda escreve os itens do menu como o jogo ("POKéMON", "PC DO PROF. OAK"); a Trainer Tower é toda em maiúsculas
    if (text.file !== "help-system.json" && text.file !== "trainer-tower.json" && GAME_CAPS.test(text.pt)) found.push(text.file + " " + text.key + " (" + GAME_CAPS.exec(text.pt)![0] + ")");
  }
  assert.deepEqual(found, []);
});

test("os nomes próprios têm uma grafia só (Elite dos Quatro, Hall da Fama, Cartão de Treinador, Route N...)", () => {
  const found = texts().flatMap((text) => wrongNames(text.file, text.pt).map((right) => text.file + " " + text.key + " -> " + right));
  assert.deepEqual(found, []);
});

test("os tipos aparecem com os nomes em português do glossário", () => {
  const found = texts().flatMap((text) => wrongTypes(text.pt).map((type) => text.file + " " + text.key + " tipo " + type));
  assert.deepEqual(found, []);
});

test("TM e HM são femininas (a TM34, recebeu a HM01)", () => {
  const found = texts().flatMap((text) => {
    const hit = masculineMachine(text.pt);
    return hit ? [text.file + " " + text.key + ": " + hit] : [];
  });
  assert.deepEqual(found, []);
});

test("nenhuma fala traduzida termina cortada no meio da frase", () => {
  const found = texts().filter((text) => cutShort(text.en, text.pt)).map((text) => text.file + " " + text.key);
  assert.deepEqual(found, []);
});

test("as falas de treinador em trainers.json são as mesmas de campaign.json", () => {
  const campaign = JSON.parse(readFileSync(path.join(DIR, "campaign.json"), "utf8")) as Record<string, { pt: string }>;
  const trainers = JSON.parse(readFileSync(path.join(DIR, "trainers.json"), "utf8")) as Record<string, { pt: string }>;
  const plain = (text: string): string => ending(text).replace(/\{(PLAY_BGM|MUS_|PAUSE|FONT_|RESUME_MUSIC)[^}]*\}/g, "").replace(/\\[pnl]|\n/g, " ").replace(/\s+/g, " ").trim();
  let compared = 0;
  const found: string[] = [];
  for (const [key, entry] of Object.entries(trainers)) {
    const label = /^firered-leafgreen\.(.+)$/.exec(key)?.[1];
    if (!label || !campaign[label]) continue;
    compared++;
    if (plain(entry.pt) !== plain(campaign[label]!.pt)) found.push(label);
  }
  assert.ok(compared > 1000, "as falas dos treinadores do FRLG estão nos dois arquivos");
  assert.deepEqual(found, []);
});

test("os detectores pegam cada classe de problema e deixam passar o texto certo", () => {
  assert.deepEqual(placeholderDiff("{PLAYER} received TM39 from BROCK.", "Você recebeu a TM39 do Brock."), ["{PLAYER}"]);
  assert.deepEqual(placeholderDiff("{RIVAL}: Gramps!", "{PLAYER}: Vovô!"), ["{PLAYER}", "{RIVAL}"]);
  assert.deepEqual(placeholderDiff("Departed {STR_VAR_2}\\nin {STR_VAR_1}.", "Saiu {DE STR_VAR_2}, em {STR_VAR_1}."), []);
  assert.deepEqual(placeholderDiff("Fine, then! Show me your best!{PLAY_BGM}{MUS_ENCOUNTER_GYM_LEADER}", "Pois bem! Mostre o seu melhor!"), []);
  assert.ok(englishWords("Is your POKéMON dead? Hey! It's alive!").length >= 2);
  assert.ok(englishWords("Your Pokémon don't look dead").length >= 2);
  assert.ok(GAME_CAPS.test("{PLAYER} received the POKéDEX from PROF. OAK."));
  assert.deepEqual(englishWords("Seu Pokémon morreu? Ei! Ele está vivo!"), []);
  assert.deepEqual(wrongNames("campaign.json", "A Elite Four da Liga Pokémon!"), ["Elite dos Quatro"]);
  assert.deepEqual(wrongNames("campaign.json", "Rota 16\\nCeladon City - Fuchsia City"), ["Route N / Sea Route N"]);
  assert.deepEqual(wrongNames("fame-checker.json", "Revista Pokémon"), []);
  assert.deepEqual(wrongNames("campaign.json", "Revista Pokémon Fan\\pSorteio mensal"), []);
  assert.deepEqual(wrongTypes("Mas não adianta nada contra Pokémon do tipo Terra!"), ["Terra"]);
  assert.deepEqual(wrongTypes("São todos tipo Caçadores de Insetos. Pokémon do tipo Terrestre."), []);
  assert.equal(masculineMachine("{PLAYER} recebeu o TM34 do Lt. Surge."), "o TM34");
  assert.equal(masculineMachine("Abra o TM Case e escolha a TM39."), undefined);
  assert.ok(cutShort("Go to the GYM in CERULEAN and test your abilities.", "Vá ao Ginásio de Cerulean e teste as suas"));
  assert.ok(!cutShort("Fine, then! Show me your best!{PLAY_BGM}{MUS_ENCOUNTER_GYM_LEADER}", "Pois bem! Mostre o seu melhor!"));
});
