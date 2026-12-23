import { formatText, getVar, hasFlag, trainerFlag } from "../modules/campaign/script.js";
import { newGame, type CampaignState } from "../modules/campaign/state.js";
import type { World } from "../modules/campaign/world.js";
import type { Catalog } from "./catalog.js";
import type { IconName } from "./icons.js";

/** Um passo do que acontece ao interagir: fala, pergunta ou ação (item, Pokémon, cura, loja…). */
export interface Step {
  kind: "say" | "ask" | "do";
  text: string;
  icon?: IconName;
  link?: string;
}

/** Uma situação: em que momento ou com qual resposta, e o que acontece. */
export interface Case {
  when: string[];
  steps: Step[];
}

export interface Interaction {
  actions: (Step & { when: string[] })[];
  cases: Case[];
}

interface Condition {
  yes?: string;
  no?: string;
  /** progresso da história em que a situação acontece (para ordenar) */
  yesRank?: number;
  noRank?: number;
  /** nunca acontece no trecho jogável (depois de Viridian City) */
  never?: boolean;
  /** sempre acontece no trecho jogável: segue o desvio sem condição */
  always?: boolean;
  ignore?: boolean;
}

const LAB_EQ: Record<string, [string, number]> = {
  "1": ["Quando o Prof. Oak te leva ao laboratório", 1],
  "2": ["Na hora de escolher o primeiro Pokémon", 2],
  "3": ["Depois que o rival escolhe o Pokémon dele", 3],
  "4": ["Depois da batalha com o rival", 4],
  "5": ["Com a encomenda do Prof. Oak na mochila", 5],
  "6": ["Depois de receber a Pokédex", 6],
};
const LAB_GE: Record<string, [string, number]> = {
  "1": ["Depois de conhecer o Prof. Oak", 1],
  "3": ["Depois que o rival escolhe o Pokémon dele", 3],
  "6": ["Depois de receber a Pokédex", 6],
};
const FLAGS: Record<string, Condition> = {
  FLAG_BEAT_RIVAL_IN_OAKS_LAB: { yes: "Depois da batalha com o rival no laboratório", no: "Antes da batalha com o rival no laboratório", yesRank: 4 },
  FLAG_SYS_POKEDEX_GET: { yes: "Depois de receber a Pokédex", no: "Antes de receber a Pokédex", yesRank: 6 },
  FLAG_TUTOR_DREAM_EATER: { yes: "Depois de aprender o golpe", no: "", yesRank: 9 },
  FLAG_OPENED_START_MENU: { ignore: true },
  FLAG_DEFEATED_BROCK: { yes: "Depois de vencer o Brock", no: "Antes de vencer o Brock", yesRank: 10 },
  FLAG_BADGE01_GET: { yes: "Depois de vencer o Brock", no: "Antes de vencer o Brock", yesRank: 10 },
};

const BADGES = ["Boulder", "Cascade", "Thunder", "Rainbow", "Soul", "Marsh", "Volcano", "Earth"];
const NEVER_FLAGS = /^FLAG_(SYS_GAME_CLEAR|BADGE0[2-8]_GET|OAK_SAW_DEX_COMPLETION|WORLD_MAP_|SYS_INFORMED_OF_LOCAL_WIRELESS|OAK_SKIP_22_RIVAL_CHECK)/;
const SPECIAL_NEVER_VARS = /^VAR_MAP_SCENE_(CERULEAN|VIRIDIAN_CITY_GYM_DOOR)/;

