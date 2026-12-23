import type { Container } from "../../core/container.js";
import { gameOf } from "../../db/saves.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { decidePendingMove, learnMoves } from "../../domain/evolution/index.js";
import { MAX_MON_MOVES } from "../../domain/pokemon/types.js";

export type TutorCheck = "ok" | "cannot" | "knows";

/** CanMonLearnTutorMove (party_menu.c): o tutor só ensina quem tem o golpe na lista de tutor da espécie. */
export function tutorCheck(container: Container, owned: OwnedPokemon, move: string): TutorCheck {
  if (owned.data.isEgg) return "cannot";
  if (owned.data.moves.some((slot) => slot.move === move)) return "knows";
  const species = container.gameData.species(owned.data.species);
  const learnset = species ? container.gameData.learnset(species.name, gameOf(owned.ownerId)) : undefined;
  return learnset?.tutor.includes(move) ? "ok" : "cannot";
}

/** GetMoveRelearnerMoves: golpes de nível até o nível atual que ele não sabe, sem repetir, na ordem do learnset. */
export function relearnableMoves(container: Container, owned: OwnedPokemon): string[] {
  if (owned.data.isEgg) return [];
  const species = container.gameData.species(owned.data.species);
  const learnset = species ? container.gameData.learnset(species.name, gameOf(owned.ownerId)) : undefined;
  const known = new Set(owned.data.moves.map((slot) => slot.move));
  const moves: string[] = [];
  for (const entry of learnset?.levelUp ?? []) {
    if (entry.level > owned.data.level || known.has(entry.move) || moves.includes(entry.move)) continue;
    moves.push(entry.move);
  }
  return moves;
}

export function needsForget(owned: OwnedPokemon): boolean {
  return owned.data.moves.length >= MAX_MON_MOVES;
}

/** Ensina o golpe numa vaga livre ou no lugar de `forgetSlot`; devolve o golpe esquecido (ou null). */
export async function teachTutorMove(container: Container, owned: OwnedPokemon, move: string, forgetSlot: number | null): Promise<{ ok: true; forgotten: string | null } | { ok: false; reason: "hm-move" | "invalid-slot" }> {
  if (forgetSlot === null) {
    const result = learnMoves(container.gameData, owned.data, [move]);
    if (!result.learned.includes(move)) return { ok: false, reason: "invalid-slot" };
    await container.pokemon.update(owned.id, result.pokemon);
    return { ok: true, forgotten: null };
  }
  const decision = decidePendingMove(container.gameData, owned.data, [move], forgetSlot);
  if (!decision.ok) return { ok: false, reason: decision.reason === "hm-move" ? "hm-move" : "invalid-slot" };
  await container.pokemon.update(owned.id, decision.pokemon);
  return { ok: true, forgotten: decision.forgotten };
}
