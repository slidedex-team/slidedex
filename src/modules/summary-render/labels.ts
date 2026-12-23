import type { SummaryVersionGroup } from "./assets.js";

// Textos impressos da tela de resumo em pt-BR (src/strings.c dos decomps). O que vem desenhado em inglês nos tiles
// do fundo (no FRLG "NAME", "TYPE", "OT", "ATTACK"…, no Emerald "PROFILE", "ABILITY", "RIBBON", "STATS", "MOVES"…) e
// os ícones de tipo e de concurso são apagados e escritos de novo em português em ptLabels.ts.
// Naturezas, golpes, itens e lugares chegam prontos na entrada. ã/õ perdem o til na fonte do jogo (CHAR_FALLBACKS).
// Marcação extra além da de battle-render/font.ts: {PP} e {ID} (glifos F9 06 / F9 07). Os controles do GBA
// (gText_PokeSum_Controls_*, as janelas do botão A do Emerald e o CANCEL da lista de golpes) não entram: no Discord são
// os botões da mensagem.

export type SummaryMemoOrigin = "met" | "hatched" | "trade" | "fateful";

/** De onde veio o ovo: o casal da Day-Care, um viajante, as fontes termais (Lavaridge), uma troca ou o "lugar legal". */
export type SummaryEggOrigin = "daycare" | "traveling-man" | "hot-springs" | "trade" | "fateful";

export interface SummaryMemoInput {
  /** Nome da natureza como o jogo mostra (gNatureNamePointers, ex.: "DOCILE"). */
  nature: string;
  /** Nível de encontro (metLevel 0 vira 5, EGG_HATCH_LEVEL). */
  level: number;
  /** Nome do lugar; null = "algum lugar" (Emerald, MAPSEC_NONE) ou "uma troca" (FRLG, fora de Kanto/Sevii). */
  location: string | null;
  origin: SummaryMemoOrigin;
  /** PokeSum_PrintTrainerMemo_Mon_NotHeldByOT: o Pokémon é de outro treinador (o OT ID não é o do dono). */
  notHeldByOt?: boolean;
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
  /** gText_PokeSum_ExpPoints / gText_ExpPoints e gText_PokeSum_NextLv / gText_NextLv. */
  expPoints: string;
  nextLv: string;
  /** gText_PokeSum_Item_None / gText_None (item e fitas). */
  noItem: string;
  noRibbons: string;
  /** gText_RibbonsVar1 ("RIBBONS: {STR_VAR_1}"). */
  ribbons: (count: string) => string;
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
  eggOrigin: Record<SummaryEggOrigin, string>;
  /** Memo do treinador (FRLG: gText_PokeSum_Met/Hatched/MetInATrade/FatefulEncounterMet; Emerald: gText_XNature*). */
  memo: (memo: SummaryMemoInput) => SummaryMemoPart[];
}

const COMMON = {
  pageInfo: "DADOS POKéMON",
  pageSkills: "ATRIBUTOS",
  pageMoves: "GOLPES",
  pageContestMoves: "GOLPES CONTEST",
  expPoints: "PONTOS EXP.",
  nextLv: "PRÓX. NV.",
  noItem: "NENHUM",
  noRibbons: "NENHUMA",
  ribbons: (count: string) => "FITAS: " + count,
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
    "hot-springs": "Um Ovo de Pokémon obtido\nnas fontes termais.",
    trade: "Um Ovo de Pokémon peculiar\nobtido em uma troca.",
    fateful: "Um Ovo de Pokémon peculiar\nobtido no lugar legal.",
  },
} satisfies Omit<SummaryText, "memo">;

// pokefirered PokeSum_PrintTrainerMemo_Mon_HeldByOT: natureza na 1ª linha, encontro na 2ª (e 3ª).
// PokeSum_PrintTrainerMemo_Mon_NotHeldByOT (pokemon_summary_screen.c:2684): fora de Kanto e Sevii, gText_PokeSum_MetInATrade;
// em Kanto e Sevii, gText_PokeSum_ApparentlyMet com o lugar (também no chocado, nv. 5); o encontro fatídico fica igual.
function frlgMemo({ nature, level, location, origin, notHeldByOt }: SummaryMemoInput): SummaryMemoPart[] {
  const place = location ?? "uma troca";
  const lines = ["Natureza " + nature + "."];
  if (origin === "trade") lines.push("Obtido em uma troca.");
  else if (origin === "fateful") lines.push("Obtido num encontro fatídico", "no nv. " + level + ".");
  else if (notHeldByOt && location === null) lines.push("Obtido em uma troca.");
  else if (notHeldByOt) lines.push("Aparentemente encontrado em", place + " no nv. " + level + ".");
  else if (origin === "hatched") lines.push("Chocado em " + place, "no nv. " + level + ".");
  else lines.push("Encontrado em " + place + " no nv. " + level + ".");
  return [{ text: lines.join("\n") }];
}

