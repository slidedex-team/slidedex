import { cleanNickname } from "../../../domain/pokemon/nickname.js";
import { FRIENDS_ICONS, FRIENDS_PATTERNS, type FriendsWallpaper } from "../../hoenn-render/wallpaper.js";
import { pauseScript, type ScriptHost } from "../script.js";
import type { CampaignState } from "../state.js";
import type { EmeraldPart } from "./parts.js";

/** walda_phrase.c: a frase que faz a Walda de Rustboro rir libera um papel de parede no PC, com as cores, o ícone e o desenho escondidos nela. */

/** struct WaldaPhrase: as cores são RGB de 15 bits. */
export interface Walda {
  phrase: string;
  unlocked?: boolean;
  pattern?: number;
  icon?: number;
  colors?: [number, number];
}

export const WALDA_PHRASE_LENGTH = 15;
/** gText_Peekaboo: a que o pai inventa quando o jogador não conhece nenhuma. */
const PEEKABOO = "CADÊ? ACHOU!";
/** sWaldaLettersTable: sem vogais, x, y nem l, r, t, v, w e z minúsculos; cada letra vale 5 bits. */
const LETTERS = "BCDFGHJKLMNPQRSTVWZbcdfghjkmnpqs";
const DATA_BYTES = 9;

export interface WaldaWallpaper {
  colors: [number, number];
  icon: number;
  pattern: number;
}

/** RotateWallpaperDataLeft nos primeiros size bytes. */
function rotateLeft(data: number[], size: number, shifts: number): void {
  const bits = data.slice(0, size).map((byte) => byte.toString(2).padStart(8, "0")).join("");
  const turned = bits.slice(shifts) + bits.slice(0, shifts);
  for (let i = 0; i < size; i++) data[i] = parseInt(turned.slice(i * 8, i * 8 + 8), 2);
}

/** TryCalculateWallpaper: undefined quando a Walda não ri. A frase só serve para o número de treinador para o qual foi feita. */
export function waldaWallpaper(trainerId: number, phrase: string): WaldaWallpaper | undefined {
  const ids = Array.from(phrase, (letter) => LETTERS.indexOf(letter));
  if (ids.length !== WALDA_PHRASE_LENGTH || ids.includes(-1)) return undefined;
  const bits = ids.map((id) => id.toString(2).padStart(5, "0")).join("");
  // 75 bits para 72: os 3 que sobram repetem os 3 primeiros
  if (bits.slice(0, 3) !== bits.slice(DATA_BYTES * 8)) return undefined;
  const data = Array.from({ length: DATA_BYTES }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
  rotateLeft(data, DATA_BYTES, 21);
  const key = data[DATA_BYTES - 1]!;
  rotateLeft(data, DATA_BYTES - 1, key & 15);
  const [backLow, backHigh, frontLow, frontHigh, icon, pattern, checkHigh, checkLow] = data.slice(0, DATA_BYTES - 1).map((byte) => byte ^ ((key >> 4) * 17)) as [number, number, number, number, number, number, number, number];
  if (checkHigh !== (backLow ^ frontLow ^ icon ^ ((trainerId >> 8) & 255))) return undefined;
  if (checkLow !== (backHigh ^ frontHigh ^ pattern ^ (trainerId & 255))) return undefined;
  return { colors: [backLow | (backHigh << 8), frontLow | (frontHigh << 8)], icon, pattern };
}

export const isWaldaUnlocked = (state: CampaignState): boolean => Boolean(state.walda?.unlocked);

const rgb = (color: number): FriendsWallpaper["colors"][0] => {
  const [red, green, blue] = [0, 5, 10].map((shift) => (color >> shift) & 31).map((value) => (value << 3) | (value >> 2));
  return [red!, green!, blue!];
};

/** O papel de parede do save (WALLPAPER_FRIENDS): continua nas caixas que o usam mesmo se a frase nova não agradar. */
export function friendsOf(state: CampaignState): FriendsWallpaper {
  const { pattern = 0, icon = 0, colors: [back, front] = [21 | (25 << 5) | (30 << 10), 6 | (12 << 5) | (24 << 10)] } = state.walda ?? {};
  return { pattern, icon, colors: [rgb(back), rgb(front)] };
}

/** CB2_HandleGivenWaldaPhrase: 0 = frase nova, 1 = a mesma (ou nenhuma, já tendo uma), 2 = nenhuma ainda. */
export function giveWaldaPhrase({ state }: ScriptHost, typed: string): void {
  const phrase = cleanNickname(typed, WALDA_PHRASE_LENGTH);
  const saved = state.walda?.phrase;
  state.vars.VAR_0x8004 = phrase ? (phrase === saved ? 1 : 0) : saved ? 1 : 2;
  const next = phrase || saved || PEEKABOO;
  state.walda = { ...state.walda, phrase: next };
  state.strVars.STR_VAR_1 = next;
}

export const WALDA_PART: EmeraldPart = {
  async special({ host, state, run }, name, result) {
    switch (name) {
      case "TryBufferWaldaPhrase":
        if (state.walda) state.strVars.STR_VAR_1 = state.walda.phrase;
        result(state.walda ? 1 : 0);
        return "next";
      case "DoWaldaNamingScreen":
        return pauseScript(host, run, { kind: "walda" });
      case "TryGetWallpaperWithWaldaPhrase": {
        const walda = state.walda!;
        const found = waldaWallpaper(host.trainerId ?? 0, walda.phrase);
        if (found) {
          walda.colors = found.colors;
          // um número fora da lista deixa o que já estava (SetWaldaWallpaperPatternId e SetWaldaWallpaperIconId)
          if (found.pattern < FRIENDS_PATTERNS) walda.pattern = found.pattern;
          if (found.icon < FRIENDS_ICONS) walda.icon = found.icon;
        }
        walda.unlocked = Boolean(found);
        result(found ? 1 : 0);
        return "next";
      }
      default:
        return undefined;
    }
  },
};
