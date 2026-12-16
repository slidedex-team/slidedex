import { ContainerBuilder } from "discord.js";
import { DEFAULT_REGION, REGIONS, VERSION_GROUP_LABELS } from "../../domain/games.js";
import type { Container } from "../../core/container.js";
import { attachment, COLORS, errorNotice, gallery, separator, text, v2, type V2Payload, type Payload } from "../ui/v2.js";
import type { PokemonFormRef, SpriteRequest } from "./SpriteRepository.js";

const UNOWN_SYMBOLS: Record<string, string> = { exclamation: "!", question: "?" };

export function formLabel(ref: PokemonFormRef): string | undefined {
  const { form, pokemon } = ref;
  if (form.key === "default") return undefined;
  if (pokemon.species === "unown") return UNOWN_SYMBOLS[form.key] ?? form.key.toUpperCase();
  if (form.isDefault && pokemon.forms.length === 1) return undefined;
  return form.key.replace(/(^|-)(\w)/g, (_, sep: string, ch: string) => `${sep ? " " : ""}${ch.toUpperCase()}`);
}

export function pokemonTitle(ref: PokemonFormRef): string {
  const label = formLabel(ref);
  return `#${String(ref.pokemon.dex).padStart(3, "0")} ${ref.pokemon.displayName}${label ? ` (${label})` : ""}`;
}

export async function presentSprite(container: Container, ref: PokemonFormRef, request: SpriteRequest): Promise<Payload> {
  const sprite = container.sprites.resolve(ref, request);
  if (!sprite) return errorNotice(`Não encontrei sprite de **${pokemonTitle(ref)}** nas versões da Gen 3.`);

  const rendered = await container.spriteRenderer.render(sprite.path, { animated: sprite.variant.animated });
  const image = attachment(rendered.buffer, `${ref.form.name}-${sprite.versionGroup}.${rendered.extension}`);

  const tags = [
    VERSION_GROUP_LABELS[sprite.versionGroup],
    sprite.variant.facing === "back" ? "Costas" : "Frente",
    sprite.variant.shiny ? "Shiny ✨" : null,
    sprite.variant.animated ? "Animado" : null,
  ].filter(Boolean);

  const notes: string[] = [];
  if (sprite.fallbacks.includes("version")) {
    const region = REGIONS[request.region ?? DEFAULT_REGION];
    const wanted = request.versionGroup
      ? VERSION_GROUP_LABELS[request.versionGroup]
      : `${region.label} (${VERSION_GROUP_LABELS[region.spritePriority[0]]})`;
    notes.push(`Esse sprite não existe em ${wanted}, usei ${VERSION_GROUP_LABELS[sprite.versionGroup]}.`);
  }
  if (sprite.fallbacks.includes("animated")) notes.push("Só o Emerald tem sprites animados na Gen 3.");
  if (sprite.fallbacks.includes("female")) notes.push("A Gen 3 não diferencia macho e fêmea nos sprites.");

  const emoji = container.emojis.pokemon(ref.pokemon.dex);
  const card = new ContainerBuilder()
    .setAccentColor(sprite.variant.shiny ? COLORS.shiny : COLORS.brand)
    .addTextDisplayComponents(text(`## ${emoji} ${pokemonTitle(ref)}`.replace("##  ", "## ")))
    .addMediaGalleryComponents(gallery({ url: image.url, description: pokemonTitle(ref) }))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(text(`-# ${tags.join(" • ")}`, ...notes.map((note) => `-# ⚠️ ${note}`)));

  return v2(card, [image.file]);
}
