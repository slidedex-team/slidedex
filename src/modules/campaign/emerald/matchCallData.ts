import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { paths } from "../../../shared/paths.js";

/** As tabelas do Match Call e das revanches (tools/scraper/hoenn/matchCall.ts). */

export interface Rematch {
  /** REMATCH_* */
  id: string;
  /** A primeira batalha e as quatro revanches. */
  trainers: string[];
  map: string;
}

/** Os textos que cada treinador diz: a posição (a partir de 1) na tabela de cada assunto. */
export interface Caller {
  trainer: string;
  /** Um selvagem, uma derrota e uma vitória. */
  battle: [number, number, number];
  personal: number;
  streak: number;
  same: number;
  different: number;
}

export type Topic = "wild" | "negative" | "positive" | "same" | "different" | "personal" | "streak" | "record" | "dome" | "pike" | "pyramid";
export type CallVar = "trainer-name" | "map-name" | "species-in-route" | "species-in-party" | "facility-name" | "frontier-streak";

export interface Contact {
  id: string;
  type: "npc" | "trainer" | "wally" | "birch" | "rival" | "leader";
  section?: string;
  flag?: string;
  /** O sexo do jogador que tem este rival. */
  gender?: "male" | "female";
  rematch?: string;
  desc: string;
  name?: string;
  texts?: { text: string; when?: string; set?: string }[];
  /** Wally: onde ele está até cada flag. */
  places?: { flag?: string; section?: string }[];
}

interface MatchCallFile {
  rematches: Rematch[];
  callers: Caller[];
  topics: Record<Topic, { text: string; vars: CallVar[] }[]>;
  specials: Contact[];
  check: Record<string, { flag?: string; texts: [string, string, string, string] }[]>;
  texts: Record<string, string>;
}

const file = path.join(paths.generatedData, "hoenn", "match-call.json");
const EMPTY: MatchCallFile = { rematches: [], callers: [], topics: { wild: [], negative: [], positive: [], same: [], different: [], personal: [], streak: [], record: [], dome: [], pike: [], pyramid: [] }, specials: [], check: {}, texts: {} };
export const MATCH_CALL: MatchCallFile = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as MatchCallFile) : EMPTY;

/** A página VER DADOS, os nomes e as descrições dos contatos entram em world.texts. */
export function addMatchCallTexts(texts: Record<string, string>, translated: Record<string, { pt?: string }>): void {
  for (const [label, en] of Object.entries(MATCH_CALL.texts)) texts[label] = translated[label]?.pt ?? en;
}
