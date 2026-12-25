import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";

/** Um botão que abre uma página do site: o texto e o endereço ("/itens/bicycle"). */
export interface SiteLink {
  label: string;
  path: string;
}

/** A página do Pokémon na Pokédex (nada se a espécie não existe). */
export function dexLink(container: Pick<Container, "gameData">, species: number | undefined): SiteLink[] {
  const found = species === undefined ? undefined : container.gameData.species(species);
  return found ? [{ label: "Ver " + found.displayName, path: "/pokedex/" + found.name }] : [];
}

type WithSite = { config?: Pick<Container["config"], "site"> | undefined };

/** O endereço inteiro de uma página do site. */
export const siteUrl = (container: WithSite, path: string) => (container.config?.site?.url ?? "https://slidedex.site").replace(/\/$/, "") + path;

export const linkButton = (container: WithSite, link: SiteLink) => new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(link.label.slice(0, 80)).setURL(siteUrl(container, link.path));

/** A linha de botões do site embaixo de um aviso. */
export const linkRow = (container: WithSite, ...links: SiteLink[]) => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...links.map((link) => linkButton(container, link)));

/** Um lugar do mapa; com x e y (os do jogo), o mapa abre com um alfinete naquele bloco. */
export const mapPath = (map: string, spot?: { x: number; y: number }) => "/mapa?local=" + encodeURIComponent(map) + (spot ? "&x=" + spot.x + "&y=" + spot.y : "");
