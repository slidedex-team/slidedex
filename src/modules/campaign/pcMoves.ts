import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { isMail, MAIL_TEXT } from "../mail/mail.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { moveInPc, PC_EMPTY, type PcSpot, trimSlots } from "../trainers/pcSlots.js";
import { PC_BOX_SIZE, PC_CAPACITY } from "../trainers/storage.js";
import { BOX_MON, keepsPartyData } from "../trainers/TrainerService.js";
import { pcBoxName, pcStorage } from "./service.js";
import type { CampaignState } from "./state.js";

export type PcMoveResult = { ok: true; notice: string } | { error: string };

const PARTY_SIZE = 6;

/** Os golpes que o PC não deixa ir embora de vez (restrictedMoveList em InitCanReleaseMonVars). */
const KEPT_MOVES = ["surf", "dive"];

/** Por que o SOLTAR não abre nem a pergunta: o último que luta na equipe, um ovo ou quem segura uma carta (Task_OnSelectedMon). */
export function releaseBlock(party: readonly OwnedPokemon[], owned: OwnedPokemon): string | undefined {
  if (owned.partySlot !== null && !party.some((member) => member.id !== owned.id && !member.data.isEgg && member.data.hp !== 0)) return "É o seu último Pokémon!";
  if (owned.data.isEgg) return "Você não pode soltar um OVO.";
  if (isMail(owned.data.heldItem)) return "✉️ Retire a CARTA antes.";
  return undefined;
}

/**
 * RELEASE do PC do Bill (Task_ReleaseMon): o Pokémon vai embora de vez, com o item que segura. O único que sabe Surf ou
 * Dive volta (RunCanReleaseMon). Quem chama já está na vez do jogador (withCampaignLock) e salva o estado junto (atomic).
 */
export async function releaseFromPc(container: Container, userId: string, state: CampaignState, pokemonId: number): Promise<{ released: boolean; notice: string } | { error: string }> {
  const { party, layout } = await pcStorage(container, userId, state);
  const stored = [...layout.slots.filter((owned) => owned !== null), ...layout.overflow];
  const owned = [...party, ...stored].find((entry) => entry.id === pokemonId);
  if (!owned) return { error: "Esse Pokémon não está mais no PC." };
  const block = releaseBlock(party, owned);
  if (block) return { error: block };
  const name = "**" + pokemonName(container, owned.data) + "**";
  const knows = (entry: OwnedPokemon, move: string) => entry.data.moves.some((slot) => slot.move === move);
  if (KEPT_MOVES.some((move) => knows(owned, move) && ![...party, ...stored].some((entry) => entry.id !== owned.id && knows(entry, move)))) {
    return { released: false, notice: name + " foi solto. … … … … …! " + name + " voltou! Será que ficou com saudade de você?" };
  }
  if (!(await container.pokemon.release(userId, owned.id))) return { error: "Esse Pokémon não está mais no PC." };
  if (owned.partySlot !== null) {
    await container.pokemon.setPartyOrder(userId, party.filter((member) => member.id !== owned.id).map((member) => member.id));
    container.game.onPartyOrder?.(userId);
  } else state.pcSlots = trimSlots(layout.ids.map((id) => (id === owned.id ? PC_EMPTY : id)));
  return { released: true, notice: "👋 " + name + " foi solto. Tchau, " + name + "!" };
}

/** Quem vem antes e depois no resumo aberto pelo PC: os da equipe ou os da mesma caixa. */
export async function pcNeighbors(container: Container, userId: string, state: CampaignState, pokemonId: number): Promise<number[]> {
  const { party, layout } = await pcStorage(container, userId, state);
  if (party.some((owned) => owned.id === pokemonId)) return party.map((owned) => owned.id);
  const box = Math.floor(layout.slots.findIndex((owned) => owned?.id === pokemonId) / PC_BOX_SIZE);
  return box < 0 ? [] : layout.slots.slice(box * PC_BOX_SIZE, (box + 1) * PC_BOX_SIZE).flatMap((owned) => (owned ? [owned.id] : []));
}

const same = (a: PcSpot, b: PcSpot) => ("party" in a && "party" in b ? a.party === b.party : "box" in a && "box" in b && a.box === b.box && a.slot === b.slot);

