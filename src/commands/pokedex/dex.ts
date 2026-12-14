import { ContainerBuilder } from "discord.js";
import { DEFAULT_REGION, REGIONS, VERSION_GROUP_LABELS, regionForVersionGroup } from "../../domain/games.js";
import type { EvolutionData, SpeciesData } from "../../domain/gamedata.js";
import { STAT_KEYS, type StatBlock } from "../../domain/stats.js";
import type { PokemonType } from "../../domain/types.js";
import { defineCommand } from "../../core/commands/types.js";
import type { Container } from "../../core/container.js";
import {
  EGG_GROUP_LABELS,
  GROWTH_LABELS,
  STAT_LABELS,
  TYPE_COLORS,
  TYPE_LABELS,
  genderLabel,
} from "../../modules/presentation/labels.js";
import { formLabel } from "../../modules/sprites/presentSprite.js";
import { attachment, errorNotice, section, separator, text, v2 } from "../../modules/ui/v2.js";
import { parseSpriteArgs } from "./spriteArgs.js";

export function typeLine(container: Container, types: readonly PokemonType[]): string {
  return types.map((type) => `${container.emojis.type(type)} ${TYPE_LABELS[type]}`.trim()).join("  ");
}

function statLines(stats: StatBlock): string {
  const total = STAT_KEYS.reduce((sum, key) => sum + stats[key], 0);
  const lines = STAT_KEYS.map((key) => {
    const value = stats[key];
    const bar = "█".repeat(Math.max(1, Math.round((value / 255) * 14)));
    return `${STAT_LABELS[key].padEnd(10)} ${String(value).padStart(3)} ${bar}`;
  });
  return `\`\`\`\n${lines.join("\n")}\n${"Total".padEnd(10)} ${String(total).padStart(3)}\n\`\`\``;
}

export function evolutionText(container: Container, evolution: EvolutionData): string {
  const item = evolution.item ? (container.gameData.item(evolution.item)?.displayName ?? evolution.item) : "";
  const itemEmoji = evolution.item ? container.emojis.item(evolution.item) : "";
  switch (evolution.method) {
    case "level":
    case "level-ninjask":
      return `nível ${evolution.level}`;
    case "level-atk-gt-def":
      return `nível ${evolution.level} (Ataque > Defesa)`;
    case "level-atk-eq-def":
      return `nível ${evolution.level} (Ataque = Defesa)`;
    case "level-atk-lt-def":
      return `nível ${evolution.level} (Ataque < Defesa)`;
    case "level-silcoon":
    case "level-cascoon":
      return `nível ${evolution.level} (depende da personalidade)`;
    case "level-shedinja":
      return `nível ${evolution.level} (vaga na equipe + Poké Ball)`;
    case "item":
      return `usar ${itemEmoji} ${item}`.replace(/\s+/g, " ");
    case "trade":
      return "troca";
    case "trade-item":
      return `troca segurando ${itemEmoji} ${item}`.replace(/\s+/g, " ");
    case "friendship":
      return "amizade alta";
    case "friendship-day":
      return "amizade alta (de dia)";
    case "friendship-night":
      return "amizade alta (de noite)";
    case "beauty":
      return `Beleza ≥ ${evolution.param}`;
    default:
      return evolution.method;
  }
}

function speciesRef(container: Container, dex: number): string {
  const species = container.gameData.species(dex);
  return `${container.emojis.pokemon(dex)} ${species?.displayName ?? `#${dex}`}`.trim();
}

function evolutionField(container: Container, species: SpeciesData): string | undefined {
  const lines = [
    ...container.gameData.evolutionsTo(species.dex).map((e) => `⬅️ ${speciesRef(container, e.from)}: ${evolutionText(container, e)}`),
    ...container.gameData.evolutionsFrom(species.dex).map((e) => `➡️ ${speciesRef(container, e.to)}: ${evolutionText(container, e)}`),
  ];
  return lines.length ? lines.join("\n") : undefined;
}

function itemRef(container: Container, name: string | null): string | null {
  if (!name) return null;
  return `${container.emojis.item(name)} ${container.gameData.item(name)?.displayName ?? name}`.trim();
}

