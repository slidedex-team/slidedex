import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, type MessageActionRowComponentBuilder } from "discord.js";

/**
 * O padrão das telas do bot no Discord: em vez de ▲▼ e do B/CANCELAR do jogo, um select para escolher (a categoria,
 * o item, o Pokémon), dois botões para trocar de página quando a lista passa de 25 (o máximo de um select) e os botões
 * de ação do que foi escolhido. Escolher só mostra (a descrição, a tela do jogo com o cursor ali); quem faz é o botão.
 */
export const PICK_PAGE = 25;

export type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;

export interface PickOption {
  label: string;
  value: string;
  description?: string | undefined;
  emoji?: { id?: string; name?: string; animated?: boolean } | undefined;
}

export function row(...components: (ButtonBuilder | StringSelectMenuBuilder)[]): Row {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...components);
}

/** Um select com a opção escolhida já marcada (o Discord mostra ela no lugar do texto de ajuda). */
export function selectMenu(id: string, placeholder: string, options: PickOption[], selected?: string): StringSelectMenuBuilder {
  return new StringSelectMenuBuilder()
    .setCustomId(id)
    .setPlaceholder(placeholder.slice(0, 150))
    .addOptions(
      options.slice(0, PICK_PAGE).map((option) => ({
        label: option.label.slice(0, 100) || "?",
        value: option.value.slice(0, 100),
        ...(option.description ? { description: option.description.slice(0, 100) } : {}),
        ...(option.emoji ? { emoji: option.emoji } : {}),
        ...(option.value === selected ? { default: true } : {}),
      })),
    );
}

export interface Paged {
  page: number;
  pages: number;
  /** Índice do primeiro da página na lista inteira. */
  start: number;
}

/** A página onde está o escolhido (25 por página). */
export function pageAt(index: number, total: number): Paged {
  const pages = Math.max(1, Math.ceil(total / PICK_PAGE));
  const page = Math.min(pages - 1, Math.max(0, Math.floor(index / PICK_PAGE)));
  return { page, pages, start: page * PICK_PAGE };
}

/** A lista inteira num select de uma página (a do escolhido), com "página 2/3" no texto de ajuda quando há mais. */
export function pagedSelect(id: string, placeholder: string, options: PickOption[], selectedIndex: number): { menu: StringSelectMenuBuilder } & Paged {
  const paged = pageAt(selectedIndex, options.length);
  const label = paged.pages > 1 ? placeholder + " (página " + (paged.page + 1) + "/" + paged.pages + ")" : placeholder;
  const menu = selectMenu(id, label, options.slice(paged.start, paged.start + PICK_PAGE), options[selectedIndex]?.value);
  return { menu, ...paged };
}

/** ◀ e ▶ de página (só quando há mais de uma); `id` recebe o índice do primeiro item da página de destino. */
export function pageButtons(paged: Paged, id: (start: number, label: string) => string): ButtonBuilder[] {
  if (paged.pages < 2) return [];
  const go = (label: string, page: number, disabled: boolean) =>
    new ButtonBuilder().setCustomId(id(page * PICK_PAGE, label)).setLabel(label).setStyle(ButtonStyle.Secondary).setDisabled(disabled);
  return [go("◀ Página anterior", paged.page - 1, paged.page <= 0), go("Próxima página ▶", paged.page + 1, paged.page >= paged.pages - 1)];
}
