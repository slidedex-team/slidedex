import type { SummaryVersionGroup } from "./assets.js";

// Textos impressos da tela de resumo em pt-BR (src/strings.c dos decomps). O que já vem desenhado nos tiles do
// fundo fica como no jogo: no FRLG "No", "NAME", "TYPE", "OT", "IDNo", "ITEM", "TRAINER MEMO", "HP"…"SPEED", "EXP.",
// "ABILITY", "POWER", "ACCURACY" e "EFFECT"; no Emerald "PROFILE", "ABILITY", "TRAINER MEMO", "ITEM", "RIBBON",
// "STATS", "EXP.", "MOVES", "EFFECT" e "DESCRIPTION". Os ícones de tipo também são gráficos do jogo (em inglês).
// Naturezas, golpes, itens e lugares chegam prontos na entrada. ã/õ perdem o til na fonte do jogo (CHAR_FALLBACKS).
// Marcação extra além da de battle-render/font.ts: {PP} e {ID} (glifos F9 06 / F9 07) e, nos controles do FRLG,
// os ícones do teclado {A_BUTTON}, {DPAD_LEFT}, {DPAD_RIGHT}, {DPAD_UPDOWN} e {DPAD_LEFTRIGHT}.

export type SummaryMemoOrigin = "met" | "hatched" | "trade" | "fateful";

export interface SummaryMemoInput {
  /** Nome da natureza como o jogo mostra (gNatureNamePointers, ex.: "DOCILE"). */
  nature: string;
  /** Nível de encontro (metLevel 0 vira 5, EGG_HATCH_LEVEL). */
  level: number;
  /** Nome do lugar; null = "algum lugar" (Emerald, MAPSEC_NONE) ou "uma troca" (FRLG, fora de Kanto/Sevii). */
  location: string | null;
  origin: SummaryMemoOrigin;
}

/** Trecho do memo; highlight = cor da natureza/nível/lugar do Emerald ({COLOR LIGHT_RED}{SHADOW GREEN}). */
export interface SummaryMemoPart {
  text: string;
  highlight?: boolean;
}

export interface SummaryText {
  /** FRLG: gText_PokeSum_PageName_*; Emerald: gText_PkmnInfo, gText_PkmnSkills, gText_BattleMoves, gText_ContestMoves. */
  pageInfo: string;
  pageSkills: string;
  pageMoves: string;
  pageContestMoves: string;
  /** FRLG: gText_PokeSum_Controls_* (FONT_SMALL, alinhados à direita em 0x54). */
  controlsPageCancel: string;
  controlsPage: string;
  controlsPageDetail: string;
  controlsPickSwitch: string;
  /** gText_PokeSum_ExpPoints / gText_ExpPoints e gText_PokeSum_NextLv / gText_NextLv. */
  expPoints: string;
  nextLv: string;
  /** gText_PokeSum_Item_None / gText_None (item e fitas). */
  noItem: string;
  noRibbons: string;
  /** gText_RibbonsVar1 ("RIBBONS: {STR_VAR_1}"). */
  ribbons: (count: string) => string;
  /** gFameCheckerText_Cancel (FRLG) / gText_Cancel (Emerald): 5º item da lista de golpes. */
  cancel: string;
  /** Emerald: gText_Cancel2, gText_Info e gText_Switch (janelas do botão A no canto). */
  promptCancel: string;
  promptInfo: string;
  promptSwitch: string;
  /** Emerald: gText_TypeSlash, gText_OTSlash. */
  typeSlash: string;
  otSlash: string;
  /** Emerald: gText_HP4, gText_Attack3, gText_Defense3, gText_SpAtk4, gText_SpDef4, gText_Speed2. */
  hp: string;
  attack: string;
  defense: string;
  spAtk: string;
  spDef: string;
  speed: string;
  /** Emerald: gText_Status, gText_Power, gText_Accuracy2, gText_Appeal, gText_Jam. */
  status: string;
  power: string;
  accuracy: string;
  appeal: string;
  jam: string;
  /** FRLG sEggHatchTimeTexts (muito tempo, algum tempo, em breve, quase) e sEggOriginTexts. */
  eggHatch: [string, string, string, string];
  eggOrigin: Record<"daycare" | "traveling-man", string>;
  /** Memo do treinador (FRLG: gText_PokeSum_Met/Hatched/MetInATrade/FatefulEncounterMet; Emerald: gText_XNature*). */
  memo: (memo: SummaryMemoInput) => SummaryMemoPart[];
}

