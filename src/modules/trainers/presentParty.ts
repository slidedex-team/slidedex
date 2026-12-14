import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { DEFAULT_REGION, REGIONS } from "../../domain/games.js";
import { pokemonStats } from "../../domain/pokemon/stats.js";
import type { MajorStatus, PokemonInstance } from "../../domain/pokemon/types.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import { renderPartyScreen, type PartyScreenMon } from "../party-render/index.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { attachment, COLORS, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { PARTY_SIZE } from "./TrainerService.js";
import { hpBar } from "../emojis/hpBarEmojis.js";

export { hpBar };

export const STATUS_LABELS: Record<MajorStatus, string> = {
  sleep: "SLP",
  freeze: "FRZ",
  paralysis: "PAR",
  poison: "PSN",
  toxic: "PSN",
  burn: "BRN",
};

export function hpOf(container: Container, data: PokemonInstance): { hp: number; maxHp: number } {
  const species = container.gameData.species(data.species)!;
  const maxHp = pokemonStats(data, species).hp;
  return { hp: data.hp ?? maxHp, maxHp };
}


const GENDER_SUFFIX = { male: " ♂", female: " ♀", genderless: "" } as const;

export function partyScreenMon(container: Container, data: PokemonInstance): PartyScreenMon {
  const { hp, maxHp } = hpOf(container, data);
  const ref = container.sprites.find(String(data.species), data.form === "default" ? undefined : data.form) ?? container.sprites.find(String(data.species));
  const icon = ref ? container.sprites.iconPath(ref) : undefined;
  return {
    species: data.species,
    name: pokemonName(container, data),
    level: data.level,
    gender: data.gender,
    hp,
    maxHp,
    status: data.status,
    heldItem: data.heldItem,
    ...(icon ? { icon } : {}),
  };
}

function statusTag(hp: number, data: PokemonInstance): string {
  return hp <= 0 ? " `FNT`" : data.status ? ` \`${STATUS_LABELS[data.status]}\`` : "";
}

// Tela de Pokémon (party menu) como no jogo ; ▲▼ movem o cursor.
export async function partyCard(container: Container, userId: string, ownerName: string, guildId: string | null, cursor = 0): Promise<V2Payload> {
  const [party, inPc, settings] = await Promise.all([
    container.game.party(userId),
    container.pokemon.boxCount(userId),
    guildId ? container.guildSettings.get(guildId) : undefined,
  ]);
  const prefix = container.config.discord.prefix;
  const versionGroup = battleRenderVersionGroup(REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0]);
  const slot = party.length ? ((Math.trunc(cursor) % party.length) + party.length) % party.length : 0;

  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(`### Equipe de ${ownerName}`));
  const files = [];
  const png = await renderPartyScreen({ versionGroup, party: party.map((owned) => partyScreenMon(container, owned.data)), cursor: slot }).catch((error: unknown) => {
    container.logger?.warn("Falha ao desenhar a equipe", error);
    return undefined;
  });
  if (png) {
    const image = attachment(png, "equipe.png");
    files.push(image.file);
    card.addMediaGalleryComponents(gallery({ url: image.url, description: `Equipe de ${ownerName}` }));
    if (!party.length) card.addTextDisplayComponents(text("Sua equipe está vazia."));
  } else {
    const lines = party.map((owned, index) => {
      const { data } = owned;
      const { hp, maxHp } = hpOf(container, data);
      return [
        `${index === slot ? "▶ " : ""}**${index + 1}.** ${container.emojis.pokemon(data.species)} **${pokemonName(container, data)}**${data.shiny ? " ✨" : ""}${GENDER_SUFFIX[data.gender]} · Nv. ${data.level}${statusTag(hp, data)} · \`#${owned.index}\``,
        `${hpBar(container.emojis, hp, maxHp)} \`${hp}/${maxHp}\``,
      ].join("\n");
    });
    card.addTextDisplayComponents(text(lines.length ? lines.join("\n\n") : "Sua equipe está vazia."));
  }
  card
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(`-# ${party.length}/${PARTY_SIZE} na equipe · ${inPc} no PC · \`${prefix}equipe lider <número>\` · cure e use o PC no Centro Pokémon (\`${prefix}jogar\`)`),
    );
  if (party.length > 1) {
    const nav = (label: string, next: number) =>
      new ButtonBuilder().setCustomId(customId("party", userId, next, label)).setLabel(label).setStyle(ButtonStyle.Secondary);
    card.addActionRowComponents(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(nav("▲", (slot + party.length - 1) % party.length), nav("▼", (slot + 1) % party.length)),
    );
  }
  return v2(card, files);
}
