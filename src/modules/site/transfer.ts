import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { discordId, inRegion } from "../../db/saves.js";
import { REGIONS, versionGroupOf, type RegionId } from "../../domain/games.js";
import { defaultForm } from "../../domain/pokemon/create.js";
import { SPECIES_DEOXYS } from "../../domain/pokemon/types.js";
import { pcBoxName, pcStorage } from "../campaign/service.js";
import type { CampaignState } from "../campaign/state.js";
import { isMail } from "../mail/mail.js";
import { stampOriginalTrainer } from "../pokemon/originalTrainer.js";
import { pokemonName } from "../pokemon/presentPokemon.js";
import { canPlay, holding } from "../region/switch.js";
import { PC_EMPTY, pcRef, trimSlots, type PcSpot } from "../trainers/pcSlots.js";
import { PC_BOX_SIZE, PC_CAPACITY } from "../trainers/storage.js";
import { PARTY_SIZE } from "../trainers/TrainerService.js";

/**
 * A Pokémon Box: a pessoa arrasta um Pokémon para qualquer lugar, numa caixa ou na equipe, no mesmo save ou no da outra
 * região. Se o lugar já tem alguém, os dois trocam. Qualquer espécie vai para qualquer save, sem a National Dex, com o
 * treinador original, o item e as fitas. O HP, o status e os PP ficam como estavam (a Box não cura), porque ela abre em
 * qualquer lugar do jogo, sem um Centro Pokémon por perto.
 */

/** Um lugar da Box: uma vaga de uma caixa ou da equipe de um dos saves. */
export type BoxPlace = { save: RegionId } & PcSpot;

export interface BoxMove {
  /** Qual Pokémon (pcRef) e de que save ele sai. */
  ref: string;
  de: RegionId;
  para: BoxPlace;
  /** Quem a pessoa viu no lugar de destino (vazio: a vaga estava livre); se mudou, nada acontece. */
  alvo?: string;
}

/** O nome curto do Pokémon nas escritas do site: o mesmo nos dois saves. */
export const boxRef = (owned: Pick<OwnedPokemon, "ownerId" | "id">): string => pcRef(discordId(owned.ownerId), owned.id);

/** As salas da Elite Four e os andares da Trainer Tower e da Trainer Hill: lá dentro o jogo não deixa mexer na equipe. */
const NO_PC = /^MAP_(POKEMON_LEAGUE_|EVER_GRANDE_CITY_(SIDNEYS|PHOEBES|GLACIAS|DRAKES|CHAMPIONS)_ROOM|EVER_GRANDE_CITY_HALL\d|TRAINER_TOWER_\dF|TRAINER_HILL_(\dF|ROOF))/;

const inFrontier = (state: CampaignState): boolean => Boolean(state.frontier?.team || state.frontier?.resting);

/** Por que ele não sai do lugar: está inscrito num desafio do Battle Frontier. */
export function stuckMon(state: CampaignState, owned: OwnedPokemon): string | undefined {
  return inFrontier(state) && state.frontier!.selected.includes(owned.id) ? "Ele está num desafio do Battle Frontier. Termine o desafio antes." : undefined;
}

/** Por que a equipe deste save não muda agora. As caixas mudam a qualquer momento. Roda dentro do save (inRegion). */
export async function lockedParty(container: Container, userId: string, region: RegionId, state: CampaignState): Promise<string | undefined> {
  const place = REGIONS[region].label;
  const held = await holding(container, userId);
  if (held) return "Você está no meio de " + held + " em " + place + ". Termine antes de mexer na equipe.";
  if (inFrontier(state) || NO_PC.test(state.map)) return "Você está no meio de um desafio em " + place + ". Termine antes de mexer na equipe.";
  return undefined;
}

type Region = { state: CampaignState; name: string; party: OwnedPokemon[]; order: number[]; ids: number[]; stored: Map<number, OwnedPokemon>; trainer: NonNullable<Awaited<ReturnType<Container["trainers"]["find"]>>> };

