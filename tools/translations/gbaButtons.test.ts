import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { TEACHY_TV_PROGRAMS } from "../../src/modules/items/teachyTv.js";
import { paths } from "../../src/shared/paths.js";

/**
 * No Discord não há botões do GBA: os textos que o bot mostra (diálogos dos scripts, placas, NPCs que explicam os
 * controles, minijogos) falam dos botões e menus da mensagem, nunca de apertar A, B, L, R, START, SELECT ou o direcional.
 */
const GBA_BUTTON = [
  /\bbot(ão|ões) (A|B|L|R)\b/i,
  /\b(START|SELECT|Start|Select)\b/,
  /\b(aperte|apertar|apertando|pressione|pressionar)\b[^.!?\\]{0,20}\b(A|B|L|R)\b/i,
  /\{(A|B|L|R|START|SELECT)_BUTTON\}|\{DPAD/,
  /direcional|cruz de controle|\bControl Pad\b/i,
];

export function gbaButtonMention(text: string): RegExp | undefined {
  return GBA_BUTTON.find((pattern) => pattern.test(text));
}

// help-system.json, fame-checker.json e quest-log.json são das telas da Ajuda, do Fame Checker e do Quest Log
const SKIP = new Set(["help-system.json", "fame-checker.json", "quest-log.json"]);

test("as traduções dos scripts não mandam apertar botões do GBA", () => {
  const dir = path.join(paths.translations, "pt-BR");
  const found: string[] = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".json") && !SKIP.has(name))) {
    const walk = (node: unknown, key: string): void => {
      if (!node || typeof node !== "object") return;
      const entry = node as { pt?: unknown };
      if (typeof entry.pt === "string") {
        const hit = gbaButtonMention(entry.pt);
        if (hit) found.push(file + " " + key + ": " + entry.pt.slice(0, 80));
        return;
      }
      for (const [child, value] of Object.entries(node)) walk(value, key ? key + "." + child : child);
    };
    walk(JSON.parse(readFileSync(path.join(dir, file), "utf8")), "");
  }
  assert.deepEqual(found, []);
});

test("as dicas de treinador adaptadas falam do Discord (📋 Menu, Pular!, Esquerda/Meio/Direita)", () => {
  const campaign = JSON.parse(readFileSync(path.join(paths.translations, "pt-BR", "campaign.json"), "utf8")) as Record<string, { pt: string }>;
  assert.match(campaign.SafariZone_Center_Text_PressStartToCheckTime!.pt, /📋 Menu/);
  assert.match(campaign.Text_PokemonJumpInfo!.pt, /Pular!/);
  assert.match(campaign.Text_DodrioBerryPickingInfo!.pt, /Esquerda, Meio e Direita/);
});

test("a Teachy TV não manda apertar botões do GBA", () => {
  const lines = TEACHY_TV_PROGRAMS.flatMap((program) => [program.label, ...program.pages.flat()]);
  assert.deepEqual(lines.filter((line) => gbaButtonMention(line) || /apertar um botão/.test(line)), []);
});

test("o detector pega as frases do GBA e deixa as do Discord", () => {
  for (const text of ["Aperte o botão B para ficar parado", "Aperte Start para ver o tempo", "Use Select para trocar", "botão direcional {PLUS}", "{A_BUTTON}OK"]) assert.ok(gbaButtonMention(text), text);
  for (const text of ["Abra o 📋 Menu para ver o tempo", "com o botão “Pular!”", "Vamos apertar!", "Use os botões Esquerda, Meio e Direita"]) assert.equal(gbaButtonMention(text), undefined, text);
});
