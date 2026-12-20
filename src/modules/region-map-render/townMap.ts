import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId, defineButton } from "../../core/interactions/types.js";
import { newGame } from "../campaign/state.js";
import { bagCard } from "../trainers/presentBag.js";
import { attachment, COLORS, ephemeral, errorCard, errorNotice, gallery, text, v2, type V2Payload } from "../ui/v2.js";
import { availableRegions, placeLabel, regionPlaces, REGIONS, renderRegionMap, SWITCH_BUTTON, type RegionKey, type RegionPlace } from "./index.js";
import { placeUnderCursor, playerOnRegionMap, regionMapScreen, type TownMapView } from "./campaignMap.js";

export const TOWN_MAP_ITEM = "town-map";
const PREFIX = "tmap";

/** Os nomes do menu de trocar de mapa (switch_map_menu.png). */
export const REGION_LABELS: Record<RegionKey, string> = {
  kanto: "Kanto",
  "sevii-123": "Sevii Islands 1, 2 e 3",
  "sevii-45": "Sevii Islands 4 e 5",
  "sevii-67": "Sevii Islands 6 e 7",
};

function button(userId: string, label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string, disabled = false): ButtonBuilder {
  const built = new ButtonBuilder().setCustomId(customId(PREFIX, userId, ...args)).setLabel(label).setStyle(style).setDisabled(disabled);
  return emoji ? built.setEmoji(emoji) : built;
}

function row(...components: (ButtonBuilder | StringSelectMenuBuilder)[]): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

const KIND_LABEL: Record<RegionPlace["kind"], string> = { town: "Cidade", route: "Rota", dungeon: "Caverna ou lugar" };

/** Os lugares nos selects (até 25 por select): tudo junto se couber, senão cidades e lugares num e rotas no outro. */
export function placeGroups(places: RegionPlace[]): { placeholder: string; places: RegionPlace[] }[] {
  if (places.length <= 25) return [{ placeholder: "Apontar um lugar", places }];
  return [
    { placeholder: "Apontar uma cidade ou lugar", places: places.filter((place) => place.kind !== "route").slice(0, 25) },
    { placeholder: "Apontar uma rota", places: places.filter((place) => place.kind === "route").slice(0, 25) },
  ].filter((group) => group.places.length);
}

/** As opções do select: a cidade e o lugar dentro dela (Lavender e a Pokémon Tower) dividem o quadrado, então o valor leva o índice. */
export function placeOptions(places: RegionPlace[], at: { x: number; y: number }): { label: string; value: string; description: string; default: boolean }[] {
  const firstHere = places.findIndex((place) => place.x === at.x && place.y === at.y);
  return places.map((place, index) => ({ label: placeLabel(place.name).slice(0, 100), value: place.x + "." + place.y + "." + index, description: KIND_LABEL[place.kind], default: index === firstHere }));
}

/**
 * O Town Map (region_map.c, REGIONMAP_TYPE_NORMAL) aberto pela mochila: o mapa onde o jogador está, com o ícone dele e o
 * cursor; os selects trocam de mapa (Kanto e as Sevii Islands já liberadas, o SWITCH do jogo) e apontam um lugar para
 * ver o nome. Só olhar: nada muda no jogo.
 */
export async function townMapCard(container: Container, userId: string, view?: TownMapView): Promise<V2Payload> {
  const [campaign, trainer] = await Promise.all([container.campaigns.get(userId), container.trainers.find(userId)]);
  const state = campaign?.state ?? newGame();
  const gender = trainer?.gender === "female" ? "female" : "male";
  const here = playerOnRegionMap(state);
  const regions = availableRegions({ flags: state.flags });
  const at = view && regions.includes(view.region) ? view : here;
  const screen = regionMapScreen(state, gender, "town", at);
  const image = attachment(await renderRegionMap(screen), "town-map.png");
  const pointed = placeUnderCursor(state, at.region, at.x, at.y);
  const herePlace = placeUnderCursor(state, here.region, here.x, here.y)[0];
  const icon = container.emojis.item(TOWN_MAP_ITEM, "🗺️");
  const atHome = at.region === here.region && at.x === here.x && at.y === here.y;
  const card = new ContainerBuilder()
    .setAccentColor(COLORS.brand)
    .addTextDisplayComponents(text("### " + icon + " Town Map", herePlace ? "-# Você está em **" + herePlace + "**." : null, !atHome && pointed.length ? "📍 " + pointed.map((name) => "**" + name + "**").join(" · ") : null))
    .addMediaGalleryComponents(gallery({ url: image.url, description: "Town Map: " + (pointed.join(", ") || REGION_LABELS[at.region]) }));

  // o mapa e o lugar nos selects (só para olhar), o jogador e a mochila nos botões; sem setas nem Cancelar
  if (regions.length > 1) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(PREFIX, userId, "r"))
          .setPlaceholder("Trocar de mapa")
          .addOptions(regions.map((region) => ({ label: REGION_LABELS[region], value: region, default: region === at.region, ...(region === here.region ? { description: "Você está aqui" } : {}) }))),
      ),
    );
  }
  for (const [index, group] of placeGroups(regionPlaces(at.region, { flags: state.flags })).entries()) {
    card.addActionRowComponents(
      row(
        new StringSelectMenuBuilder()
          .setCustomId(customId(PREFIX, userId, "p", at.region, index))
          .setPlaceholder(group.placeholder)
          .addOptions(placeOptions(group.places, at)),
      ),
    );
  }
  card.addActionRowComponents(row(button(userId, "Onde estou", ["h"], ButtonStyle.Primary, "📍", atHome), button(userId, "Mochila", ["off"], ButtonStyle.Secondary, "🎒")));
  return v2(card, [image.file]);
}

/** O que o clique pede: o mapa do select (o cursor vai para o SWITCH, como no jogo), o lugar do select ou o jogador. */
export function townMapView(action: string | undefined, region: string | undefined, value: string | undefined): TownMapView {
  if (action === "r") {
    const chosen = REGIONS.find((key) => key === value);
    return chosen ? { region: chosen, x: SWITCH_BUTTON.x, y: SWITCH_BUTTON.y } : undefined;
  }
  if (action === "p") {
    const chosen = REGIONS.find((key) => key === region);
    const [x, y] = (value ?? "").split(".").map(Number);
    return chosen && Number.isInteger(x) && Number.isInteger(y) ? { region: chosen, x: x!, y: y! } : undefined;
  }
  return undefined;
}

/** tmap:<userId>:r (select do mapa) | p:<mapa>:<n> (select do lugar) | h (onde estou) | off (volta para a mochila). */
export const townMapButton = defineButton({
  prefix: PREFIX,
  async execute(interaction, [userId, action, region], container) {
    if (interaction.user.id !== userId) {
      await interaction.reply(ephemeral(errorNotice("Esse Town Map não é seu.")));
      return;
    }
    if (!(await container.bag.get(userId))[TOWN_MAP_ITEM]) {
      await interaction.update({ ...errorCard("Você não tem mais o Town Map."), attachments: [] });
      return;
    }
    if (action === "off") {
      await interaction.update({ ...(await bagCard(container, userId, interaction.user.username, interaction.guildId ?? "", "key-items", TOWN_MAP_ITEM)), attachments: [] });
      return;
    }
    await interaction.deferUpdate();
    const value = interaction.isStringSelectMenu() ? interaction.values[0] : undefined;
    const view = townMapView(action, region, value);
    await interaction.editReply({ ...(await townMapCard(container, userId, view)), attachments: [] });
  },
});
