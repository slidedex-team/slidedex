import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ContainerBuilder, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { DEFAULT_REGION, REGIONS } from "../../domain/games.js";
import { pokemonStats } from "../../domain/pokemon/stats.js";
import type { MajorStatus, PokemonInstance } from "../../domain/pokemon/types.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import { renderPartyScreen, type PartyScreenMon } from "../party-render/index.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { attachment, COLORS, componentEmoji, gallery, separator, text, v2, type V2Payload } from "../ui/v2.js";
import { row, selectMenu } from "../ui/picker.js";
import { PARTY_SIZE } from "./TrainerService.js";
import { hpBar } from "../emojis/hpBarEmojis.js";
import { isMail } from "../mail/mail.js";
import { MAIL_PREFIX, writeMailButton } from "../mail/present.js";

export { hpBar };

export const STATUS_LABELS: Record<MajorStatus, string> = {
  sleep: "DOR",
  freeze: "CON",
  paralysis: "PAR",
  poison: "ENV",
  toxic: "ENV",
  burn: "QUE",
};

export function hpOf(container: Container, data: PokemonInstance): { hp: number; maxHp: number } {
  const species = container.gameData.species(data.species)!;
  const maxHp = pokemonStats(data, species).hp;
  return { hp: data.hp ?? maxHp, maxHp };
}


const GENDER_SUFFIX = { male: " ♂", female: " ♀", genderless: "" } as const;

/** Ícone e foto do ovo (graphics/pokemon/egg). */
export const EGG_ICON = "assets/egg/icon.png";
export const EGG_FRONT = "assets/egg/front.png";