const COMMON = {
  pageInfo: "DADOS POKéMON",
  pageSkills: "ATRIBUTOS",
  pageMoves: "GOLPES",
  pageContestMoves: "GOLPES CONTEST",
  controlsPageCancel: "{DPAD_RIGHT}PÁG. {A_BUTTON}SAIR",
  controlsPage: "{DPAD_LEFTRIGHT}PÁG.",
  controlsPageDetail: "{DPAD_LEFT}PÁG. {A_BUTTON}VER",
  controlsPickSwitch: "{DPAD_UPDOWN}ESCOLHER {A_BUTTON}TROCAR",
  expPoints: "PONTOS EXP.",
  nextLv: "PRÓX. NV.",
  noItem: "NENHUM",
  noRibbons: "NENHUMA",
  ribbons: (count: string) => "FITAS: " + count,
  cancel: "CANCELAR",
  promptCancel: "SAIR",
  promptInfo: "VER",
  promptSwitch: "TROCAR",
  typeSlash: "TIPO/",
  otSlash: "TO/",
  hp: "PS",
  attack: "ATAQUE",
  defense: "DEFESA",
  spAtk: "AT.ESP.",
  spDef: "DF.ESP.",
  speed: "VELOC.",
  status: "STATUS",
  power: "PODER",
  accuracy: "PRECISÃO",
  appeal: "APELO",
  jam: "ATRAP.",
  eggHatch: [
    "Parece que este Ovo\nvai demorar muito\npara chocar.",
    "O que será que vai\nsair daqui? Ainda\nvai demorar.",
    "Às vezes ele se\nmexe. Deve chocar\nem breve.",
    "Está fazendo sons.\nJá está quase\nchocando!",
  ],
  eggOrigin: {
    daycare: "Um Ovo de Pokémon estranho\nachado pelo casal da Day-Care.",
    "traveling-man": "Um Ovo de Pokémon estranho\nobtido de um viajante.",
  },
} satisfies Omit<SummaryText, "memo">;

// pokefirered PokeSum_PrintTrainerMemo_Mon_HeldByOT: natureza na 1ª linha, encontro na 2ª (e 3ª).
function frlgMemo({ nature, level, location, origin }: SummaryMemoInput): SummaryMemoPart[] {
  const place = location ?? "uma troca";
  const lines = ["Natureza " + nature + "."];
  if (origin === "trade") lines.push("Obtido em uma troca.");
  else if (origin === "fateful") lines.push("Obtido num encontro fatídico", "no nv. " + level + ".");
  else if (origin === "hatched") lines.push("Chocado em " + place, "no nv. " + level + ".");
  else lines.push("Encontrado em " + place + " no nv. " + level + ".");
  return [{ text: lines.join("\n") }];
}

// pokeemerald BufferMonTrainerMemo: natureza, nível e lugar com sMemoNatureTextColor; MAPSEC_NONE vira "Somewhere".
function emeraldMemo({ nature, level, location, origin }: SummaryMemoInput): SummaryMemoPart[] {
  const parts: SummaryMemoPart[] = [{ text: "Natureza " }, { text: nature, highlight: true }];
  if (origin === "trade") return [...parts, { text: ",\nobtido em uma troca." }];
  if (origin === "fateful") return [...parts, { text: ",\nobtido num encontro\nfatídico no nv. " }, { text: String(level), highlight: true }, { text: "." }];
  const verb = origin === "hatched" ? "chocado" : "encontrado";
  if (location === null) return [...parts, { text: ",\n" + verb + " em algum lugar\nno nv. " }, { text: String(level), highlight: true }, { text: "." }];
  return [...parts, { text: ",\n" + verb + " no nv. " }, { text: String(level), highlight: true }, { text: ",\n" }, { text: location, highlight: true }, { text: "." }];
}

export const SUMMARY_TEXT: Record<SummaryVersionGroup, SummaryText> = {
  "firered-leafgreen": { ...COMMON, memo: frlgMemo },
  emerald: { ...COMMON, memo: emeraldMemo },
};
