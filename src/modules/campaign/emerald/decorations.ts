import { getVar, pauseScript, scriptValue, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { EmeraldPart } from "./parts.js";
import { DECORATIONS, decorationOf, type DecorCategory, type Decoration } from "./secretBaseData.js";

/** src/decoration_inventory.c: as decorações do jogador, guardadas por categoria no PC. */

/** DECORCAT_*, com quantas cabem em cada uma (gSaveBlock1Ptr->decorationDesks...) e o nome no menu. */
export const DECOR_CATEGORIES: readonly { id: DecorCategory; size: number; name: string }[] = [
  { id: "DESK", size: 10, name: "Mesa" },
  { id: "CHAIR", size: 10, name: "Cadeira" },
  { id: "PLANT", size: 10, name: "Planta" },
  { id: "ORNAMENT", size: 30, name: "Enfeite" },
  { id: "MAT", size: 30, name: "Tapete" },
  { id: "POSTER", size: 10, name: "Pôster" },
  { id: "DOLL", size: 40, name: "Boneco" },
  { id: "CUSHION", size: 10, name: "Almofada" },
];

const orderOf = new Map(DECORATIONS.map((decoration, index) => [decoration.id, index]));

/** CondenseDecorationsInCategory: as da categoria, na ordem dos números DECOR_*. */
export const decorationsIn = (state: CampaignState, category: DecorCategory): string[] =>
  (state.decorations ?? []).filter((id) => decorationOf(id)?.category === category).sort((a, b) => orderOf.get(a)! - orderOf.get(b)!);

/** DecorationCheckSpace */
export const hasDecorationSpace = (state: CampaignState, decoration: Decoration): boolean =>
  decorationsIn(state, decoration.category).length < DECOR_CATEGORIES.find((category) => category.id === decoration.category)!.size;

/** DecorationAdd */
export function addDecoration(state: CampaignState, decoration: Decoration | undefined): boolean {
  if (!decoration || !hasDecorationSpace(state, decoration)) return false;
  (state.decorations ??= []).push(decoration.id);
  return true;
}

/** DecorationRemove */
export function removeDecoration(state: CampaignState, id: string | undefined): boolean {
  const at = id === undefined ? -1 : (state.decorations ?? []).indexOf(id);
  if (at >= 0) state.decorations!.splice(at, 1);
  return at >= 0;
}

/** Onde cada decoração da categoria está em uso (IdentifyOwnedDecorationsCurrentlyInUse): na Secret Base, no quarto ou em lugar nenhum. */
export function decorationsInUse(state: CampaignState, category: DecorCategory): ("base" | "room" | undefined)[] {
  const items = decorationsIn(state, category);
  const used: ("base" | "room" | undefined)[] = items.map(() => undefined);
  for (const [placed, where] of [[state.secretBases?.[0]?.decorations, "base"], [state.roomDecorations, "room"]] as const) {
    for (const spot of placed ?? []) {
      const at = spot ? items.findIndex((id, index) => id === spot.id && !used[index]) : -1;
      if (at >= 0) used[at] = where;
    }
  }
  return used;
}

/** O número DECOR_* (ou o nome) de um argumento de script. */
export function decorationArg(host: ScriptHost, token: string | undefined): Decoration | undefined {
  const value = scriptValue(host, token);
  return typeof value === "number" ? DECORATIONS[value - 1] : decorationOf(value);
}

export const DECORATION_PART: EmeraldPart = {
  async command({ host, state, run }, op, args) {
    const result = (value: boolean) => {
      state.vars.VAR_RESULT = value ? 1 : 0;
      return "next" as const;
    };
    switch (op) {
      case "givedecoration":
        state.vars.VAR_0x8000 = scriptValue(host, args[0]);
        run.stack.push({ label: "Std_ObtainDecoration", pc: 0 });
        return "next";
      case "adddecoration":
        return result(addDecoration(state, decorationArg(host, args[0])));
      case "removedecoration":
        return result(removeDecoration(state, decorationArg(host, args[0])?.id));
      case "checkdecor":
        return result((state.decorations ?? []).includes(decorationArg(host, args[0])?.id ?? ""));
      case "checkdecorspace": {
        const decoration = decorationArg(host, args[0]);
        return result(Boolean(decoration && hasDecorationSpace(state, decoration)));
      }
      case "pokemartdecoration":
      case "pokemartdecoration2":
        return pauseScript(host, run, { kind: "mart", items: (host.world.scripts.scripts[args[0]!] ?? []).flatMap(([kind, item]) => (kind === ".2byte" && item && decorationOf(item) ? [item] : [])), decor: op === "pokemartdecoration" ? 1 : 2 });
      case "bufferdecorationname":
        state.strVars[args[0]!] = decorationArg(host, args[1])?.name ?? "";
        return "next";
      default:
        return undefined;
    }
  },
  async special({ host, state }, name) {
    if (name !== "IsDecorationCategoryFull") return undefined;
    const given = decorationArg(host, String(getVar(state, "VAR_0x8004")));
    const received = decorationArg(host, String(getVar(state, "VAR_0x8006")));
    const full = Boolean(given && given.category !== received?.category && !hasDecorationSpace(state, given));
    if (full) state.strVars.STR_VAR_2 = DECOR_CATEGORIES.find((category) => category.id === given!.category)!.name;
    state.vars.VAR_RESULT = full ? 1 : 0;
    return "next";
  },
};