// pokeemerald BufferMonTrainerMemo: natureza, nível e lugar com sMemoNatureTextColor; MAPSEC_NONE vira "Somewhere".
function emeraldMemo({ nature, level, location, origin, notHeldByOt }: SummaryMemoInput): SummaryMemoPart[] {
  const parts: SummaryMemoPart[] = [{ text: "Natureza " }, { text: nature, highlight: true }];
  if (origin === "trade" || (notHeldByOt && origin !== "fateful" && location === null)) return [...parts, { text: ",\nobtido em uma troca." }];
  if (origin === "fateful") return [...parts, { text: ",\nobtido num encontro\nfatídico no nv. " }, { text: String(level), highlight: true }, { text: "." }];
  // gText_XNatureProbablyMetAt: quem tem outro OT
  const verb = notHeldByOt ? "talvez encontrado" : origin === "hatched" ? "chocado" : "encontrado";
  if (location === null) return [...parts, { text: ",\n" + verb + " em algum lugar\nno nv. " }, { text: String(level), highlight: true }, { text: "." }];
  return [...parts, { text: ",\n" + verb + " no nv. " }, { text: String(level), highlight: true }, { text: ",\n" }, { text: location, highlight: true }, { text: "." }];
}

export const SUMMARY_TEXT: Record<SummaryVersionGroup, SummaryText> = {
  "firered-leafgreen": { ...COMMON, memo: frlgMemo },
  emerald: { ...COMMON, memo: emeraldMemo },
};

