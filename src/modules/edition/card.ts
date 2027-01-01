import { ButtonBuilder, ButtonStyle, ContainerBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { regionOf } from "../../db/saves.js";
import { EDITIONS, editionsOf, editionOf, REGIONS, type EditionId, type RegionId } from "../../domain/games.js";
import type { SpeciesData } from "../../domain/gamedata.js";
import { monMention } from "../pokemon/monEmoji.js";
import { foldOptions, row, selectMenu } from "../ui/picker.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { editionFacts, type EditionFacts, type EditionMon } from "./facts.js";
import { renderEdition, renderEditionChoice, type EditionPanel } from "./render.js";

export const EDITION_BUTTON = "versao";

export type EditionTab = "so" | "faltam" | "premios" | "trocas";
const TABS: { id: EditionTab; label: string; emoji: string }[] = [
  { id: "so", label: "Só aqui", emoji: "⭐" },
  { id: "faltam", label: "Não aparecem", emoji: "❌" },
  { id: "premios", label: "Prêmios", emoji: "🎁" },
  { id: "trocas", label: "Trocas", emoji: "🔁" },
];

export interface EditionView {
  /** a versão aberta; sem ela, a tela que mostra todas lado a lado */
  edition?: EditionId;
  tab?: EditionTab;
  /** o Pokémon escolhido na lista (SPECIES_*) */
  species?: string;
  /** a parte da lista, quando ela passa de 25 */
  page?: number;
  /** pedindo a confirmação da escolha */
  sure?: boolean;
  /** uma linha antes de tudo (o cadastro que acabou de terminar) */
  intro?: string;
}

const images = new Map<string, Buffer>();
/** As imagens são poucas (uma por versão, aba e Pokémon marcado) e iguais para todo mundo: desenhadas uma vez. */
async function drawn(key: string, draw: () => Promise<Buffer>): Promise<Buffer> {
  const known = images.get(key);
  if (known) return known;
  const png = await draw();
  if (images.size >= 120) images.delete(images.keys().next().value!);
  images.set(key, png);
  return png;
}

const speciesOf = (container: Container, constant: string): SpeciesData | undefined => container.gameData.species(constant.replace(/^SPECIES_/, "").toLowerCase().replace(/_/g, "-"));

const listPt = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : names.slice(0, -1).join(", ") + " e " + names.at(-1));

/** O que muda e o que não muda, para quem nunca jogou saber o que está escolhendo. */
function howItWorks(region: RegionId, chosen: EditionId | undefined): string {
  const changes = region === "kanto" ? "os Pokémon que aparecem no mato, na água e nas cavernas, os prêmios do Game Corner, três trocas com personagens e a forma do Deoxys" : "os Pokémon que aparecem no mato, na água e nas cavernas, a história (a equipe vilã, o lendário, o Líder de Sootopolis e o Campeão), quem vaga pelas rotas depois da Liga, três trocas com personagens e alguns itens das rotas";
  return [
    "**O que muda:** " + changes + ".",
    "**O que é igual:** " + (region === "hoenn" ? "o mapa, as lojas e os prêmios do Game Corner. A Battle Frontier e o Match Call, que eram só do Emerald, valem nas três." : "a história, o mapa, os Ginásios, a Liga e os itens."),
    "**E o que falta na sua versão?** Dá para conseguir trocando com quem joga outra versão e nos Surtos. Batalhas, trocas, eventos e raids juntam todas as versões.",
    chosen ? null : "**Dá para mudar depois?** Não. A versão vale para o seu save de " + REGIONS[region].label + " até o fim.",
  ].filter(Boolean).join("\n");
}

const TEAMS = { aqua: "a Equipe Aqua", magma: "a Equipe Magma" };

/** Hoenn: contra quem é a história, o lendário dela e quem vaga pelas rotas. */
function storyLine(container: Container, { story }: EditionFacts): string | null {
  if (!story) return null;
  const name = (constant: string) => ((species) => (species ? monMention(container, species.dex, species.displayName) : constant))(speciesOf(container, constant));
  return "**Na história:** " + listPt(story.teams.map((team) => TEAMS[team])) + ", e o lendário " + name(story.legend) + ".\n**Vagando pelas rotas depois da Liga:** " + story.roamers.map(name).join(" ou ") + (story.roamers.length > 1 ? ", à sua escolha." : ".");
}