export function partyScreenMon(container: Container, data: PokemonInstance): PartyScreenMon {
  const { hp, maxHp } = hpOf(container, data);
  if (data.isEgg) return { species: data.species, name: pokemonName(container, data), level: data.level, gender: "genderless", hp: maxHp, maxHp, status: null, heldItem: null, icon: EGG_ICON, egg: true };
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

const STATUS_EMOJI: Record<MajorStatus, string> = { sleep: "slp", freeze: "frz", paralysis: "par", poison: "psn", toxic: "psn", burn: "brn" };

/** O problema de status depois do nível: a etiqueta do jogo em português (app emoji) ou o texto dela (" `ENV`"). */
export function statusBadge(emojis: { status(status: string, fallback?: string): string }, hp: number, status: MajorStatus | null | undefined): string {
  if (hp <= 0) return " " + emojis.status("fnt", "`DES`");
  return status ? " " + emojis.status(STATUS_EMOJI[status], "`" + STATUS_LABELS[status] + "`") : "";
}

function statusTag(container: Container, hp: number, data: PokemonInstance): string {
  return statusBadge(container.emojis, hp, data.status);
}

export interface PartyCardOptions {
  /** "DAR" da mochila: a tela pergunta a qual Pokémon dar o item (baggive). */
  give?: { item: string };
  /** Aviso do que acabou de acontecer (item dado, tirado...). */
  notice?: string;
  /** TROCAR: o Pokémon (id) que vai mudar de lugar; a tela pergunta "Mover para onde?". */
  swap?: number;
}

// Tela de Pokémon (party menu) como no jogo ; ▲▼ movem o cursor.
export async function partyCard(container: Container, userId: string, ownerName: string, guildId: string | null, cursor = 0, options: PartyCardOptions = {}): Promise<V2Payload> {
  const { give, notice } = options;
  const moving = give ? undefined : options.swap;
  const giveItem = give ? container.gameData.item(give.item) : undefined;
  const [party, inPc, settings] = await Promise.all([
    container.game.party(userId),
    container.pokemon.boxCount(userId),
    guildId ? container.guildSettings.get(guildId) : undefined,
  ]);
  const versionGroup = battleRenderVersionGroup(REGIONS[settings?.region ?? DEFAULT_REGION].spritePriority[0]);
  const slot = party.length ? ((Math.trunc(cursor) % party.length) + party.length) % party.length : 0;

  const title = give ? "### " + container.emojis.item(give.item, "🤲") + " Dar " + (giveItem?.displayName ?? give.item) : "### " + container.emojis.item("poke-ball", "🔴") + " Equipe de " + ownerName;
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text(title));
  const files = [];
  // sem o "Escolha um POKéMON." do jogo: aqui se escolhe pelo menu e pelos botões da mensagem; no DAR fica a pergunta do jogo
  const png = await renderPartyScreen({ versionGroup, party: party.map((owned) => partyScreenMon(container, owned.data)), cursor: slot, message: give ? "Dar a qual POKéMON?" : moving !== undefined ? "Mover para onde?" : null }).catch((error: unknown) => {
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
        `${index === slot ? "▶ " : ""}**${index + 1}.** ${container.emojis.pokemon(data.species)} **${pokemonName(container, data)}**${data.shiny ? " ✨" : ""}${GENDER_SUFFIX[data.gender]} · Nv. ${data.level}${statusTag(container, hp, data)} · \`#${owned.index}\``,
        `${hpBar(container.emojis, hp, maxHp)} \`${hp}/${maxHp}\``,
      ].join("\n");
    });
    card.addTextDisplayComponents(text(lines.length ? lines.join("\n\n") : "Sua equipe está vazia."));
  }
  if (notice) card.addTextDisplayComponents(text(notice));
  card
    .addSeparatorComponents(separator())
    .addTextDisplayComponents(
      text(
        give
          ? "-# Se o Pokémon já estiver segurando algo, o item antigo volta para a mochila."
          : `-# ${party.length}/${PARTY_SIZE} na equipe · ${inPc} no PC`,
      ),
    );
  // o Pokémon no select (só move o cursor da tela) e o que fazer com ele nos botões
  const selected = party[slot];
  if (selected && give) {
    card.addActionRowComponents(row(partySelect(container, party, customId("baggive", userId, give.item, "nav"), "Dar a qual Pokémon?", slot)));
    card.addActionRowComponents(
      row(
        // a carta abre a janela do Easy Chat antes de ser entregue (CB2_WriteMailToGiveMonFromBag)
        isMail(give.item)
          ? writeMailButton(userId, selected.id, give.item, "bag", "Escrever e dar a " + pokemonName(container, selected.data))
          : new ButtonBuilder().setCustomId(customId("baggive", userId, give.item, "to", selected.id)).setLabel(("Dar a " + pokemonName(container, selected.data)).slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji("🤲"),
        new ButtonBuilder().setCustomId(customId("bag", userId, giveItem?.pocket ?? "items", give.item, "voltar")).setLabel("Mochila").setStyle(ButtonStyle.Secondary).setEmoji("🎒"),
      ),
    );
  } else if (selected && moving !== undefined && party.length > 1) {
    // TROCAR (o SWITCH da tela de Pokémon): escolhe com quem ele troca de lugar
    const others = party.flatMap((owned, index) => (owned.id === moving ? [] : [{ owned, index }]));
    card.addActionRowComponents(
      row(
        selectMenu(
          customId("partyact", userId, moving, "swap"),
          "Trocar de lugar com qual Pokémon?",
          others.map(({ owned, index }) => ({
            label: index + 1 + ". " + pokemonName(container, owned.data) + (owned.data.isEgg ? "" : " · Nv. " + owned.data.level),
            value: String(owned.id),
            emoji: componentEmoji(container.emojis.pokemon(owned.data.species)),
          })),
        ),
      ),
    );
    card.addActionRowComponents(row(new ButtonBuilder().setCustomId(customId("partyact", userId, moving, "party")).setLabel("Cancelar").setStyle(ButtonStyle.Secondary).setEmoji("↩️")));
  } else if (selected) {
    const name = pokemonName(container, selected.data);
    card.addActionRowComponents(row(partySelect(container, party, customId("party", userId), "Escolha um Pokémon", slot)));
    card.addActionRowComponents(
      row(
        new ButtonBuilder().setCustomId(customId("partyact", userId, selected.id, "info")).setLabel(("Resumo de " + name).slice(0, 80)).setStyle(ButtonStyle.Primary).setEmoji("📋"),
        // TROCAR muda de lugar com outro; líder põe em primeiro (o que sai na frente da batalha e conta nos encontros)
        ...(party.length > 1 ? [new ButtonBuilder().setCustomId(customId("partyact", userId, selected.id, "trocar")).setLabel("Trocar").setStyle(ButtonStyle.Secondary).setEmoji("🔄")] : []),
        ...(slot > 0 ? [new ButtonBuilder().setCustomId(customId("partyact", userId, selected.id, "lider")).setLabel("Tornar líder").setStyle(ButtonStyle.Secondary).setEmoji("⭐")] : []),
        new ButtonBuilder().setCustomId(customId("partyact", userId, selected.id, "item")).setLabel("Item").setStyle(ButtonStyle.Secondary).setEmoji("🎒"),
        // CURSOR_OPTION_MAIL: quem segura uma carta tem a opção CARTA (ler ou tirar)
        ...(isMail(selected.data.heldItem) ? [new ButtonBuilder().setCustomId(customId(MAIL_PREFIX, userId, "read", selected.id)).setLabel("Carta").setStyle(ButtonStyle.Secondary).setEmoji("✉️")] : []),
      ),
    );
  }
  return v2(card, files);
}

/** Select com a equipe (o valor é a posição): nível, HP, o que segura e o status de cada um. */
function partySelect(container: Container, party: { id: number; data: PokemonInstance }[], id: string, placeholder: string, slot: number) {
  return selectMenu(
    id,
    placeholder,
    party.map((owned, index) => {
      const { hp, maxHp } = hpOf(container, owned.data);
      const held = owned.data.heldItem ? container.gameData.item(owned.data.heldItem)?.displayName ?? owned.data.heldItem : undefined;
      return {
        label: pokemonName(container, owned.data) + " · Nv. " + owned.data.level + " · " + hp + "/" + maxHp + " HP",
        value: String(index),
        description: (held ? "Segurando " + held : "Sem item") + (owned.data.status ? " · " + STATUS_LABELS[owned.data.status] : ""),
        emoji: componentEmoji(container.emojis.pokemon(owned.data.species)),
      };
    }),
    String(slot),
  );
}
