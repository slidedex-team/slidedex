/** Os enigmas do jogo, para resolver de verdade: cada clique que o jogo aceita foi gravado, com o que ele faz. */
import type { CampaignState } from "../../../src/modules/campaign/state.js";
import { BADGES, beaten, explore, stage, textOf, type Puzzle, type Recorder, type Scene } from "./kit.js";

const has = (flag: string) => (state: CampaignState) => state.flags.includes(flag);
const quiet = (state: CampaignState) => !state.script;
const TEAM = [{ species: 9, level: 60 }];
const OUT = /^(Sair|Entrar|Falar|Estátua|Ver: Item|Subir|Descer|Ir para)/;

const puzzle = (scene: Scene, rules: Puzzle, before?: (path: Awaited<ReturnType<typeof stage>>) => Promise<void>): Recorder => async (gender) => {
  const path = await stage(gender, { team: TEAM, ...scene, flags: [...(scene.flags ?? []), ...beaten(scene.map!)] });
  await path.run(".jogar");
  await before?.(path);
  return explore(path, rules);
};

/** Ginásio de Vermilion: dois interruptores, em lixeiras vizinhas; errar a segunda fecha tudo de novo. */
const lixeiras = puzzle(
  { map: "MAP_VERMILION_CITY_GYM", x: 5, y: 15, facing: "up", flags: BADGES.slice(0, 2) },
  {
    goals: [(state) => has("FLAG_TEMP_1")(state) || has("FLAG_FOUND_BOTH_VERMILION_GYM_SWITCHES")(state), (state) => has("FLAG_FOUND_BOTH_VERMILION_GYM_SWITCHES")(state) && quiet(state)],
    deny: /^(Sair|Entrar|Falar|Estátua|Lixeira ([1-6]|10|11|15)$)/,
    fix: (state) => {
      if (state.flags.includes("FLAG_FOUND_BOTH_VERMILION_GYM_SWITCHES")) return;
      state.vars.VAR_TEMP_0 = 9;
      state.vars.VAR_TEMP_1 = 8;
    },
    hidden: (state) => (state.flags.includes("FLAG_TEMP_1") ? "1" : ""),
    max: 160,
  },
);

/** Rocket Hideout: as setas do chão levam até parar. */
const setas = puzzle({ map: "MAP_ROCKET_HIDEOUT_B2F", x: 12, y: 19, facing: "up" }, { goals: [(state) => state.map !== "MAP_ROCKET_HIDEOUT_B2F"], deny: /^(Falar|Ver: Item)/, max: 160 });

/** Ginásio de Saffron: cada placa leva para outra sala, até a da Sabrina. */
const teleporte = puzzle({ map: "MAP_SAFFRON_CITY_GYM", x: 14, y: 21, facing: "up" }, { goals: [(state) => state.player.y < 18 || state.player.x < 9 || state.player.x > 19, (state) => state.player.y >= 10 && state.player.y <= 15 && state.player.x >= 10 && state.player.x <= 18], deny: OUT, max: 420 });

/** Ginásio de Fuchsia: as paredes de vidro. */
const paredes = puzzle({ map: "MAP_FUCHSIA_CITY_GYM", x: 7, y: 20, facing: "up" }, { goals: [(state) => state.player.y <= 11, (state) => Math.abs(state.player.x - 7) + Math.abs(state.player.y - 13) <= 2 && state.player.y < 16], deny: OUT, max: 160 });

/** Ginásio de Cinnabar: a resposta certa abre a porta; a errada chama o Treinador (já vencido aqui). */
const quiz = puzzle({ map: "MAP_CINNABAR_ISLAND_GYM", x: 25, y: 13, facing: "up", flags: BADGES.slice(0, 6) }, { goals: [(state) => state.player.y < 10, (state) => state.player.x < 20], deny: OUT, max: 160 });

/** Silph Co.: a Card Key abre as portas. */
const portas = puzzle({ map: "MAP_SILPH_CO_5F", x: 15, y: 18, facing: "up", bag: { "card-key": 1 }, flags: ["FLAG_HIDE_SILPH_CO_5F_CARD_KEY"] }, { goals: [(state) => state.flags.some((flag) => /SILPH_5F_DOOR/.test(flag)), (state) => state.player.x < 7], deny: OUT, max: 160 });

/** Pokémon Mansion: o interruptor da estátua troca quais portas estão abertas; a sala do meio só abre com ele ligado. */
const SWITCH = "FLAG_POKEMON_MANSION_SWITCH_STATE";
const mansao = puzzle(
  { map: "MAP_POKEMON_MANSION_1F", x: 9, y: 9, facing: "up", vars: { VAR_REPEL_STEP_COUNT: 9999 } },
  {
    goals: [(state) => has(SWITCH)(state) && quiet(state), (state) => state.player.x >= 19 && state.player.x <= 27 && state.player.y >= 12 && state.player.y <= 16],
    deny: /^(Sair|Entrar|Falar|Ver: Item|Subir|Descer|Ir para)/,
    inside: (state) => state.map === "MAP_POKEMON_MANSION_1F" && state.player.x <= 27 && state.player.y <= (state.player.x >= 19 ? 16 : 11),
    hidden: (state) => (has(SWITCH)(state) ? "1" : ""),
    max: 460,
  },
);

/** Victory Road: a pedra já está no último corredor; falta dar a volta nela e empurrar até o botão do chão. */
const BOULDER = "LOCALID_VICTORY_ROAD_1F_BOULDER";
const pedras = puzzle(
  { map: "MAP_VICTORY_ROAD_1F", x: 14, y: 17, facing: "right", team: [{ species: 68, level: 60, moves: ["strength", "karate-chop"] }], flags: BADGES, vars: { VAR_REPEL_STEP_COUNT: 9999 }, state: { objectPerm: { MAP_VICTORY_ROAD_1F: { [BOULDER]: { x: 17, y: 17, facing: "down" } } } } as unknown as Partial<CampaignState> },
  {
    goals: [has("FLAG_SYS_USE_STRENGTH"), (state) => Number(state.vars.VAR_MAP_SCENE_VICTORY_ROAD_1F) === 100 && quiet(state)],
    deny: /^(Sair|Falar|Ver: Item|Subir|Descer)/,
    idle: (state, label) => has("FLAG_SYS_USE_STRENGTH")(state) && /^Ver: /.test(label),
    inside: (state) => state.player.x >= 13 && state.player.y >= 13 && (state.session.objects[BOULDER]?.x ?? 17) >= 17,
    hidden: (state) => (state.flags.includes("FLAG_SYS_USE_STRENGTH") ? "1" : "") + JSON.stringify(state.session.objects[BOULDER] ?? ""),
    max: 260,
  },
);

/** Icefall Cave: o gelo escorrega até bater em algo, e o gelo fino racha e quebra. */
const ICE = "MAP_FOUR_ISLAND_ICEFALL_CAVE_1F";
const gelo = puzzle(
  { map: ICE, x: 4, y: 16, facing: "up", flags: BADGES, vars: { VAR_REPEL_STEP_COUNT: 9999 } },
  { goals: [(state) => state.map === ICE && state.player.x >= 8 && state.player.y <= 13, (state) => state.map === ICE && state.player.x >= 8 && state.player.y <= 5], deny: OUT, inside: (state) => state.map === ICE, hidden: (state) => JSON.stringify(state.session.tiles ?? ""), max: 240 },
);

export default { gelo, lixeiras, setas, teleporte, paredes, quiz, portas, mansao, pedras } satisfies Record<string, Recorder>;