// Descrições dos efeitos de concurso (gContestEffectDescriptionPointers do pokeemerald) em pt-BR; o texto quebra em
// duas linhas sozinho (wrapText).
export const CONTEST_EFFECT_TEXT: Record<string, string> = {
  CONTEST_EFFECT_HIGHLY_APPEALING: "Um golpe de grande apelo.",
  CONTEST_EFFECT_USER_MORE_EASILY_STARTLED: "Depois deste golpe, o usuário se assusta mais fácil.",
  CONTEST_EFFECT_GREAT_APPEAL_BUT_NO_MORE_MOVES: "Grande apelo, mas não deixa fazer outros até o fim.",
  CONTEST_EFFECT_REPETITION_NOT_BORING: "Pode ser repetido sem entediar o JUIZ.",
  CONTEST_EFFECT_AVOID_STARTLE_ONCE: "Evita uma vez ser assustado pelos outros.",
  CONTEST_EFFECT_AVOID_STARTLE: "Evita ser assustado pelos outros.",
  CONTEST_EFFECT_AVOID_STARTLE_SLIGHTLY: "Evita um pouco ser assustado pelos outros.",
  CONTEST_EFFECT_USER_LESS_EASILY_STARTLED: "Depois deste golpe, o usuário se assusta menos.",
  CONTEST_EFFECT_STARTLE_FRONT_MON: "Assusta um pouco o POKéMON da frente.",
  CONTEST_EFFECT_SLIGHTLY_STARTLE_PREV_MONS: "Assusta um pouco quem já fez seu apelo.",
  CONTEST_EFFECT_STARTLE_PREV_MON: "Assusta o POKéMON que se apresentou antes.",
  CONTEST_EFFECT_STARTLE_PREV_MONS: "Assusta todos os POKéMON que já se apresentaram.",
  CONTEST_EFFECT_BADLY_STARTLE_FRONT_MON: "Assusta muito o POKéMON da frente.",
  CONTEST_EFFECT_BADLY_STARTLE_PREV_MONS: "Assusta muito quem já fez seu apelo.",
  CONTEST_EFFECT_STARTLE_PREV_MON_2: "Assusta o POKéMON que se apresentou antes.",
  CONTEST_EFFECT_STARTLE_PREV_MONS_2: "Assusta todos os POKéMON que já se apresentaram.",
  CONTEST_EFFECT_SHIFT_JUDGE_ATTENTION: "Tira dos outros a atenção do JUIZ.",
  CONTEST_EFFECT_STARTLE_MON_WITH_JUDGES_ATTENTION: "Assusta o POKéMON que tem a atenção do JUIZ.",
  CONTEST_EFFECT_JAMS_OTHERS_BUT_MISS_ONE_TURN: "Atrapalha os outros, mas perde um turno de apelos.",
  CONTEST_EFFECT_STARTLE_MONS_SAME_TYPE_APPEAL: "Assusta quem fez um apelo do mesmo tipo.",
  CONTEST_EFFECT_STARTLE_MONS_COOL_APPEAL: "Assusta muito quem fez apelos de ESTILO.",
  CONTEST_EFFECT_STARTLE_MONS_BEAUTY_APPEAL: "Assusta muito quem fez apelos de BELEZA.",
  CONTEST_EFFECT_STARTLE_MONS_CUTE_APPEAL: "Assusta muito quem fez apelos de FOFURA.",
  CONTEST_EFFECT_STARTLE_MONS_SMART_APPEAL: "Assusta muito quem fez apelos de ESPERTEZA.",
  CONTEST_EFFECT_STARTLE_MONS_TOUGH_APPEAL: "Assusta muito quem fez apelos de FORÇA.",
  CONTEST_EFFECT_MAKE_FOLLOWING_MON_NERVOUS: "Deixa nervoso um POKéMON que vem depois.",
  CONTEST_EFFECT_MAKE_FOLLOWING_MONS_NERVOUS: "Deixa nervosos todos os POKéMON que vêm depois.",
  CONTEST_EFFECT_WORSEN_CONDITION_OF_PREV_MONS: "Piora a condição de quem já fez seu apelo.",
  CONTEST_EFFECT_BADLY_STARTLES_MONS_IN_GOOD_CONDITION: "Assusta muito os POKéMON em boa condição.",
  CONTEST_EFFECT_BETTER_IF_FIRST: "O apelo funciona muito bem se for o primeiro.",
  CONTEST_EFFECT_BETTER_IF_LAST: "O apelo funciona muito bem se for o último.",
  CONTEST_EFFECT_APPEAL_AS_GOOD_AS_PREV_ONES: "Faz um apelo tão bom quanto os anteriores.",
  CONTEST_EFFECT_APPEAL_AS_GOOD_AS_PREV_ONE: "Faz um apelo tão bom quanto o anterior.",
  CONTEST_EFFECT_BETTER_WHEN_LATER: "O apelo fica melhor quanto mais tarde for feito.",
  CONTEST_EFFECT_QUALITY_DEPENDS_ON_TIMING: "A qualidade do apelo depende do momento.",
  CONTEST_EFFECT_BETTER_IF_SAME_TYPE: "Funciona bem se for do mesmo tipo do anterior.",
  CONTEST_EFFECT_BETTER_IF_DIFF_TYPE: "Funciona bem se o tipo for diferente do anterior.",
  CONTEST_EFFECT_AFFECTED_BY_PREV_APPEAL: "Depende de como foi o apelo da frente.",
  CONTEST_EFFECT_IMPROVE_CONDITION_PREVENT_NERVOUSNESS: "Melhora a condição do usuário e evita o nervosismo.",
  CONTEST_EFFECT_BETTER_WITH_GOOD_CONDITION: "Funciona bem se o usuário estiver em boa condição.",
  CONTEST_EFFECT_NEXT_APPEAL_EARLIER: "O próximo apelo pode vir mais cedo no turno seguinte.",
  CONTEST_EFFECT_NEXT_APPEAL_LATER: "O próximo apelo pode vir mais tarde no turno seguinte.",
  CONTEST_EFFECT_MAKE_SCRAMBLING_TURN_ORDER_EASIER: "Facilita embaralhar a ordem do próximo turno.",
  CONTEST_EFFECT_SCRAMBLE_NEXT_TURN_ORDER: "Embaralha a ordem dos apelos no próximo turno.",
  CONTEST_EFFECT_EXCITE_AUDIENCE_IN_ANY_CONTEST: "Um apelo que anima a plateia em qualquer CONTEST.",
  CONTEST_EFFECT_BADLY_STARTLE_MONS_WITH_GOOD_APPEALS: "Assusta muito todos que fizeram bons apelos.",
  CONTEST_EFFECT_BETTER_WHEN_AUDIENCE_EXCITED: "Funciona melhor quanto mais animada a plateia.",
  CONTEST_EFFECT_DONT_EXCITE_AUDIENCE: "Impede a plateia de se animar por um tempo.",
};
