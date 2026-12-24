/** Com os amigos: trocar e batalhar com quem está no mapa, a aparição e a raid do servidor. */
import { createPokemon } from "../../../src/domain/pokemon/create.js";
import { seededRng } from "../../../src/domain/pokemon/rng.js";
import { putRaid } from "../../../src/modules/raid/service.js";
import { RAID_BARS } from "../../../src/modules/raid/rules.js";
import { putSighting } from "../../../src/modules/sighting/service.js";
import { maxHpOf } from "../../../src/domain/evolution/stats.js";
import { GUILD, stage, until, type Bot, type Recorder, type Scene } from "./kit.js";

const NEAR: Scene = { map: "MAP_VIRIDIAN_CITY", x: 20, y: 20, facing: "left", team: [{ species: 4, level: 20 }, { species: 16, level: 18 }], friend: { x: 17, y: 20, facing: "down", team: [{ species: 25, level: 20 }, { species: 7, level: 19 }] } };

const troca: Recorder = async (gender) => {
  const path = await stage(gender, NEAR);
  await path.run(".jogar");
  await path.choose(/^Falar com Bia$/);
  path.goal();
  await path.pressWith(/^Trocar$/, () => path.friend(/^Aceitar$/));
  path.goal();
  await path.pressWith(/^Pidgey/, () => path.friend(/^Squirtle/));
  path.goal();
  await path.pressWith(/^Confirmar troca$/, () => path.friend(/^Confirmar troca$/));
  path.goal();
  return path.lesson;
};

const desafio: Recorder = (gender) =>
  until(async () => {
    const path = await stage(gender, NEAR);
    await path.run(".jogar");
    await path.choose(/^Falar com Bia$/);
    path.goal();
    await path.press(/^Batalha Simples$/);
    path.goal();
    await path.pressWith(/^Estou pronto$/, () => path.friend(/^Estou pronto$/));
    path.goal();
    return path.lesson;
  }, 3);

const boss = ({ container }: Bot, species: number, level: number) => {
  const made = createPokemon(container.gameData, { species, level, versionGroup: "firered-leafgreen", otId: 0, shiny: false, heldItem: null }, seededRng(5));
  const maxHp = maxHpOf(container.gameData, made);
  return { pokemon: { ...made, hp: maxHp }, maxHp };
};
const ROUTE: Scene = { map: "MAP_ROUTE1", x: 12, y: 20, facing: "down", team: [{ species: 6, level: 40, moves: ["flamethrower", "slash", "wing-attack", "ember"] }], friend: { x: 4, y: 4, facing: "down", team: [{ species: 25, level: 38 }] } };

const aparicao: Recorder = async (gender) => {
  const path = await stage(gender, ROUTE);
  const now = Date.now();
  putSighting({ id: "aula", guildId: GUILD, ...boss(path.bot, 131, 32), map: "MAP_ROUTE1", place: "Route 1", start: now - 600_000, end: now + 9_000_000, state: "active", damage: {} });
  await path.run(".jogar");
  await path.press(/^Enfrentar/);
  path.goal();
  await path.press(/^Lutar$/);
  await path.press(/^Slash/);
  path.goal();
  return path.lesson;
};

const raid: Recorder = async (gender) => {
  const path = await stage(gender, ROUTE);
  const now = Date.now();
  const { pokemon, maxHp } = boss(path.bot, 143, 40);
  putRaid({ id: "aula", guildId: GUILD, slot: "aula", pokemon: { ...pokemon, moves: pokemon.moves.slice(0, 1).map((move) => ({ ...move, move: "splash", pp: 40 })) }, maxHp, bars: RAID_BARS - 1, maxBars: RAID_BARS, map: "MAP_ROUTE1", place: "Route 1", start: now - 60_000, end: now + 3_000_000, state: "active", fighters: {}, version: 1 });
  await path.run(".jogar");
  await path.press(/^Entrar na raid/);
  path.goal();
  await path.press(/^Lutar$/);
  await path.press(/^Flamethrower/);
  path.goal();
  return path.lesson;
};

export default { troca, desafio, aparicao, raid } satisfies Record<string, Recorder>;
