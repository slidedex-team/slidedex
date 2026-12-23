import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { inRegion } from "../../db/saves.js";
import { REGIONS, versionGroupOf, type RegionId } from "../../domain/games.js";
import { defaultForm } from "../../domain/pokemon/create.js";
import { SPECIES_DEOXYS } from "../../domain/pokemon/types.js";
import { pcBoxName, pcStorage } from "../campaign/service.js";
import type { CampaignState } from "../campaign/state.js";
import { isMail } from "../mail/mail.js";
import { KANTO_DEX_COUNT } from "../pokedex/dex.js";
import { stampOriginalTrainer } from "../pokemon/originalTrainer.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { canPlay, holding } from "../region/switch.js";
import { pcRef, trimSlots } from "../trainers/pcSlots.js";
import { PC_BOX_SIZE, PC_CAPACITY } from "../trainers/storage.js";
import { boxMonToMon } from "../trainers/TrainerService.js";

/**
 * A Pokémon Box: um Pokémon vai de um save para o outro da mesma pessoa (de Kanto para Hoenn ou de Hoenn para Kanto),
 * sempre para o PC de lá, com o treinador original, o item e as fitas dele.
 */

/** O save para onde ele iria: a região, o jogo dela e se o PC está cheio. */
export interface TransferTarget {
  region: RegionId;
  state: CampaignState;
  full: boolean;
}

export const otherRegion = (region: RegionId): RegionId => (region === "kanto" ? "hoenn" : "kanto");

export const pcFull = (layout: { slots: readonly unknown[]; overflow: readonly unknown[] }): boolean => layout.slots.filter(Boolean).length + layout.overflow.length >= PC_CAPACITY;

/**
 * Por que ele não pode ir. Como no Trade Center (CanTradeSelectedMon): quem está fora da Pokédex da região, ou é um Ovo,
 * só entra num save com a National Dex, e a equipe não fica sem ninguém que lute; a carta não vai (gText_MailCantBeStored).
 */
export function transferBlock(container: Pick<Container, "gameData">, owned: OwnedPokemon, party: readonly OwnedPokemon[], from: CampaignState, to: TransferTarget): string | undefined {
  const { data } = owned;
  const place = REGIONS[to.region].label;
  const { frontier } = from;
  if ((frontier?.team || frontier?.resting) && frontier.selected.includes(owned.id)) return "Ele está num desafio do Battle Frontier. Termine o desafio antes.";
  if (isMail(data.heldItem)) return "Ele segura uma carta. Retire a carta antes.";
  if (owned.partySlot !== null && !party.some((member) => member.id !== owned.id && !member.data.isEgg && member.data.hp !== 0)) return "Sem ele, não sobra nenhum Pokémon que aguente batalhar na equipe.";
  if (!to.state.flags.includes("FLAG_SYS_NATIONAL_DEX")) {
    if (data.isEgg) return "Um Ovo só entra em " + place + " quando o seu save de lá tiver a National Dex.";
    const local = to.region === "kanto" ? data.species <= KANTO_DEX_COUNT : Boolean(container.gameData.species(data.species)?.pokedex.hoenn);
    if (!local) return "Ele não está na Pokédex de " + place + ": só entra quando o seu save de lá tiver a National Dex.";
  }
  if (to.full) return "O PC de " + place + " está cheio.";
  return undefined;
}

export interface TransferRequest {
  /** De qual save ele sai. */
  de: RegionId;
  /** Qual Pokémon (pcRef) e a versão do PC que a pessoa viu (pcVersion). */
  ref: string;
  versao: string;
}

/** Leva o Pokémon para o outro save. Quem chama já está na vez do jogador (withCampaignLock, a mesma para os dois saves). */
export async function transferPokemon(container: Container, userId: string, ownerName: string, request: TransferRequest): Promise<{ aviso: string } | { recusa: string }> {
  if (!container.saves || !(await canPlay(container, userId, "hoenn"))) return { recusa: "A transferência ainda não abriu." };
  const from = request.de;
  const to = otherRegion(from);
  for (const region of [from, to]) {
    const held = await inRegion(region, () => holding(container, userId));
    if (held) return { recusa: "Você está no meio de " + held + " em " + REGIONS[region].label + ". Termine antes de levar um Pokémon." };
  }
  return atomic(container, async () => {
    const open = (region: RegionId) =>
      inRegion(region, async () => {
        const [row, trainer] = await Promise.all([container.campaigns.get(userId), container.trainers.find(userId)]);
        return row && trainer ? { state: row.state, trainer, ...(await pcStorage(container, userId, row.state)) } : undefined;
      });
    const source = await open(from);
    const target = await open(to);
    if (!source || !target) return { recusa: "Você ainda não começou o jogo em " + REGIONS[source ? to : from].label + "." };
    if (source.version !== request.versao) return { recusa: "O seu PC de " + REGIONS[from].label + " mudou depois que a página abriu. Confira e escolha de novo." };
    const matches = [...source.party, ...source.layout.slots.filter((owned) => owned !== null), ...source.layout.overflow].filter((owned) => pcRef(owned.ownerId, owned.id) === request.ref);
    const owned = matches[0];
    if (!owned || matches.length > 1) return { recusa: "Esse Pokémon não está mais no seu PC de " + REGIONS[from].label + "." };
    const block = transferBlock(container, owned, source.party, source.state, { region: to, state: target.state, full: pcFull(target.layout) });
    if (block) return { recusa: block };

    // o treinador original viaja com ele, e a caixa enche o HP e tira o status (MonToBoxMon)
    const { trainer } = source;
    const stamped = stampOriginalTrainer(boxMonToMon(owned.data), { name: ownerName, gender: trainer.gender === "female" ? "female" : "male", otId: container.game.otId(trainer) });
    const species = container.gameData.species(owned.data.species)!;
    // a forma do Deoxys é a do jogo em que ele está
    const data = owned.data.species === SPECIES_DEOXYS ? { ...stamped, form: defaultForm(species, versionGroupOf(to)) } : stamped;
    const index = await inRegion(to, () => container.trainers.reserveIndex(userId));
    if (!(await container.pokemon.changeSave(owned, userId + "." + from, userId + "." + to, index, data))) throw new Error("O Pokémon " + owned.id + " mudou de lugar no meio da transferência.");

    await inRegion(from, async () => {
      if (owned.partySlot !== null) {
        await container.pokemon.setPartyOrder(userId, source.party.filter((member) => member.id !== owned.id).map((member) => member.id));
        container.game.onPartyOrder?.(userId);
      } else source.state.pcSlots = trimSlots(source.layout.ids.map((id) => (id === owned.id ? 0 : id)));
      if (trainer.selectedPokemonId === owned.id) await container.trainers.select(userId, null);
      await container.campaigns.save(userId, source.state);
    });
    const slot = await inRegion(to, async () => {
      if (!data.isEgg) await container.pokedex?.markCaught(userId, [{ species: data.species, personality: data.personality }]);
      const { layout } = await pcStorage(container, userId, target.state);
      await container.campaigns.save(userId, target.state);
      return layout.slots.findIndex((entry) => entry?.id === owned.id);
    });
    return { aviso: (data.isEgg ? "O Ovo" : pokemonName(container, data)) + " foi para " + REGIONS[to].label + ": está na " + pcBoxName(target.state, Math.floor(slot / PC_BOX_SIZE)) + "." };
  });
}