export default defineCommand({
  name: "dex",
  description: "Mostra a entrada da Pokédex de um Pokémon com os dados da Gen 3.",
  aliases: ["pokedex", "pd"],
  usage: "<pokémon> [shiny] [frlg|rs|emerald|kanto|hoenn]",
  async execute({ message, args, prefix, container }) {
    const { query, request } = parseSpriteArgs(args);
    if (!query) {
      await message.reply(errorNotice(`Uso: \`${prefix}dex <pokémon> [shiny] [frlg|rs|emerald]\``));
      return;
    }
    const ref = container.sprites.find(query);
    const species = ref ? container.gameData.species(ref.pokemon.dex) : container.gameData.species(query);
    if (!species) {
      const suggestions = container.gameData.suggestSpecies(query).map((s) => `\`${s.name}\``);
      await message.reply(errorNotice(`Não encontrei **${query}**.${suggestions.length ? ` Você quis dizer: ${suggestions.join(", ")}?` : ""}`));
      return;
    }

    const form = ref && !ref.form.isDefault ? species.forms.find((f) => f.key === ref.form.key) : undefined;
    const types = form?.types ?? species.types;
    const baseStats = form?.baseStats ?? species.baseStats;
    const abilities = form?.abilities ?? species.abilities;
    const versionGroup = request.versionGroup ?? REGIONS[request.region ?? DEFAULT_REGION].spritePriority[0];
    const flavor = container.text.speciesFlavor(species, regionForVersionGroup(versionGroup));
    const label = ref ? formLabel(ref) : undefined;
    const abilityLines = abilities.map((name) => {
      const ability = container.gameData.ability(name);
      const description = ability && container.text.abilityDescription(ability);
      return `**${ability?.displayName ?? name}**${description ? `: ${description}` : ""}`;
    });
    const held = species.heldItems[versionGroup === "ruby-sapphire" ? "emerald" : versionGroup];
    const heldText = [
      held?.common ? `${itemRef(container, held.common)} (50%)` : null,
      held?.rare ? `${itemRef(container, held.rare)} (5%)` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const evs = STAT_KEYS.filter((key) => species.evYield[key] > 0)
      .map((key) => `+${species.evYield[key]} ${STAT_LABELS[key]}`)
      .join(", ");
    const dexNumbers = [
      `Nacional #${species.pokedex.national}`,
      species.pokedex.kanto ? `Kanto #${species.pokedex.kanto}` : null,
      species.pokedex.hoenn ? `Hoenn #${species.pokedex.hoenn}` : null,
    ].filter(Boolean);

    const header = [
      text(`## ${container.emojis.pokemon(species.dex)} #${String(species.dex).padStart(3, "0")} ${species.displayName}${label ? ` (${label})` : ""}`),
      text(`*${container.text.genus(species)}*`, typeLine(container, types)),
    ];

    const card = new ContainerBuilder().setAccentColor(TYPE_COLORS[types[0]!]);
    const files = [];
    const sprite = ref && container.sprites.resolve(ref, { ...request, facing: "front", versionGroup });
    if (sprite) {
      const rendered = await container.spriteRenderer.render(sprite.path, { animated: sprite.variant.animated, scale: 2 });
      const image = attachment(rendered.buffer, `dex-${species.name}.${rendered.extension}`);
      files.push(image.file);
      card.addSectionComponents(section(header, image.url, species.displayName));
    } else {
      card.addTextDisplayComponents(...header);
    }

    if (flavor) card.addTextDisplayComponents(text(`> ${flavor}`));
    card
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(text("### Status base", statLines(baseStats)))
      .addTextDisplayComponents(text("### Habilidades", ...abilityLines))
      .addSeparatorComponents(separator())
      .addTextDisplayComponents(
        text(
          `**Altura** ${(species.heightDm / 10).toFixed(1)} m · **Peso** ${(species.weightHg / 10).toFixed(1)} kg · **Gênero** ${genderLabel(species.genderRate)}`,
          `**Captura** ${species.catchRate} · **Exp. base** ${species.expYield} · **Crescimento** ${GROWTH_LABELS[species.growthRate] ?? species.growthRate}`,
          `**EVs** ${evs || "—"} · **Ovos** ${species.eggGroups.map((group) => EGG_GROUP_LABELS[group] ?? group).join(", ")} (${species.eggCycles} ciclos)`,
          heldText ? `**Item selvagem** ${heldText}` : null,
        ),
      );

    const evolution = evolutionField(container, species);
    if (evolution) card.addSeparatorComponents(separator()).addTextDisplayComponents(text("### Evolução", evolution));
    card.addTextDisplayComponents(text(`-# ${dexNumbers.join(" · ")} • ${VERSION_GROUP_LABELS[versionGroup]}`));

    await message.reply(v2(card, files));
  },
});