/** Os da história e os do pós-game, cada parte com o nome dela; só as que têm alguém. */
const byMoment = (mons: EditionMon[]) =>
  [{ title: "Durante a história", mons: mons.filter((mon) => !mon.postGame) }, { title: "Pós-game", mons: mons.filter((mon) => mon.postGame) }].filter((group) => group.mons.length);

function panelOf(container: Container, view: { edition: EditionId; tab: EditionTab; species?: string | undefined }): EditionPanel {
  const facts = editionFacts(view.edition);
  const { label } = EDITIONS[view.edition];
  const icon = (constant: string) => {
    const species = speciesOf(container, constant)!;
    return "assets/pokemon/" + String(species.dex).padStart(4, "0") + "-" + species.name + "/" + (species.dex === 201 ? "a" : "default") + "/icon.png";
  };
  if (view.tab === "trocas") return { kind: "trades", title: "Trocas no " + label, rows: facts.trades.map((trade) => ({ give: icon(trade.wanted), get: icon(trade.given), place: trade.place })) };
  if (view.tab === "premios") return { kind: "grid", title: "Prêmios do Game Corner, em fichas", groups: [{ icons: facts.prizes.map((prize) => ({ file: icon(prize.species), label: prize.coins.toLocaleString("pt-BR") })) }] };
  const mons = view.tab === "so" ? facts.only : facts.missing;
  return { kind: "grid", title: view.tab === "so" ? "Só aparecem no " + label : "Não aparecem no " + label, groups: byMoment(mons).map((group) => ({ title: group.title, icons: group.mons.map((mon) => ({ file: icon(mon.species), selected: mon.species === view.species })) })) };
}

/** Até seis lugares, para a linha caber no celular. */
const placesLine = (places: string[]) => (places.length > 6 ? places.slice(0, 6).join(", ") + " e mais " + (places.length - 6) : listPt(places));

function detail(container: Container, view: { edition: EditionId; tab: EditionTab; species?: string | undefined }, others: EditionId[]): string {
  const facts = editionFacts(view.edition);
  const { label } = EDITIONS[view.edition];
  const name = (constant: string) => ((species) => (species ? monMention(container, species.dex, species.displayName) : constant))(speciesOf(container, constant));
  if (view.tab === "premios") return "No Game Corner de Celadon City, você troca fichas por: " + listPt(facts.prizes.map((prize) => name(prize.species) + " (" + prize.coins.toLocaleString("pt-BR") + ")")) + ".";
  if (view.tab === "trocas") return "Três personagens pedem e entregam Pokémon diferentes:\n" + facts.trades.map((trade) => "- **" + trade.place + ":** dê " + name(trade.wanted) + " e receba " + name(trade.given) + ".").join("\n");
  const mons = view.tab === "so" ? facts.only : facts.missing;
  const picked = mons.find((mon) => mon.species === view.species);
  const elsewhere = others.map((other) => EDITIONS[other].label).join(" ou no ");
  if (picked) return name(picked.species) + (view.tab === "so" ? " aparece no " + label + " em: " : " não aparece no " + label + ". " + (others.length > 1 ? "Em outra" : "Na outra") + " versão, ele fica em: ") + placesLine(picked.places) + "." + (picked.postGame ? " Só no pós-game, depois da Liga." : "");
  const later = mons.filter((mon) => mon.postGame).length;
  const moment = later ? "\n**Pós-game:** " + later + (later > 1 ? " deles só aparecem" : " deles só aparece") + " depois da Liga." : "";
  return (view.tab === "so"
    ? "Estes " + mons.length + " Pokémon são selvagens no **" + label + "** e faltam no " + elsewhere + ". Escolha um na lista para ver onde ele fica."
    : "Estes " + mons.length + " não são selvagens no **" + label + "**: dá para conseguir trocando com quem joga outra versão e em alguns Surtos. Escolha um na lista para ver onde ele fica na outra versão.") + moment;
}