/** Move o Pokémon. Quem chama já está na vez do jogador (withCampaignLock, a mesma para os dois saves). */
export async function moveInBox(container: Container, userId: string, ownerName: string | undefined, move: BoxMove): Promise<{ aviso: string } | { recusa: string }> {
  const { de, para } = move;
  const crossing = de !== para.save;
  if (crossing && (!container.saves || !(await canPlay(container, userId, "hoenn")))) return { recusa: "A transferência entre Kanto e Hoenn ainda não abriu." };
  return atomic(container, async () => {
    const open = (region: RegionId) =>
      inRegion(region, async (): Promise<Region | undefined> => {
        const [row, trainer] = await Promise.all([container.campaigns.get(userId), container.trainers.find(userId)]);
        if (!row || !trainer) return undefined;
        const { party, layout } = await pcStorage(container, userId, row.state);
        const stored = [...party, ...layout.slots.filter((owned) => owned !== null), ...layout.overflow];
        const ids = [...layout.ids, ...new Array<number>(PC_CAPACITY - layout.ids.length).fill(PC_EMPTY)];
        return { state: row.state, name: REGIONS[region].label, party, order: party.map((owned) => owned.id), ids, stored: new Map(stored.map((owned) => [owned.id, owned])), trainer };
      });
    const source = await open(de);
    const target = crossing ? await open(para.save) : source;
    if (!source || !target) return { recusa: "Você ainda não começou o jogo em " + REGIONS[source ? para.save : de].label + "." };

    const found = [...source.stored.values()].filter((owned) => boxRef(owned) === move.ref);
    const moving = found[0];
    if (!moving || found.length > 1) return { recusa: "Esse Pokémon não está mais no seu save de " + source.name + "." };
    const slot = "box" in para ? para.box * PC_BOX_SIZE + para.slot : -1;
    const there = target.stored.get(slot >= 0 ? target.ids[slot]! : (target.order[(para as { party: number }).party] ?? PC_EMPTY));
    if ((there ? boxRef(there) : "") !== (move.alvo ?? "")) return { recusa: "O seu PC de " + target.name + " mudou no jogo. Confira e tente de novo." };
    if (there?.id === moving.id) return { recusa: "Ele já está nesse lugar." };

    // de onde ele sai: a posição na equipe, a vaga, ou nenhuma das duas (quem estava sem vaga)
    const fromParty = source.order.indexOf(moving.id);
    const fromSlot = source.ids.indexOf(moving.id);
    const name = (owned: OwnedPokemon) => (owned.data.isEgg ? "O Ovo" : pokemonName(container, owned.data));
    for (const [region, owned] of [[source, moving], [target, there]] as const) {
      const stuck = owned && stuckMon(region.state, owned);
      if (stuck) return { recusa: stuck };
    }
    if (there && fromParty < 0 && fromSlot < 0) return { recusa: "Escolha uma vaga livre: ele ainda não tem vaga no PC." };
    for (const [owned, toBox] of [[moving, slot >= 0], [there, fromParty < 0]] as const)
      if (owned && isMail(owned.data.heldItem) && (toBox || crossing)) return { recusa: name(owned) + " segura uma carta. Retire a carta antes." };
    const touched = new Map<RegionId, Region>();
    if (fromParty >= 0) touched.set(de, source);
    if (slot < 0) touched.set(para.save, target);
    for (const [region, { state }] of touched) {
      const locked = await inRegion(region, () => lockedParty(container, userId, region, state));
      if (locked) return { recusa: locked };
    }

    const seat = there ? target.order.indexOf(there.id) : -1;
    if (fromParty >= 0) source.order.splice(fromParty, 1, ...(there ? [there.id] : []));
    else if (fromSlot >= 0) source.ids[fromSlot] = there?.id ?? PC_EMPTY;
    if (slot >= 0) target.ids[slot] = moving.id;
    else if (seat >= 0) target.order[seat] = moving.id;
    else target.order.push(moving.id);
    const fights = (region: Region) => region.order.some((id) => [source, target].some(({ stored }) => ((owned) => owned && !owned.data.isEgg && owned.data.hp !== 0)(stored.get(id))));
    for (const region of touched.values()) {
      if (region.order.length > PARTY_SIZE) return { recusa: "A sua equipe de " + region.name + " já tem 6 Pokémon." };
      if (!fights(region)) return { recusa: "A equipe de " + region.name + " não pode ficar sem nenhum Pokémon que lute." };
    }

    // o treinador original viaja com ele, e a forma do Deoxys é a do jogo em que ele está
    const cross = async (owned: OwnedPokemon, region: Region, from: RegionId, to: RegionId) => {
      if (!ownerName) throw new Error("Sem o nome do jogador, o treinador original iria errado.");
      const { trainer } = region;
      const stamped = stampOriginalTrainer(owned.data, { name: ownerName, gender: trainer.gender === "female" ? "female" : "male", otId: container.game.otId(trainer) });
      const data = stamped.species === SPECIES_DEOXYS ? { ...stamped, form: defaultForm(container.gameData.species(stamped.species)!, versionGroupOf(to), (target === region ? source : target).state.edition) } : stamped;
      const index = await inRegion(to, () => container.trainers.reserveIndex(userId));
      if (!(await container.pokemon.changeSave(owned, userId + "." + from, userId + "." + to, index, data))) throw new Error("O Pokémon " + owned.id + " mudou de lugar no meio da transferência.");
      if (trainer.selectedPokemonId === owned.id) await inRegion(from, () => container.trainers.select(userId, null));
      if (!data.isEgg) await inRegion(to, async () => container.pokedex?.markCaught(userId, [{ species: data.species, personality: data.personality }]));
    };
    if (crossing) {
      if (!ownerName) return { recusa: "O bot não conseguiu falar com o Discord agora. Tente de novo em instantes." };
      await cross(moving, source, de, para.save);
      if (there) await cross(there, target, para.save, de);
    }
    for (const [region, { order }] of touched)
      await inRegion(region, async () => {
        await container.pokemon.setPartyOrder(userId, order);
        container.game.onPartyOrder?.(userId);
      });
    for (const [region, { state, ids }] of new Map([[de, source], [para.save, target]] as const))
      await inRegion(region, async () => {
        state.pcSlots = trimSlots(ids);
        await container.campaigns.save(userId, state);
      });
    if (there) return { aviso: name(moving) + " e " + name(there) + " trocaram de lugar." };
    const box = "box" in para ? para.box : -1;
    const where = box < 0 ? "equipe" : (target.state.pcBoxes?.[box]?.name ? "caixa " : "") + pcBoxName(target.state, box);
    return { aviso: name(moving) + " foi para a " + where + (crossing ? " de " + target.name : "") + "." };
  });
}
