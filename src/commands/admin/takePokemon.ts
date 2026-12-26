import type { Container } from "../../core/container.js";
import { atomic } from "../../db/atomic.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import type { PokemonInstance } from "../../domain/pokemon/types.js";
import { withCampaignLock } from "../../modules/campaign/lock.js";
import { daycareIds } from "../../modules/campaign/state.js";
import { isMail } from "../../modules/mail/mail.js";
import { holding } from "../../modules/region/switch.js";
import { regionOf, saveIn } from "../../db/saves.js";

type Result = { ok: boolean; text: string };

/** Um Pokémon que o dono do bot tirou de alguém: fica guardado para poder devolver. */
interface Taken {
  save: string;
  index: number;
  data: PokemonInstance;
  guildId: string | null;
  by: string;
  at: number;
}

const PAGE = 20;
const FOREVER = 100 * 365 * 86_400_000;
const nameOf = (container: Container, data: PokemonInstance) => container.emojis.pokemon(data.species) + " **" + (data.isEgg ? "Ovo" : (container.gameData.species(data.species)?.displayName ?? "?")) + "** Nv. " + data.level + (data.shiny ? " ✨" : "");
/** Os que os donos tiraram do save ativo da pessoa, do mais novo para o mais antigo. */
export const takenFrom = async (container: Container, userId: string) => ((await container.rooms?.list<Taken & { id: number }>("pokemon-tirado")) ?? []).filter((entry) => entry.save === saveIn(userId, regionOf(userId))).sort((a, b) => b.at - a.at);

/** .adm pokemon ver: os Pokémon da pessoa, com o número que o tirar usa. */
export async function listPokemon(container: Container, userId: string, page: number, prefix: string): Promise<Result> {
  const who = "<@" + userId + ">";
  const at = Math.max(1, Math.trunc(page) || 1);
  const { items, total } = await container.pokemon.page(userId, at - 1, PAGE);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  if (at > pages) return { ok: false, text: who + " só tem " + pages + (pages === 1 ? " página." : " páginas.") };
  const line = (owned: OwnedPokemon) => "`" + owned.index + "` " + nameOf(container, owned.data) + (owned.partySlot !== null ? " · equipe" : "") + " · desde <t:" + Math.floor(owned.caughtAt.getTime() / 1000) + ":d>";
  const taken = await takenFrom(container, userId);
  return {
    ok: true,
    text: [
      "### 📋 Pokémon de " + who + " (" + total + ")",
      ...items.map(line),
      ...(taken.length ? ["**Tirados (dá para devolver):** " + taken.slice(0, 10).map((entry) => "`" + entry.index + "` " + nameOf(container, entry.data)).join(", ")] : []),
      "-# Página " + at + " de " + pages + ". Para tirar um: `" + prefix + "adm pokemon tirar <id> <número>`.",
    ].join("\n"),
  };
}

/** .adm pokemon tirar: sai do jogo e fica guardado. A pessoa nunca fica sem ninguém que lute. */
export async function takePokemon(container: Container, userId: string, index: number, by: string, prefix: string, now = Date.now()): Promise<Result> {
  const who = "<@" + userId + ">";
  const { rooms } = container;
  if (!rooms) return { ok: false, text: "Este bot está sem banco para guardar o Pokémon." };
  return withCampaignLock(userId, async () => {
    const owned = Number.isInteger(index) ? await container.pokemon.findByIndex(userId, index) : undefined;
    if (!owned) return { ok: false, text: who + " não tem esse Pokémon. Veja o número com `" + prefix + "adm pokemon ver <id>`." };
    const held = await holding(container, userId);
    if (held) return { ok: false, text: who + " está no meio de " + held + ". Espere acabar ou use `" + prefix + "adm soltar <id>` antes." };
    if (daycareIds((await container.campaigns.get(userId))?.state).includes(owned.id)) return { ok: false, text: "Esse Pokémon está na Day-Care. Ele precisa sair de lá antes." };
    if (isMail(owned.data.heldItem)) return { ok: false, text: "Esse Pokémon segura uma carta. Ela precisa sair antes." };
    const party = await container.pokemon.party(userId);
    if (owned.partySlot !== null && !party.some((member) => member.id !== owned.id && !member.data.isEgg && member.data.hp !== 0)) return { ok: false, text: "É o único da equipe que consegue lutar. Dê outro antes, com `" + prefix + "adm pokemon dar`." };
    const taken: Taken & { id: number } = { id: owned.id, save: saveIn(userId, regionOf(userId)), index: owned.index, data: owned.data, guildId: owned.guildId, by, at: now };
    await atomic(container, async () => {
      if (!(await container.pokemon.release(userId, owned.id))) throw new Error("O Pokémon " + owned.id + " mudou de dono no meio");
      await rooms.save("pokemon-tirado", String(owned.id), taken, now + FOREVER);
      if (owned.partySlot !== null) await container.pokemon.setPartyOrder(userId, party.filter((member) => member.id !== owned.id).map((member) => member.id));
      if ((await container.trainers.find(userId))?.selectedPokemonId === owned.id) await container.trainers.select(userId, null);
    });
    container.game.onPartyOrder?.(userId);
    return { ok: true, text: "📦 Tirei " + nameOf(container, owned.data) + " de " + who + ". Ele está guardado: `" + prefix + "adm pokemon devolver " + userId + " " + owned.index + "` devolve." };
  });
}

/** .adm pokemon devolver: volta como era (com um número novo), para a equipe ou o PC. */
export async function givePokemonBack(container: Container, userId: string, index: number, prefix: string): Promise<Result> {
  const who = "<@" + userId + ">";
  return withCampaignLock(userId, async () => {
    const entry = (await takenFrom(container, userId)).find((taken) => taken.index === index);
    if (!entry) return { ok: false, text: "Não tirei esse Pokémon de " + who + ". Veja os números com `" + prefix + "adm pokemon ver <id>`." };
    if (!(await container.game.roomFor(userId))) return { ok: false, text: "A equipe e as 14 caixas do PC de " + who + " estão cheias." };
    const { location } = await atomic(container, async () => {
      await container.rooms!.delete("pokemon-tirado", String(entry.id));
      return container.game.addPokemon(userId, entry.data, entry.guildId);
    });
    container.game.onPartyOrder?.(userId);
    return { ok: true, text: "✅ " + nameOf(container, entry.data) + " voltou para " + who + (location === "pc" ? " (está no PC)." : " (está na equipe).") };
  });
}