function sceneCondition(name: string, op: string, value: string): Condition | undefined {
  if (name === "VAR_MAP_SCENE_PALLET_TOWN_PROFESSOR_OAKS_LAB") {
    const entry = op === "goto_if_eq" || op === "call_if_eq" ? LAB_EQ[value] : /_ge$/.test(op) ? LAB_GE[value] : undefined;
    if (!entry) return Number(value) >= 7 ? { never: true } : { ignore: true };
    return { yes: entry[0], yesRank: entry[1] };
  }
  if (name === "VAR_MAP_SCENE_PALLET_TOWN_RIVALS_HOUSE") {
    if (value === "1") return { yes: "Depois de receber a Pokédex", yesRank: 6 };
    if (value === "2") return { yes: "Depois de ganhar o Town Map", yesRank: 7 };
  }
  if (name === "VAR_MAP_SCENE_VIRIDIAN_CITY_OLD_MAN") {
    if (/_ge$/.test(op) && value === "2") return { yes: "Depois da demonstração de captura", yesRank: 7 };
    if (value === "1") return { yes: "Depois de receber a Pokédex", yesRank: 6 };
    if (value === "0") return { yes: "Antes de receber a Pokédex", yesRank: 0 };
  }
  if (name === "VAR_MAP_SCENE_PEWTER_CITY") {
    if (value === "0") return { yes: "Antes de vencer o Brock", yesRank: 0 };
    if (value === "1") return { yes: "Depois de vencer o Brock", yesRank: 10 };
    if (value === "2") return { yes: "Depois de ganhar os Running Shoes", yesRank: 11 };
  }
  if (name === "VAR_MAP_SCENE_PEWTER_CITY_MUSEUM_1F") return value === "0" ? { yes: "Antes de pagar a entrada", yesRank: 0 } : { yes: "Depois de pagar a entrada", yesRank: 1 };
  if (name === "VAR_MAP_SCENE_VIRIDIAN_CITY_MART" && value === "1") return { yes: "Depois de pegar a encomenda do Prof. Oak", yesRank: 5 };
  if (name === "VAR_MAP_SCENE_ROUTE22" && value === "2") return { yes: "Depois da batalha com o rival na Route 22", yesRank: 8 };
  return undefined;
}

interface PathState {
  when: { text: string; rank: number }[];
  steps: Step[];
  vars: Record<string, string>;
  strVars: Record<string, string>;
  result?: "yesno" | "space" | "has" | "gender" | "menu";
  resultItem?: string;
  /** resposta já decidida neste caminho (para não seguir Sim e Não ao mesmo tempo) */
  answer: { is?: string; not: string[] };
  /** perguntas de Sim ou Não já feitas neste caminho */
  asked: number;
}

const LIMIT = 24;

/** O começo do jogo, só para as falas (montar um por fala era quase metade do tempo do mapa de quem entrou). */
const START = newGame();

const varNow = (state: CampaignState, name: string) => Number(getVar(state, name)) || 0;

/**
 * As situações que valem agora no jogo de alguém, prontas para comparar. Cada script guarda o que leu do save (flags e
 * vars) e o resultado: enquanto isso não muda, a resposta é a mesma, sem percorrer o script de novo.
 */
export function createCurrentCases(catalog: Catalog, keep = 6): (label: string, state: CampaignState) => Set<string> {
  const known = new Map<string, { reads: Map<string, boolean | number>; cases: Set<string> }[]>();
  return (label, state) => {
    const list = known.get(label) ?? [];
    const hit = list.find((entry) => [...entry.reads].every(([name, value]) => (typeof value === "boolean" ? hasFlag(state, name) : varNow(state, name)) === value));
    if (hit) return hit.cases;
    const reads = new Map<string, boolean | number>();
    const cases = new Set(interaction(catalog, label, { state, reads }).cases.map((entry) => JSON.stringify(entry.steps)));
    known.set(label, [{ reads, cases }, ...list].slice(0, keep));
    return cases;
  };
}

