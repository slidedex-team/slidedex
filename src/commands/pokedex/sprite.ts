import { isSpriteVersionGroup, type RegionId, type SpriteVersionGroup } from "../../domain/games.js";
import { defineCommand } from "../../core/commands/types.js";
import { pokemonTitle, presentSprite } from "../../modules/sprites/presentSprite.js";
import { errorNotice } from "../../modules/ui/v2.js";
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

const USAGE = "<pokémon> [shiny] [costas] [animado] [femea] [frlg|rs|emerald|kanto|hoenn]";

export default defineCommand({
  name: "sprite",
  description: "Mostra o sprite de um Pokémon da Gen 3 (FireRed/LeafGreen, Ruby/Sapphire ou Emerald).",
  aliases: ["sp"],
  usage: USAGE,
  async execute({ message, args, prefix, container }) {
    const { query, request } = parseSpriteArgs(args);
    if (!query) {
      await message.reply(errorNotice(`Uso: \`${prefix}sprite ${USAGE}\`\nEx.: \`${prefix}sprite charizard shiny animado\`, \`${prefix}sprite unown-b costas\``));
      return;
    }
    const ref = container.sprites.find(query);
    if (!ref) {
      const suggestions = container.sprites.search(query, 5).map((s) => `\`${s.form.name}\``);
      await message.reply(
        errorNotice(`Não conheço nenhum Pokémon chamado **${query}**.${suggestions.length ? ` Você quis dizer: ${suggestions.join(", ")}?` : ""}`),
      );
      return;
    }
    await message.channel.sendTyping().catch(() => undefined);
    const reply = await presentSprite(container, ref, request);
    await message.reply(reply).catch(async (error: unknown) => {
      container.logger.error(`Falha ao enviar sprite de ${pokemonTitle(ref)}`, error);
      throw error;
    });
  },
});
