import { ContainerBuilder, FileBuilder } from "discord.js";
import type { Container } from "../../core/container.js";
import type { OwnedPokemon } from "../../db/repositories/PokemonRepository.js";
import { exportPersonality, toPk3 } from "../../domain/pokemon/pk3.js";
import { trainerGender } from "../registration/flow.js";
import { attachment, COLORS, text, v2, type V2Payload } from "../ui/v2.js";
import { metLocationNumber } from "./metLocation.js";
import { originalTrainer } from "./originalTrainer.js";
import { pokemonName } from "./presentPokemon.js";

/** global.h: VERSION_RUBY, VERSION_EMERALD e VERSION_FIRE_RED. */
const GAMES: Record<string, number> = { "ruby-sapphire": 2, emerald: 3, "firered-leafgreen": 4 };

/** O botão do resumo e o select do .exportar: pk3:<userId>:<pokemonId|pick>. */
export const EXPORT_BUTTON = "pk3";

export interface Pk3File {
  name: string;
  body: Buffer;
  /** Ele brilha (ou nasceu) por fora da personalidade: o arquivo leva outra, com tudo igual. */
  changed: boolean;
}

/** O arquivo .pk3 de um Pokémon, com os números do jogo no lugar dos nomes do bot. O Pokémon continua no bot. */
export async function pk3File(container: Container, owned: OwnedPokemon, ownerName: string): Promise<Pk3File> {
  const { data } = owned;
  const { gameData } = container;
  const species = gameData.species(data.species);
  if (!species) throw new Error("Espécie #" + data.species + " não existe nos dados da Gen 3.");
  const trainer = await container.trainers.find(owned.ownerId);
  const owner = originalTrainer(data, { name: ownerName, gender: trainerGender(trainer?.gender ?? "male"), ...(trainer ? { otId: container.game.otId(trainer) } : {}) });
  const { personality, changed } = exportPersonality(data, species);
  const body = toPk3(
    data,
    species,
    {
      species: species.gen3Index,
      heldItem: (data.heldItem && gameData.item(data.heldItem)?.id) || 0,
      moves: data.moves.map((slot) => gameData.move(slot.move)?.id ?? 0),
      ball: gameData.item(data.ball)?.id ?? 4,
      metLocation: metLocationNumber(data.metLocation, data.versionGroup),
      game: GAMES[data.versionGroup] ?? GAMES["firered-leafgreen"]!,
    },
    owner,
    personality,
  );
  const name = [String(species.dex).padStart(3, "0"), data.isEgg ? "ovo" : species.name, ...(data.isEgg ? [] : ["nv" + data.level]), String(owned.index)].join("-") + ".pk3";
  return { name, body, changed };
}

/** A mensagem com os arquivos (um ou a equipe inteira), para baixar. */
export async function pk3Card(container: Container, list: readonly OwnedPokemon[], ownerName: string): Promise<V2Payload> {
  const made = await Promise.all(list.map(async (owned) => ({ owned, file: await pk3File(container, owned, ownerName) })));
  const files = made.map(({ file }) => attachment(file.body, file.name));
  const names = made.map(({ owned }) => container.emojis.pokemon(owned.data.species) + " **" + (owned.data.isEgg ? "Ovo" : pokemonName(container, owned.data)) + "**" + (owned.data.isEgg ? "" : " Nv. " + owned.data.level));
  const card = new ContainerBuilder().setAccentColor(COLORS.brand).addTextDisplayComponents(text("### 📤 Exportar Pokémon", names.join("\n")));
  card.addFileComponents(...files.map((file) => new FileBuilder().setURL(file.url)));
  const notes = [
    "O .pk3 é o formato da terceira geração. Abra no **PKHeX** para pôr num save de FireRed, LeafGreen, Ruby, Sapphire ou Emerald; ele também converte para os formatos dos jogos mais novos.",
    made.length === 1 ? "É uma cópia: o seu Pokémon continua aqui." : "São cópias: os seus Pokémon continuam aqui.",
    ...(made.some(({ file }) => file.changed) ? ["O número de personalidade mudou no arquivo para o brilho, a natureza, o gênero e a habilidade saírem iguais no jogo."] : []),
  ];
  card.addTextDisplayComponents(text(...notes.map((line) => "-# " + line)));
  return v2(card, files.map((file) => file.file));
}
