import { ActionRowBuilder, ButtonBuilder, ButtonStyle, type MessageActionRowComponentBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import { customId } from "../../core/interactions/types.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { renderSequenceOffThread } from "../battle-anim/pool.js";
import { battleRenderVersionGroup } from "../battle-render/index.js";
import { gifEnding, playbackStartDelay } from "../battle/turnAnimation.js";
import { scheduleSwap } from "../ui/stillSwaps.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import type { V2Payload } from "../ui/v2.js";

/**
 * Tela de evolução como GIF (src/modules/battle-anim/evolution.ts) e o mesmo esquema do turno de batalha: o card
 * aparece com o GIF, quando ele acaba a mensagem vira a imagem parada do último quadro com o botão de rever.
 */
export interface EvolutionClip {
  gif: Buffer;
  png: Buffer;
  durationMs: number;
}

export async function renderEvolutionClip(container: Container, before: PokemonInstance, after: PokemonInstance): Promise<EvolutionClip | undefined> {
  const name = pokemonName(container, before).toUpperCase();
  const target = (container.gameData.species(after.species)?.displayName ?? String(after.species)).toUpperCase();
  try {
    const gif = await renderSequenceOffThread(
      [
        {
          kind: "evolution",
          versionGroup: battleRenderVersionGroup(before.versionGroup),
          from: { species: before.species, form: before.form, shiny: before.shiny, gender: before.gender },
          to: { species: after.species, form: after.form, shiny: after.shiny, gender: after.gender },
          messages: { start: "O quê?\n" + name + " está evoluindo!", end: "Parabéns! Seu " + name + "\nevoluiu para " + target + "!" },
          seed: before.personality,
        },
      ],
      { scale: 3, loop: 1 },
    );
    const ending = await gifEnding(gif);
    return { gif, png: ending.png, durationMs: ending.durationMs };
  } catch (error) {
    container.logger?.warn("Falha ao animar a evolução", error);
    return undefined;
  }
}

interface EvolutionReplay {
  /** quem muda o card (versão): o jogador no fluxo do item, a sessão na troca */
  key: string;
  /** quem pode apertar "Rever" */
  users: string[];
  animated: V2Payload;
  still: V2Payload;
  durationMs: number;
  bytes: number;
  version: number;
}

const MAX_REPLAYS = 200;
const replays = new Map<string, EvolutionReplay>();
const versions = new Map<string, number>();
let nextReplay = 1;

/** Cada card novo do fluxo (chave) muda a versão: a troca agendada de um card antigo não acontece. */
export function bumpEvolutionCard(key: string): number {
  const version = (versions.get(key) ?? 0) + 1;
  versions.set(key, version);
  return version;
}

export function replayButton(replayId: string, label = "Rever a evolução"): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId(customId("evorep", replayId)).setLabel(label).setStyle(ButtonStyle.Secondary).setEmoji("▶️"));
}

/** Novo id de replay (o botão do card parado precisa dele antes de o replay ser guardado). */
export function newReplayId(): string {
  return String(nextReplay++);
}

export function storeEvolutionReplay(replayId: string, replay: Omit<EvolutionReplay, "version">): void {
  replays.set(replayId, { ...replay, version: versions.get(replay.key) ?? 0 });
  while (replays.size > MAX_REPLAYS) replays.delete(replays.keys().next().value!);
}

export function evolutionReplay(replayId: string): EvolutionReplay | undefined {
  return replays.get(replayId);
}

/**
 * Depois de mostrar o card com o GIF: quando a animação acaba, edita para a imagem parada com o botão de rever. Se o
 * jogador já mudou o card (escolheu um golpe, por exemplo), a troca não acontece.
 */
export function scheduleEvolutionStill(replayId: string, payload: V2Payload, edit: (still: V2Payload & { attachments: never[] }) => Promise<unknown>): void {
  const replay = replays.get(replayId);
  if (!replay || replay.animated !== payload) return;
  scheduleSwap(async () => {
    if (replays.get(replayId) !== replay || (versions.get(replay.key) ?? 0) !== replay.version) return;
    await edit({ ...replay.still, attachments: [] }).catch(() => undefined);
  }, replay.durationMs + playbackStartDelay(replay.bytes));
}

/** Replay cujo card animado é este payload (para agendar a troca sem precisar do id). */
export function replayIdOf(payload: V2Payload): string | undefined {
  for (const [id, replay] of replays) if (replay.animated === payload) return id;
  return undefined;
}
