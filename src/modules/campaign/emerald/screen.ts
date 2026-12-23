import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { customId } from "../../../core/interactions/types.js";
import type { Row } from "../../ui/picker.js";
import type { Session } from "../service.js";
import type { ScriptPause } from "../state.js";
import type { BlenderNpc } from "../../minigames/berryBlender.js";

/** As telas dos sistemas de Hoenn (Berries, Pokéblocks, Contest): cada pausa do script com a tela e os cliques no arquivo dela. */

export interface EmeraldView {
  text?: string;
  image?: { png: Buffer; name: string; description: string };
  /** A imagem é um GIF que toca uma vez: quando acaba, a tela troca para esta. */
  still?: { png: Buffer; text: string; delayMs: number; /** Quando ela também é um GIF (o que não para). */ name?: string };
  rows: Row[];
}

/** O que o clique fez: a tela seguinte já sai do que mudou na pausa; `modal` abre uma janela em vez de redesenhar. */
export interface EmeraldAnswer {
  notice?: string;
  modal?: ModalBuilder;
  /** O Berry Blender com os NPCs: a sala do minijogo abre logo abaixo da tela. */
  blender?: { berry: string; npcs: BlenderNpc[] };
}

export interface EmeraldScreen<K extends ScriptPause["kind"]> {
  view(session: Session, pause: Extract<ScriptPause, { kind: K }>): Promise<EmeraldView>;
  /** args: o que veio no botão; values: o que foi escolhido no select ou escrito na janela. */
  act(session: Session, pause: Extract<ScriptPause, { kind: K }>, args: string[], values: string[]): Promise<EmeraldAnswer | void>;
}

/** O customId de um clique destas telas ("jg:<jogador>:em:..."); o da janela troca "em" por "emw". */
export const screenId = (session: Pick<Session, "userId">, ...args: (string | number)[]): string => customId("jg", session.userId, "em", ...args);

export function press(session: Pick<Session, "userId">, label: string, args: (string | number)[], style = ButtonStyle.Secondary, disabled = false): ButtonBuilder {
  return new ButtonBuilder().setCustomId(screenId(session, ...args)).setLabel(label.slice(0, 80)).setStyle(style).setDisabled(disabled);
}

const WORD_MAX = 12;

export function wordsModal(session: Pick<Session, "userId">, title: string, labels: readonly (string | { label: string; length: number })[], { values = [], required = labels.length }: { values?: readonly string[]; required?: number } = {}): ModalBuilder {
  const modal = new ModalBuilder().setCustomId(customId("jg", session.userId, "emw", labels.length)).setTitle(title);
  labels.forEach((field, index) => {
    const { label, length } = typeof field === "string" ? { label: field, length: WORD_MAX } : field;
    const input = new TextInputBuilder().setCustomId("w" + index).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(length).setRequired(index < required);
    // o Discord recusa a janela com um texto maior que o limite dela
    if (values[index] && values[index].length <= length) input.setValue(values[index]);
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  });
  return modal;
}
