import type { TrainerTextRefs } from "../../../src/domain/trainers/types.js";

/** Um bloco de script: as linhas entre um label (`Label::`) e o próximo. */
export interface ScriptBlock {
  label: string;
  file: string;
  lines: string[];
  /** Label seguinte no mesmo arquivo (o script "cai" nele se o bloco não terminar com end/return/goto). */
  next: string | null;
}

export interface TrainerBattleCall {
  macro: string;
  trainer: string;
  label: string;
  file: string;
  line: number;
  texts: TrainerTextRefs;
  /** Script chamado depois da vitória (event_script de trainerbattle_single/double, CONTINUE_SCRIPT). */
  continueScript: string | null;
}

export interface ScriptIndex {
  blocks: Map<string, ScriptBlock>;
  texts: Map<string, string>;
  battles: TrainerBattleCall[];
}

const LABEL = /^([A-Za-z_]\w*):{1,2}(?:\s*@.*)?$/;
const STRING_LINE = /^\s*\.string\s+"((?:[^"\\]|\\.)*)"/;
const BLOCK_END = /^\s*(end|return|releaseall_end|goto\s+\w+|waitstate)\b/;

/** Divide os .inc de script/texto (data/maps/*, data/scripts/*, data/text/*) em blocos e textos por label. */
export function indexScripts(files: ReadonlyMap<string, string>): ScriptIndex {
  const blocks = new Map<string, ScriptBlock>();
  const texts = new Map<string, string>();
  const battles: TrainerBattleCall[] = [];
  for (const [file, source] of files) {
    let current: ScriptBlock | null = null;
    // rótulos seguidos são o mesmo texto (Route111_Text_1ABF50, Route118_Text_1ABF50... no pokeruby)
    let shared: string[] = [];
    let lineNumber = 0;
    for (const raw of source.split(/\r?\n/)) {
      lineNumber++;
      const label = LABEL.exec(raw);
      if (label) {
        const block: ScriptBlock = { label: label[1]!, file, lines: [], next: null };
        if (current) current.next = block.label;
        shared = current && !current.lines.length && !texts.has(current.label) ? [...shared, block.label] : [block.label];
        if (!blocks.has(block.label)) blocks.set(block.label, block);
        current = block;
        continue;
      }
      if (!current) continue;
      const string = STRING_LINE.exec(raw);
      if (string) {
        for (const name of shared) texts.set(name, (texts.get(name) ?? "") + string[1]!);
        continue;
      }
      const line = raw.replace(/@.*$/, "").trim();
      if (!line) continue;
      current.lines.push(line);
      const battle = parseTrainerBattle(line);
      if (battle) battles.push({ ...battle, label: current.label, file, line: lineNumber });
    }
  }
  return { blocks, texts, battles };
}