/** O que o script do personagem ou objeto faz, separado em situações (momento da história, resposta, mochila cheia…). */
export function interaction(catalog: Catalog, label: string, options: { species?: string; state?: CampaignState; reads?: Map<string, boolean | number> } = {}): Interaction {
  const { world } = catalog;
  const scripts = world.scripts.scripts;
  const setFlags = new Set<string>();
  const scan = (name: string, seen: Set<string>) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const command of scripts[name] ?? []) {
      if (command[0] === "setflag" && command[1]) setFlags.add(command[1]);
      for (const arg of command.slice(1)) if (scripts[arg] && !/Movement/.test(arg)) scan(arg, seen);
    }
  };
  scan(label, new Set());

  const flagCondition = (flag: string): Condition => {
    if (NEVER_FLAGS.test(flag)) return { never: true };
    if (/^FLAG_TEMP_/.test(flag)) return { ignore: true };
    if (FLAGS[flag]) return FLAGS[flag]!;
    if (setFlags.has(flag)) return { yes: "Depois da primeira vez", no: "Na primeira vez", yesRank: 0.5 };
    return { ignore: true };
  };

  const flagOf = (known: CampaignState, flag: string): boolean => {
    const set = hasFlag(known, flag);
    options.reads?.set(flag, set);
    return set;
  };

  const classify = (command: string[], state: PathState): Condition => {
    const [op, name = "", value = ""] = command;
    if (op === "goto_if_questlog") return { never: true };
    const known = options.state;
    // com o progresso de alguém, o que depende da história já está decidido; só as respostas continuam em aberto
    if (known && /_if_(set|unset)$/.test(op!) && !/^FLAG_TEMP_/.test(name)) return flagOf(known, name) === /_set$/.test(op!) ? { always: true } : { never: true };
    if (known && /^VAR_/.test(name) && name !== "VAR_RESULT" && !/^VAR_(TEMP_|FACING|0x)/.test(name) && !(name in state.vars) && /^-?\d+$/.test(value)) {
      const current = varNow(known, name);
      options.reads?.set(name, current);
      const target = Number(value);
      const holds = /_eq$/.test(op!) ? current === target : /_ne$/.test(op!) ? current !== target : /_ge$/.test(op!) ? current >= target : /_lt$/.test(op!) ? current < target : /_gt$/.test(op!) ? current > target : /_le$/.test(op!) ? current <= target : false;
      return holds ? { always: true } : { never: true };
    }
    if (/_if_set$/.test(op!)) return flagCondition(name);
    if (/_if_unset$/.test(op!)) {
      const flag = flagCondition(name);
      if (flag.never) return { always: true };
      return { yes: flag.no, no: flag.yes, yesRank: flag.noRank ?? 0, noRank: flag.yesRank ?? 0, ...(flag.ignore ? { ignore: true } : {}) };
    }
    if (name in state.vars) {
      const known = state.vars[name]!;
      const holds = /_eq$/.test(op!) ? known === value : /_ne$/.test(op!) ? known !== value : /_ge$/.test(op!) ? Number(known) >= Number(value) : /_lt$/.test(op!) ? Number(known) < Number(value) : false;
      return holds ? { always: true } : { never: true };
    }
    if (name === "VAR_RESULT") {
      const normalized = value === "YES" ? "TRUE" : value === "NO" ? "FALSE" : value;
      if (state.answer.is !== undefined) return state.answer.is === normalized ? { always: true } : { never: true };
      if (state.answer.not.includes(normalized)) return { never: true };
      if (state.result === "yesno") return value === "YES" || value === "TRUE" ? { yes: "Se você responder Sim" } : { yes: "Se você responder Não" };
      if (state.result === "space") return value === "FALSE" ? { yes: "Se a mochila estiver cheia" } : { yes: "" };
      if (state.result === "has") return value === "FALSE" ? { yes: "Se você não tiver " + (state.resultItem ?? "o item") } : { yes: "Se você tiver " + (state.resultItem ?? "o item") };
      if (state.result === "gender") return value === "MALE" ? { yes: "Se você for menino" } : { yes: "Se você for menina" };
      return { ignore: true };
    }
    if (SPECIAL_NEVER_VARS.test(name)) return { never: true };
    if (name.startsWith("VAR_MAP_SCENE_")) return sceneCondition(name, op!, value) ?? { ignore: true };
    return { ignore: true };
  };

  const paths: PathState[] = [];
  const itemName = (constant: string) => catalog.itemByConstant.get(constant)?.displayName ?? constant;
  const say = (state: PathState, text: string, kind: "say" | "ask") => {
    const raw = world.texts[text];
    if (raw === undefined) return;
    const host = { playerName: "Treinador", rivalName: "Blue", state: { ...START, strVars: { STR_VAR_1: "X", STR_VAR_2: "X", STR_VAR_3: "X", ...state.strVars } } };
    const lines = formatText(host, raw).split("\n").filter((line) => line.length > 1);
    lines.forEach((line, index) => state.steps.push({ kind: kind === "ask" && index === lines.length - 1 ? "ask" : "say", text: line }));
  };
  const clone = (state: PathState): PathState => ({ ...state, when: [...state.when], steps: [...state.steps], vars: { ...state.vars }, strVars: { ...state.strVars }, answer: { ...state.answer, not: [...state.answer.not] } });
  const resultValue = (command: string[]) => {
    const value = command[2] ?? "";
    return value === "YES" ? "TRUE" : value === "NO" ? "FALSE" : value;
  };

  const run = (name: string, index: number, state: PathState, stack: [string, number][], depth: number): void => {
    if (paths.length >= LIMIT || depth > 40) return;
    const commands = scripts[name] ?? [];
    for (let i = index; i < commands.length; i++) {
      const command = commands[i]!;
      const [op, ...args] = command;
      if (op === "end") return void paths.push(state);
      if (op === "trainerbattle_single" && args[0]) {
        // como no jogo: derrotado, segue para a fala de depois; senão a apresentação, a batalha e o que vem depois dela
        const beaten = options.state ? flagOf(options.state, trainerFlag(args[0])) : undefined;
        if (beaten !== false) {
          const later = clone(state);
          if (beaten === undefined) later.when.push({ text: "Depois de vencer a batalha", rank: 20 });
          run(name, i + 1, later, stack, depth + 1);
        }
        if (beaten === true) return;
        if (beaten === undefined) state.when.push({ text: "Antes de vencer a batalha", rank: 0 });
        if (args[1]) say(state, args[1], "say");
        state.steps.push({ kind: "do", icon: "swords", text: "Desafia você para uma batalha" });
        const after = args[3] && args[3] !== "NO_MUSIC" ? args[3] : undefined;
        if (after) return run(after, 0, state, [], depth + 1);
        return void paths.push(state);
      }
      if (op === "setflag" && args[0]) {
        const badge = /^FLAG_BADGE0(\d)_GET$/.exec(args[0]);
        if (badge) state.steps.push({ kind: "do", icon: "shield", text: "Você ganha a " + BADGES[Number(badge[1]) - 1] + " Badge" });
        if (args[0] === "FLAG_SYS_B_DASH") state.steps.push({ kind: "do", icon: "footprints", text: "Você ganha os Running Shoes (anda mais rápido)" });
      }
      if (op === "return") {
        const back = stack.pop();
        if (!back) return void paths.push(state);
        return run(back[0], back[1], state, stack, depth + 1);
      }
      if (op === "goto" && args[0]) return run(args[0], 0, state, stack, depth + 1);
      if (op === "call" && args[0]) return run(args[0], 0, state, [...stack, [name, i + 1]], depth + 1);
      if (/^(goto|call)_if/.test(op!)) {
        const target = args[args.length - 1];
        const condition = classify(command, state);
        const isCall = op!.startsWith("call");
        if (condition.never || condition.ignore || !target) continue;
        const followUp = args[0] === "VAR_RESULT" && state.result === "yesno" && state.asked > 1 && !condition.always;
        if (followUp) {
          // da segunda pergunta em diante, segue só o Sim (senão as situações se multiplicam)
          const yes = resultValue(command) === "TRUE";
          state.answer = yes ? { is: "TRUE", not: [] } : { not: ["FALSE"] };
          if (!yes) continue;
          if (isCall) run(target, 0, state, [...stack, [name, i + 1]], depth + 1);
          else run(target, 0, state, [...stack], depth + 1);
          return;
        }
        const taken = clone(state);
        const onResult = args[0] === "VAR_RESULT" && !condition.always;
        if (onResult) taken.answer = { is: resultValue(command), not: [] };
        if (onResult) state.answer.not.push(resultValue(command));
        if (condition.yes) taken.when.push({ text: condition.yes, rank: condition.yesRank ?? 0 });
        if (isCall) run(target, 0, taken, [...stack, [name, i + 1]], depth + 1);
        else run(target, 0, taken, [...stack], depth + 1);
        if (condition.always) return;
        const both = (a: string, b: string) => state.answer.not.includes(a) && state.answer.not.includes(b);
        if (onResult && (both("TRUE", "FALSE") || both("MALE", "FEMALE"))) return;
        if (condition.no) state.when.push({ text: condition.no, rank: condition.noRank ?? 0 });
        continue;
      }
      if (op === "switch") {
        const cases: [string, string][] = [];
        for (let j = i + 1; j < commands.length && commands[j]![0] === "case"; j++) cases.push([commands[j]![1]!, commands[j]![2]!]);
        const seenTargets = new Set<string>();
        for (const [value, target] of cases) {
          if (seenTargets.has(target) || !scripts[target]) continue;
          seenTargets.add(target);
          const branch = clone(state);
          if (state.result === "menu") branch.when.push({ text: value === "0" ? "Se você aceitar" : "Se você recusar", rank: 0 });
          else if (cases.length > 3) continue;
          run(target, 0, branch, [...stack], depth + 1);
        }
        return;
      }
      if (op === "setvar" && args[0]) state.vars[args[0]] = args[1] ?? "";
      if (op === "msgbox" && args[0]) {
        say(state, args[0], args[1] === "MSGBOX_YESNO" ? "ask" : "say");
        if (args[1] === "MSGBOX_YESNO") {
          state.result = "yesno";
          state.answer = { not: [] };
          state.asked += 1;
        }
      }
      if (op === "message" && args[0]) say(state, args[0], "say");
      if (/^(multichoice|multichoicegrid|checkitemspace|checkitem|checkplayergender|specialvar)$/.test(op!)) state.answer = { not: [] };
      if (op === "multichoice" || op === "multichoicegrid") state.result = "menu";
      if (op === "checkitemspace") state.result = "space";
      if (op === "checkitem" && args[0]) {
        state.result = "has";
        state.resultItem = itemName(args[0]);
      }
      if (op === "checkplayergender") state.result = "gender";
      if (op === "specialvar") state.result = undefined;
      if (op === "bufferitemname" && args[0] && args[1]) state.strVars[args[0]] = itemName(args[1]);
      if (op === "bufferspeciesname" && args[0] && args[1]) {
        const species = catalog.speciesConst(state.vars[args[1]] ?? args[1]);
        if (species) state.strVars[args[0]] = species.displayName;
      }
      const item = args.find((arg) => arg.startsWith("ITEM_"));
      if ((op === "giveitem" || op === "giveitem_msg" || op === "additem") && item) {
        if (op === "giveitem_msg" && args[0]) say(state, args[0], "say");
        const entry = catalog.itemByConstant.get(item);
        const count = op === "giveitem_msg" ? Number(args[2] ?? 1) : op === "giveitem" ? Number(args[1] ?? 1) : 1;
        state.steps.push({ kind: "do", icon: "gift", text: "Você ganha " + (count > 1 ? count + "× " : "") + (entry?.displayName ?? item), ...(entry ? { link: "/itens/" + entry.name } : {}) });
      }
      if (op === "finditem" && item) {
        const entry = catalog.itemByConstant.get(item);
        state.steps.push({ kind: "do", icon: "circle-dot", text: "Você pega " + (entry?.displayName ?? item) + " do chão", ...(entry ? { link: "/itens/" + entry.name } : {}) });
      }
      if (op === "removeitem" && item) state.steps.push({ kind: "do", icon: "package", text: "Você entrega " + itemName(item) });
      if (op === "givemon") {
        const species = catalog.speciesConst(state.vars[args[0] ?? ""] ?? options.species ?? args[0] ?? "");
        state.steps.push({ kind: "do", icon: "circle-dot", text: "Você recebe " + (species?.displayName ?? "um Pokémon") + ", nível " + (args[1] ?? "?"), ...(species ? { link: "/pokedex/" + species.name } : {}) });
      }
      if (op === "special" && args[0] === "HealPlayerParty") state.steps.push({ kind: "do", icon: "heart-pulse", text: "Seus Pokémon são curados" });
      if (op === "pokemart") state.steps.push({ kind: "do", icon: "store", text: "Abre a loja" });
      if (op === "trainerbattle_no_intro" || op === "trainerbattle_earlyrival") state.steps.push({ kind: "do", icon: "swords", text: "Começa uma batalha" });
      if (op === "special" && args[0] === "ChangePokemonNickname") state.steps.push({ kind: "do", icon: "tag", text: "Você pode dar um apelido" });
    }
    paths.push(state);
  };

  run(label, 0, { when: [], steps: [], vars: {}, strVars: {}, answer: { not: [] }, asked: 0 }, [], 0);
  const tutor = /EventScript_(\w+?)Tutor$/.exec(label.replace(/^\w+?_EventScript_/, "EventScript_")) ?? /EventScript_(\w+?)Tutor/.exec(JSON.stringify(scripts[label] ?? []));
  const tutorMove = tutor ? catalog.moves.find((move) => move.name.replace(/-/g, "") === tutor[1]!.toLowerCase()) : undefined;

  const unique = new Map<string, { when: { text: string; rank: number }[]; steps: Step[] }>();
  for (const path of paths) {
    const national = path.steps.findIndex((step) => /Pokédex Nacional/.test(step.text));
    const steps = national >= 0 ? path.steps.filter((_, index) => index !== national && index !== national + 1) : path.steps;
    if (!steps.length) continue;
    const when = path.when.filter((entry, index, list) => entry.text && list.findIndex((other) => other.text === entry.text) === index);
    const key = JSON.stringify([when.map((entry) => entry.text), steps]);
    if (!unique.has(key)) unique.set(key, { when, steps });
  }
  const rank = (entry: { when: { rank: number }[] }) => Math.max(0, ...entry.when.map((item) => item.rank));
  const cases: Case[] = [...unique.values()].sort((a, b) => rank(a) - rank(b)).map((entry) => ({ when: entry.when.map((item) => item.text), steps: entry.steps }));

  const actions: Interaction["actions"] = [];
  for (const entry of cases) {
    for (const step of entry.steps) {
      if (step.kind !== "do") continue;
      if (actions.some((action) => action.text === step.text && action.when.join() === entry.when.join())) continue;
      actions.push({ ...step, when: entry.when });
    }
  }
  // a mesma ação com uma condição a mais (mochila cheia, por exemplo) não precisa aparecer duas vezes
  for (let index = actions.length - 1; index >= 0; index--) {
    const action = actions[index]!;
    if (actions.some((other) => other !== action && other.text === action.text && other.when.length < action.when.length && other.when.every((when) => action.when.includes(when)))) actions.splice(index, 1);
  }
  if (tutorMove) actions.unshift({ kind: "do", icon: "book-open", text: "Ensina o golpe " + tutorMove.displayName + " (uma vez só)", link: "/golpes/" + tutorMove.name, when: ["Precisa de um Pokémon que aprenda o golpe"] });
  return { actions, cases };
}
