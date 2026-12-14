import { isSpriteVersionGroup, type RegionId, type SpriteVersionGroup } from "../../domain/games.js";
import type { SpriteRequest } from "../../modules/sprites/SpriteRepository.js";

const VERSION_ALIASES: Record<string, SpriteVersionGroup> = {
  frlg: "firered-leafgreen",
  firered: "firered-leafgreen",
  leafgreen: "firered-leafgreen",
  fr: "firered-leafgreen",
  lg: "firered-leafgreen",
  rs: "ruby-sapphire",
  ruby: "ruby-sapphire",
  sapphire: "ruby-sapphire",
  rubi: "ruby-sapphire",
  safira: "ruby-sapphire",
  emerald: "emerald",
  esmeralda: "emerald",
  em: "emerald",
};

const REGION_ALIASES: Record<string, RegionId> = { kanto: "kanto", hoenn: "hoenn" };
const SHINY = new Set(["shiny", "brilhante"]);
const BACK = new Set(["costas", "back", "tras", "traseiro"]);
const ANIMATED = new Set(["animado", "animated", "anim", "gif"]);
const FEMALE = new Set(["femea", "fêmea", "female", "♀"]);
const MALE = new Set(["macho", "male", "♂"]);

export function parseSpriteArgs(args: string[]): { query: string; request: SpriteRequest } {
  const request: SpriteRequest = { facing: "front", shiny: false, gender: "male", animated: false };
  const rest: string[] = [];
  for (const raw of args) {
    const token = raw.toLowerCase();
    if (SHINY.has(token)) request.shiny = true;
    else if (BACK.has(token)) request.facing = "back";
    else if (ANIMATED.has(token)) request.animated = true;
    else if (FEMALE.has(token)) request.gender = "female";
    else if (MALE.has(token)) request.gender = "male";
    else if (VERSION_ALIASES[token]) request.versionGroup = VERSION_ALIASES[token];
    else if (isSpriteVersionGroup(token)) request.versionGroup = token;
    else if (REGION_ALIASES[token]) request.region = REGION_ALIASES[token];
    else rest.push(raw);
  }
  return { query: rest.join(" "), request };
}