/**
 * MOVE POKéMON do PC do Bill (pokemon_storage_system_tasks.c): pega o Pokémon de um lugar e põe em outro; se o outro já
 * tem alguém, os dois trocam de lugar (o SHIFT do jogo). Vale entre vagas e caixas, entre caixa e equipe e dentro da
 * equipe, com as regras do jogo:
 * - a equipe tem até 6 e não fica sem um Pokémon que lute (CountPartyAliveNonEggMonsExcept: nem ovo, nem desmaiado);
 * - quem segura uma carta não vai para a caixa (gText_MailCantBeStored);
 * - entrar ou sair da caixa enche o HP e tira o status (MonToBoxMon / BoxMonToMon).
 * Quem chama já está na vez do jogador (withCampaignLock) e salva o estado depois.
 */
export async function movePc(container: Container, userId: string, state: CampaignState, from: PcSpot, to: PcSpot): Promise<PcMoveResult> {
  const { party, layout } = await pcStorage(container, userId, state);
  const ids = [...layout.ids];
  while (ids.length < PC_CAPACITY) ids.push(PC_EMPTY);
  const at = (spot: PcSpot) => ("party" in spot ? (party[spot.party] ?? null) : (layout.slots[spot.box * PC_BOX_SIZE + spot.slot] ?? null));
  const moving = at(from);
  if (!moving) return { error: "Não há Pokémon nesse lugar." };
  if (same(from, to)) return { error: "Escolha outro lugar para " + pokemonName(container, moving.data) + "." };
  const target = at(to);
  const name = (owned: NonNullable<typeof moving>) => pokemonName(container, owned.data);
  const place = (spot: PcSpot) => ("party" in spot ? "a equipe" : pcBoxName(state, spot.box) + ", vaga " + (spot.slot + 1));
  const swapped = target ? "🔁 " + name(moving) + " e " + name(target) + " trocaram de lugar." : undefined;

  if ("box" in from && "box" in to) {
    state.pcSlots = moveInPc(ids, from.box * PC_BOX_SIZE + from.slot, to.box * PC_BOX_SIZE + to.slot);
    state.pcBox = to.box;
    return { ok: true, notice: swapped ?? "📦 " + name(moving) + " foi para " + place(to) + "." };
  }

  const order = party.map((owned) => owned.id);
  if ("party" in from && "party" in to) {
    if (!target) {
      order.splice(from.party, 1);
      order.push(moving.id);
    } else [order[from.party], order[to.party]] = [order[to.party]!, order[from.party]!];
    await container.pokemon.setPartyOrder(userId, order);
    container.game.onPartyOrder?.(userId);
    return { ok: true, notice: swapped ?? "🔁 " + name(moving) + " foi para o fim da equipe." };
  }

  // entre a caixa e a equipe: quem vai para a caixa (e não pode levar carta) e como a equipe fica
  const boxSpot = "box" in from ? from : (to as { box: number; slot: number });
  const slot = boxSpot.box * PC_BOX_SIZE + boxSpot.slot;
  const toBox = "box" in from ? target : moving;
  const toParty = "box" in from ? moving : target;
  if (toBox && isMail(toBox.data.heldItem)) return { error: "✉️ " + MAIL_TEXT.cantStore };
  if (toBox && toParty) order[order.indexOf(toBox.id)] = toParty.id;
  else if (toBox) order.splice(order.indexOf(toBox.id), 1);
  else if (order.length >= PARTY_SIZE) return { error: "Sua equipe já tem 6 Pokémon." };
  else order.push(toParty!.id);
  const after = order.map((id) => (id === toParty?.id ? toParty : party.find((owned) => owned.id === id)!));
  if (!after.some((owned) => !owned.data.isEgg && (owned.id === toParty?.id || owned.data.hp !== 0))) return { error: "Você não pode ficar sem nenhum Pokémon que lute na equipe." };
  ids[slot] = toBox?.id ?? PC_EMPTY;
  for (const owned of [toBox, toParty]) if (owned && keepsPartyData(owned.data)) await container.pokemon.update(owned.id, BOX_MON);
  await container.pokemon.setPartyOrder(userId, order);
  container.game.onPartyOrder?.(userId);
  state.pcSlots = trimSlots(ids);
  state.pcBox = boxSpot.box;
  if (swapped) return { ok: true, notice: swapped };
  return { ok: true, notice: toBox ? "📥 " + name(toBox) + " foi guardado em " + place(boxSpot) + "." : "📤 " + name(toParty!) + " entrou na equipe." };
}
