import { ContainerBuilder } from "discord.js";
import { VERSION_GROUP_LABELS } from "../../domain/games.js";
import { abilityOf, pokemonStats } from "../../domain/pokemon/stats.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { NATURE_NAMES, STAT_KEYS, natureModifiers, type StatBlock } from "../../domain/stats.js";
import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { hpBar } from "../emojis/hpBarEmojis.js";
import { STAT_LABELS, TYPE_COLORS } from "../presentation/labels.js";
import { statusBadge } from "../trainers/presentParty.js";
import { attachment, COLORS, section, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { spindaPic } from "../sprites/spinda.js";
import { metPlaceLabel } from "./metLocation.js";

const GENDER_SYMBOL = { male: "♂", female: "♀", genderless: "" } as const;
const SHORT_STAT: Record<string, string> = { hp: "PS", attack: "Atq", defense: "Def", speed: "Vel", spAttack: "AtE", spDefense: "DfE" };

export function ivPercent(ivs: StatBlock): string {
  return ((STAT_KEYS.reduce((sum, key) => sum + ivs[key], 0) / (31 * 6)) * 100).toFixed(2);
}

export function pokemonName(container: Container, data: PokemonInstance): string {
  if (data.isEgg) return "Ovo";
  const species = container.gameData.species(data.species);
  return data.nickname ?? species?.displayName ?? `#${data.species}`;
}


export async function spriteFor(container: Container, data: PokemonInstance, scale = 3) {
  const ref = container.sprites.find(String(data.species), data.form === "default" ? undefined : data.form) ?? container.sprites.find(String(data.species));
  if (!ref) return undefined;
  const sprite = container.sprites.resolve(ref, {
    facing: "front",
    shiny: data.shiny,
    gender: data.gender,
    animated: false,
    versionGroup: data.versionGroup,
  });
  if (!sprite) return undefined;
  const rendered = await container.spriteRenderer.render(spindaPic(sprite.path, data, "front"), { animated: false, scale });
  return attachment(rendered.buffer, `pokemon-${data.species}${data.shiny ? "-shiny" : ""}.${rendered.extension}`);
}

export async function pokemonInfoCard(container: Container, owned: OwnedPokemon, ownerName: string): Promise<V2Payload> {
  const { data } = owned;
  const species = container.gameData.species(data.species)!;
  const stats = pokemonStats(data, species);
  const hp = data.hp ?? stats.hp;
  const status = statusBadge(container.emojis, hp, data.status);
  const ability = container.gameData.ability(abilityOf(data, species));
  const { increased, decreased } = natureModifiers(data.nature);
  const natureName = NATURE_NAMES[data.nature] ?? data.nature;
  const natureEffect = increased && decreased ? ` (+${SHORT_STAT[increased]} −${SHORT_STAT[decreased]})` : " (neutra)";
  const nextLevelExp = data.level < 100 ? container.gameData.experienceForLevel(species.growthRate, data.level + 1) : data.experience;
  const types = species.forms.find((form) => form.key === data.form)?.types ?? species.types;

  const statTable = STAT_KEYS.map((key) => {
    const mark = key === increased ? "+" : key === decreased ? "−" : " ";
    return `${STAT_LABELS[key].padEnd(10)}${mark}${String(stats[key]).padStart(4)}   IV ${String(data.ivs[key]).padStart(2)}   EV ${String(data.evs[key]).padStart(3)}`;
  });

  const moveLines = data.moves.map((slot) => {
    const move = container.gameData.move(slot.move);
    const maxPp = move ? Math.floor((move.pp * (5 + slot.ppUps)) / 5) : slot.pp;
    return `${move ? container.emojis.type(move.type) : ""} **${move?.displayName ?? slot.move}** · PP ${slot.pp}/${maxPp}`.trim();
  });

  const heldItem = data.heldItem ? container.gameData.item(data.heldItem) : undefined;
  const ball = container.gameData.item(data.ball);

  const header = [
    text(
      `## ${container.emojis.pokemon(data.species)} ${pokemonName(container, data)}${data.shiny ? " ✨" : ""} ${GENDER_SYMBOL[data.gender]}`.trim(),
      `**Nv. ${data.level}** · ${types.map((type) => container.emojis.type(type)).join("")} ${data.nickname ? `· ${species.displayName}` : ""}`,
      `${hpBar(container.emojis, hp, stats.hp)} \`${hp}/${stats.hp}\`${status}`,
      owned.partySlot !== null ? `-# Na equipe (${owned.partySlot + 1}º)` : "-# No PC",
      `-# EXP ${data.experience.toLocaleString("pt-BR")}${data.level < 100 ? ` · faltam ${(nextLevelExp - data.experience).toLocaleString("pt-BR")} para o Nv. ${data.level + 1}` : ""}`,
    ),
  ];

  const card = new ContainerBuilder().setAccentColor(data.shiny ? COLORS.shiny : TYPE_COLORS[types[0]!]);
  const image = await spriteFor(container, data);
  if (image) card.addSectionComponents(section(header, image.url, species.displayName));
  else card.addTextDisplayComponents(...header);

  card
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        `**Natureza** ${natureName}${natureEffect} · **Habilidade** ${ability?.displayName ?? "—"}`,
        `**Item** ${heldItem ? `${container.emojis.item(heldItem.name)} ${heldItem.displayName}` : "—"} · **Amizade** ${data.friendship}`,
      ),
    )
    .addTextDisplayComponents(text(`### Atributos · IV ${ivPercent(data.ivs)}%`, `\`\`\`\n${statTable.join("\n")}\n\`\`\``))
    .addTextDisplayComponents(text("### Golpes", ...moveLines))
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        `-# #${owned.index} de ${ownerName} · ${ball ? `${container.emojis.item(ball.name)} ${ball.displayName}` : data.ball} · capturado em ${metPlaceLabel(data.metLocation)} no Nv. ${data.metLevel} (${VERSION_GROUP_LABELS[data.versionGroup]}) · TID ${String(data.otId & 0xffff).padStart(5, "0")}`,
      ),
    );

  return v2(card, image ? [image.file] : []);
}