function args(line: string, macro: string): string[] {
  return line
    .slice(macro.length)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

const isLabel = (value: string | undefined): value is string => value !== undefined && /^[A-Za-z_]\w*$/.test(value) && !/^[A-Z0-9_]+$/.test(value);

/** Macros de asm/macros/event.inc (trainerbattle_*) e o trainerbattle cru com TRAINER_BATTLE_*. */
export function parseTrainerBattle(line: string): Omit<TrainerBattleCall, "label" | "file" | "line"> | null {
  const macro = /^(trainerbattle\w*)\s/.exec(line)?.[1];
  if (!macro) return null;
  const a = args(line, macro);
  const texts: TrainerTextRefs = {};
  let trainer = a[0] ?? "";
  let continueScript: string | null = null;
  switch (macro) {
    case "trainerbattle_single":
      texts.intro = a[1];
      texts.defeat = a[2];
      if (isLabel(a[3])) continueScript = a[3];
      break;
    case "trainerbattle_double":
      texts.intro = a[1];
      texts.defeat = a[2];
      texts.notEnoughMons = a[3];
      if (isLabel(a[4])) continueScript = a[4];
      break;
    case "trainerbattle_rematch":
      texts.intro = a[1];
      texts.defeat = a[2];
      break;
    case "trainerbattle_rematch_double":
      texts.intro = a[1];
      texts.defeat = a[2];
      texts.notEnoughMons = a[3];
      break;
    case "trainerbattle_no_intro":
      texts.defeat = a[1];
      break;
    case "trainerbattle_earlyrival":
      texts.defeat = a[2];
      texts.victory = a[3];
      break;
    case "trainerbattle": {
      const type = a[0] ?? "";
      trainer = a[1] ?? "";
      const pointers = a.slice(3);
      if (type.includes("NO_INTRO")) texts.defeat = pointers[0];
      else if (type === "TRAINER_BATTLE_EARLY_RIVAL") {
        texts.defeat = pointers[0];
        texts.victory = pointers[1];
      } else {
        texts.intro = pointers[0];
        texts.defeat = pointers[1];
        if (type.includes("DOUBLE")) {
          texts.notEnoughMons = pointers[2];
          if (isLabel(pointers[3])) continueScript = pointers[3];
        } else if (isLabel(pointers[2])) continueScript = pointers[2];
      }
      break;
    }
    default:
      return null;
  }
  for (const key of Object.keys(texts) as (keyof TrainerTextRefs)[]) if (!isLabel(texts[key])) delete texts[key];
  return { macro, trainer, texts, continueScript };
}

/** Alvos de goto/call (incluindo *_if_* e case de switch) de uma linha de script. */
export function jumpTargets(line: string): string[] {
  const match = /^(goto|call|goto_if_\w+|call_if_\w+|case)\b(.*)$/.exec(line);
  if (!match) return [];
  return args(match[2]!, "").filter(isLabel);
}

/**
 * pokefirered: os scripts dos treinadores comuns (Route3_EventScript_Ben e afins), chamados pelo object event do mapa.
 * pokeruby: as cenas de Mt. Chimney e do alto de Mt. Pyre.
 */
const TRAINER_SCRIPTS = new Set(["data/scripts/trainers.inc", "data/scripts/magma_chimney.inc", "data/scripts/magma_summit.inc"]);

export interface ReachedBattle {
  call: TrainerBattleCall;
  /** Valor de VAR_STARTER_MON que leva a esta batalha (goto_if_eq/call_if_eq/switch). */
  starter?: number;
}

/**
 * Batalhas alcançáveis a partir de um script de object event / coord event, seguindo goto/call e
 * a queda para o label seguinte, só por labels de data/maps e de data/scripts/trainers.inc (onde o FRLG guarda a batalha
 * dos treinadores de rota). Os outros scripts comuns de data/scripts levam a todo lugar.
 */
export function reachableBattles(index: ScriptIndex, start: string, battlesByLabel: Map<string, TrainerBattleCall[]>, maxDepth = 4): ReachedBattle[] {
  const found: ReachedBattle[] = [];
  const seen = new Set<string>();
  const visit = (label: string, depth: number, starter: number | undefined) => {
    const key = `${label}:${starter ?? ""}`;
    if (seen.has(key) || depth > maxDepth) return;
    seen.add(key);
    const block = index.blocks.get(label);
    if (!block || !(block.file.startsWith("data/maps/") || TRAINER_SCRIPTS.has(block.file))) return;
    for (const call of battlesByLabel.get(label) ?? []) found.push(starter === undefined ? { call } : { call, starter });
    let switchOnStarter = false;
    let ended = false;
    for (const line of block.lines) {
      if (/^switch\s+VAR_STARTER_MON\b/.test(line)) switchOnStarter = true;
      else if (/^switch\b/.test(line)) switchOnStarter = false;
      let branchStarter = starter;
      const conditional = /^(?:goto|call)_if_eq\s+VAR_STARTER_MON\s*,\s*(\d+)\s*,/.exec(line);
      if (conditional) branchStarter = Number(conditional[1]);
      const caseMatch = /^case\s+(\d+)\s*,/.exec(line);
      if (caseMatch && switchOnStarter) branchStarter = Number(caseMatch[1]);
      for (const target of jumpTargets(line)) visit(target, depth + 1, branchStarter);
      if (BLOCK_END.test(line)) {
        ended = true;
        break;
      }
    }
    if (!ended && block.next) visit(block.next, depth + 1, starter);
  };
  visit(start, 0, undefined);
  return found;
}

function battleLineIndex(lines: readonly string[], trainer: string): number {
  return lines.findIndex((line) => parseTrainerBattle(line)?.trainer === trainer);
}

/**
 * Texto pós-batalha: a primeira msgbox depois do trainerbattle no mesmo bloco (seguindo goto incondicional),
 * que é o padrão `trainerbattle_single ...` + `msgbox X_PostBattle, MSGBOX_AUTOCLOSE` dos mapas.
 */
export function postBattleText(index: ScriptIndex, call: TrainerBattleCall): string | undefined {
  const block = index.blocks.get(call.label);
  if (!block) return undefined;
  const scan = (lines: readonly string[], depth: number): string | undefined => {
    for (const line of lines) {
      const msg = /^msgbox\s+(\w+)/.exec(line);
      if (msg) return msg[1];
      if (/^(end|return|release|releaseall)\b/.test(line) || parseTrainerBattle(line)) return undefined;
      const jump = /^goto\s+(\w+)/.exec(line);
      if (jump) {
        const target = index.blocks.get(jump[1]!);
        return target && depth < 2 ? scan(target.lines, depth + 1) : undefined;
      }
    }
    return undefined;
  };
  return scan(block.lines.slice(battleLineIndex(block.lines, call.trainer) + 1), 0);
}

/** Intro de batalhas sem texto de intro (trainerbattle_no_intro): a última msgbox antes do trainerbattle no mesmo bloco. */
export function introBeforeBattle(index: ScriptIndex, call: TrainerBattleCall): string | undefined {
  const block = index.blocks.get(call.label);
  if (!block) return undefined;
  for (let i = battleLineIndex(block.lines, call.trainer) - 1; i >= 0; i--) {
    const line = block.lines[i]!;
    const msg = /^msgbox\s+(\w+)/.exec(line);
    if (msg) return msg[1];
    if (/^(trainerbattle\w*|goto|end|return)\b/.test(line)) return undefined;
  }
  return undefined;
}

const KEPT_PLACEHOLDERS = new Set(["PLAYER", "RIVAL", "STR_VAR_1", "STR_VAR_2", "STR_VAR_3", "EVIL_TEAM"]);

/**
 * Texto do jogo (.string) para exibição: \p vira quebra de linha (nova caixa de texto), \n e \l viram espaço,
 * {PLAYER}/{RIVAL}/{STR_VAR_n} ficam como placeholders, {PKMN} vira "PKMN" e os demais códigos de controle
 * (música, pausa, fonte, cor) somem.
 */
export function cleanGameText(raw: string): string {
  return raw
    .replace(/\$$/, "")
    .replace(/\{([A-Z0-9_]+)(?:\s+[^}]*)?\}/g, (all, code: string) => {
      if (KEPT_PLACEHOLDERS.has(code)) return all;
      if (code === "PKMN") return "PKMN";
      return "";
    })
    .replace(/\\p/g, "\n")
    .replace(/\\[nl]/g, " ")
    .replace(/\\"/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}