/** O menu das versões: comparar, abrir cada uma, ver onde os Pokémon ficam e escolher. */
export async function editionCard(container: Container, userId: string, view: EditionView = {}): Promise<V2Payload> {
  const region = regionOf(userId);
  const state = (await container.campaigns.get(userId))?.state;
  const chosen = state?.edition ? editionOf(state) : undefined;
  // o .jogar cria o save antes da escolha: só quem já tem um Pokémon tem o que continuar
  const played = Boolean(state) && (await container.game.party(userId)).length > 0;
  const editions = editionsOf(region);
  const id = (...args: (string | number)[]) => customId(EDITION_BUTTON, userId, ...args);
  const button = (label: string, args: (string | number)[], style = ButtonStyle.Secondary, emoji?: string) => {
    const built = new ButtonBuilder().setCustomId(id(...args)).setLabel(label).setStyle(style);
    return emoji ? built.setEmoji(emoji) : built;
  };
  const card = new ContainerBuilder().setAccentColor(COLORS.brand);
  const status = chosen ? "-# Você joga **Pokémon " + EDITIONS[chosen].label + "** em " + REGIONS[region].label + "." : played ? "-# O seu jogo está igual, com tudo o que você já fez. Até escolher, ele segue o " + EDITIONS[editionOf(state!)].label + "." : null;

  if (view.sure && view.edition && !chosen) {
    const { label } = EDITIONS[view.edition];
    card
      .addTextDisplayComponents(text("## Jogar Pokémon " + label + "?", "A versão vale para o seu save de " + REGIONS[region].label + " até o fim e não dá para trocar depois." + (played ? " Você continua de onde parou, com a mesma equipe, itens e insígnias: " + (region === "hoenn" ? "a história que falta, os selvagens e as trocas" : "só os selvagens, os prêmios e as trocas") + " passam a ser do " + label + "." : "")))
      .addActionRowComponents(row(button("Sim, jogar " + label, ["sim", view.edition], ButtonStyle.Success, "✅"), button("Voltar", ["ver", view.edition, "so"], ButtonStyle.Secondary, "↩️")));
    return v2(card);
  }

  if (!view.edition) {
    const image = attachment(await drawn(region, () => renderEditionChoice(editions)), "versoes.png");
    card
      .addTextDisplayComponents(text(view.intro ?? null, "## " + (chosen ? "As versões de " + REGIONS[region].label : "Qual versão você quer jogar?"), status))
      .addMediaGalleryComponents(gallery({ url: image.url, description: listPt(editions.map((edition) => "Pokémon " + EDITIONS[edition].label)) }))
      .addTextDisplayComponents(text(howItWorks(region, chosen)))
      .addSeparatorComponents(separator())
      .addActionRowComponents(row(...editions.map((edition) => button("Conhecer o " + EDITIONS[edition].label, ["ver", edition, "so"], ButtonStyle.Primary))));
    return v2(card, [image.file]);
  }

  const { edition } = view;
  const facts = editionFacts(edition);
  const tabs = TABS.filter((entry) => (entry.id === "premios" ? facts.prizes.length : entry.id === "trocas" ? facts.trades.length : true));
  const { id: tab, label: tabLabel } = tabs.find((entry) => entry.id === view.tab) ?? tabs[0]!;
  const now = { edition, tab, species: view.species };
  const image = attachment(await drawn([edition, tab, view.species ?? ""].join("|"), () => renderEdition(edition, panelOf(container, now))), "versao.png");
  card
    .addTextDisplayComponents(text("## Pokémon " + EDITIONS[edition].label, status))
    .addMediaGalleryComponents(gallery({ url: image.url, description: "Pokémon " + EDITIONS[edition].label + ": " + tabLabel }))
    .addTextDisplayComponents(text(storyLine(container, facts), detail(container, now, editions.filter((other) => other !== edition))));
  card.addActionRowComponents(row(...tabs.map((entry) => button(entry.label, ["ver", edition, entry.id], entry.id === tab ? ButtonStyle.Primary : ButtonStyle.Secondary, entry.emoji))));
  const mons: EditionMon[] = tab === "so" ? facts.only : tab === "faltam" ? facts.missing : [];
  if (mons.length) {
    const options = mons.flatMap((mon) => {
      const species = speciesOf(container, mon.species);
      const emoji = species && componentEmoji(container.emojis?.pokemon(species.dex));
      return species ? [{ label: species.displayName, value: mon.species, description: (mon.postGame ? "Pós-game: " : "") + mon.places.slice(0, 3).join(", "), ...(emoji ? { emoji } : {}) }] : [];
    });
    card.addActionRowComponents(row(selectMenu(id("mon", edition, tab), "Onde cada um aparece", foldOptions(options, view.page), view.species)));
  }
  card.addSeparatorComponents(separator());
  card.addActionRowComponents(
    row(
      ...(chosen ? [] : [button("Quero o " + EDITIONS[edition].label, ["quero", edition], ButtonStyle.Success)]),
      ...editions.filter((other) => other !== edition).map((other) => button("Ver o " + EDITIONS[other].label, ["ver", other, tab])),
      button("Comparar", ["inicio"], ButtonStyle.Secondary, "↩️"),
    ),
  );
  return v2(card, [image.file]);
}
