import type { TranslationFile } from "../translations.js";
import type { TrainerData, TrainersFile } from "./types.js";

/** As equipes do mesmo treinador, da primeira à última revanche. */
const teams = (emerald: string, ruby: string): Record<string, string> => Object.fromEntries([1, 2, 3, 4, 5].map((team) => [`TRAINER_${emerald}_${team}`, `TRAINER_${ruby}_${team}`]));

/** TRAINER_MAY_1..9 e TRAINER_BRENDAN_1..9: por inicial do jogador e, dentro dele, por rota. */
const rivals = (rival: string): Record<string, string> =>
  Object.fromEntries(["MUDKIP", "TREECKO", "TORCHIC"].flatMap((starter, first) => ["103", "110", "119"].map((route, second) => [`TRAINER_${rival}_ROUTE_${route}_${starter}`, `TRAINER_${rival}_${first * 3 + second + 1}`])));

/**
 * Quem o Emerald chama por outro nome em Ruby e Sapphire: a mesma pessoa no mesmo lugar, tirada da comparação dos scripts
 * dos mapas (a fala, a posição e a classe). Os da Equipe Magma ou Aqua levam ao nome que cada versão troca pelo treinador
 * dela (constants/version.inc). null: em Ruby e Sapphire o nome é de um treinador que sobrou sem lugar no jogo, e vale o do Emerald.
 */
export const RUBY_SAPPHIRE_NAMES: Record<string, string | null> = {
  TRAINER_ROXANNE_1: "TRAINER_ROXANNE",
  TRAINER_BRAWLY_1: "TRAINER_BRAWLY",
  TRAINER_WATTSON_1: "TRAINER_WATTSON",
  TRAINER_FLANNERY_1: "TRAINER_FLANNERY",
  TRAINER_NORMAN_1: "TRAINER_NORMAN",
  TRAINER_WINONA_1: "TRAINER_WINONA",
  TRAINER_TATE_AND_LIZA_1: "TRAINER_TATE_AND_LIZA",
  TRAINER_JUAN_1: "TRAINER_WALLACE",
  ...rivals("BRENDAN"),
  ...rivals("MAY"),
  TRAINER_WALLY_MAUVILLE: "TRAINER_WALLY_2",
  TRAINER_WALLY_VR_1: "TRAINER_WALLY_1",
  TRAINER_WALLY_VR_2: "TRAINER_WALLY_3",
  TRAINER_WALLY_VR_3: "TRAINER_WALLY_4",
  TRAINER_WALLY_VR_4: "TRAINER_WALLY_5",
  TRAINER_WALLY_VR_5: "TRAINER_WALLY_6",
  TRAINER_GRUNT_PETALBURG_WOODS: "TRAINER_PETALBURG_WOODS_GRUNT",
  TRAINER_GRUNT_RUSTURF_TUNNEL: "TRAINER_RUSTURF_TUNNEL_GRUNT",
  TRAINER_GRUNT_MUSEUM_1: "TRAINER_MUSEUM_2F_GRUNT_1",
  TRAINER_GRUNT_MUSEUM_2: "TRAINER_MUSEUM_2F_GRUNT_2",
  TRAINER_TABITHA_MT_CHIMNEY: "TRAINER_MT_CHIMNEY_GRUNT_1",
  TRAINER_GRUNT_MT_CHIMNEY_2: "TRAINER_MT_CHIMNEY_GRUNT_2",
  TRAINER_MAXIE_MT_CHIMNEY: "TRAINER_MT_CHIMNEY_GRUNT_3",
  TRAINER_GRUNT_WEATHER_INST_1: "TRAINER_WEATHER_INSTITUTE_GRUNT_1",
  TRAINER_GRUNT_WEATHER_INST_4: "TRAINER_WEATHER_INSTITUTE_GRUNT_2",
  TRAINER_GRUNT_WEATHER_INST_2: "TRAINER_WEATHER_INSTITUTE_GRUNT_3",
  TRAINER_GRUNT_WEATHER_INST_3: "TRAINER_WEATHER_INSTITUTE_GRUNT_4",
  TRAINER_SHELLY_WEATHER_INSTITUTE: "TRAINER_WEATHER_INSTITUTE_GRUNT_5",
  TRAINER_GRUNT_MT_PYRE_1: "TRAINER_MT_PYRE_SUMMIT_GRUNT_1",
  TRAINER_GRUNT_MT_PYRE_2: "TRAINER_MT_PYRE_SUMMIT_GRUNT_2",
  TRAINER_GRUNT_MT_PYRE_3: "TRAINER_MT_PYRE_SUMMIT_GRUNT_3",
  TRAINER_GRUNT_AQUA_HIDEOUT_1: "TRAINER_HIDEOUT_1F_GRUNT",
  TRAINER_GRUNT_AQUA_HIDEOUT_2: "TRAINER_HIDEOUT_B1F_GRUNT_1",
  TRAINER_GRUNT_AQUA_HIDEOUT_3: "TRAINER_HIDEOUT_B1F_GRUNT_2",
  TRAINER_GRUNT_AQUA_HIDEOUT_5: "TRAINER_HIDEOUT_B1F_GRUNT_3",
  TRAINER_MATT: "TRAINER_HIDEOUT_B2F_GRUNT_1",
  TRAINER_GRUNT_AQUA_HIDEOUT_4: "TRAINER_HIDEOUT_B2F_GRUNT_2",
  TRAINER_GRUNT_AQUA_HIDEOUT_6: "TRAINER_HIDEOUT_B2F_GRUNT_3",
  TRAINER_GRUNT_SEAFLOOR_CAVERN_1: "TRAINER_SEAFLOOR_CAVERN_GRUNT_1",
  TRAINER_GRUNT_SEAFLOOR_CAVERN_2: "TRAINER_SEAFLOOR_CAVERN_GRUNT_2",
  TRAINER_SHELLY_SEAFLOOR_CAVERN: "TRAINER_SEAFLOOR_CAVERN_GRUNT_3",
  TRAINER_GRUNT_SEAFLOOR_CAVERN_3: "TRAINER_SEAFLOOR_CAVERN_GRUNT_4",
  TRAINER_ARCHIE: "TRAINER_SEAFLOOR_CAVERN_GRUNT_5",
  TRAINER_HECTOR: "TRAINER_514",
  ...teams("JEFFREY", "BRANDON"),
  ...teams("LILA_AND_ROY", "RITA_AND_SAM"),
  ...teams("KIRA_AND_DAN", "LOIS_AND_HAL"),
  TRAINER_KOJI_1: "TRAINER_KOJI",
  TRAINER_HIDEO: "TRAINER_HIDEO_2",
  TRAINER_AIDAN: "TRAINER_BYRON",
  TRAINER_ALEXIA: "TRAINER_LORI",
  TRAINER_ASHLEY: "TRAINER_KYLEE",
  TRAINER_AUSTINA: "TRAINER_CARMEN",
  TRAINER_BEAU: "TRAINER_CLIFF",
  TRAINER_BETHANY: "TRAINER_MARISSA",
  TRAINER_BLAKE: "TRAINER_FRITZ",
  TRAINER_BRAXTON: "TRAINER_CLYDE",
  TRAINER_CAMDEN: "TRAINER_CALEB",
  TRAINER_CHRIS: "TRAINER_EUGENE",
  TRAINER_DANIELLE: "TRAINER_SADIE",
  TRAINER_DAPHNE: "TRAINER_BRIANNA_2",
  TRAINER_DOMINIK: "TRAINER_AUSTIN",
  TRAINER_DONNY: "TRAINER_CONNOR",
  TRAINER_EDWARDO: "TRAINER_WILL",
  TRAINER_FLINT: "TRAINER_TERRELL",
  TRAINER_GERALD: "TRAINER_ZANE",
  TRAINER_IMANI: "TRAINER_DAWN",
  TRAINER_JAYLEN: "TRAINER_NEAL",
  TRAINER_JOCELYN: "TRAINER_TESSA",
  TRAINER_KEEGAN: "TRAINER_ANDY",
  TRAINER_KEIRA: "TRAINER_ELAINE",
  TRAINER_KYLA: "TRAINER_NICOLE",
  TRAINER_LORENZO: "TRAINER_CARLOS",
  TRAINER_MICAH: "TRAINER_TUCKER",
  TRAINER_NAOMI: "TRAINER_ANETTE",
  TRAINER_NOLEN: "TRAINER_CODY",
  TRAINER_PAULA: "TRAINER_JILL",
  TRAINER_RILEY: "TRAINER_TSUNAO",
  TRAINER_TAKAO: "TRAINER_HIDEKI",
  TRAINER_DARCY: null,
  TRAINER_JEFF: null,
  TRAINER_KELVIN: null,
  TRAINER_KEVIN: null,
};

/** O mesmo nome é outra batalha: o Campeão do Emerald é o Wallace, e o Steven dele espera em Meteor Falls depois da Liga. */
const BY_MAP: Record<string, Record<string, string | null>> = {
  TRAINER_WALLACE: { MAP_EVER_GRANDE_CITY_CHAMPIONS_ROOM: "TRAINER_STEVEN" },
  TRAINER_STEVEN: { MAP_METEOR_FALLS_STEVENS_CAVE: null },
};

/** O nome do treinador em Ruby ou Sapphire (symbols: os nomes que a versão troca), ou null quando vale o do Emerald. */
export function rubySapphireName(id: string, symbols: Record<string, string>, map = ""): string | null {
  const known = [BY_MAP[id]?.[map], RUBY_SAPPHIRE_NAMES[id]].find((name) => name !== undefined);
  const name = known === undefined ? id : known;
  return name && (symbols[name] ?? name);
}

/** {EVIL_TEAM}: a equipe da versão, que é a de quem fala. */
export function namingTeam(text: string, trainer: Pick<TrainerData, "trainerClass">): string {
  const team = trainer.trainerClass.includes("MAGMA") ? "MAGMA" : "AQUA";
  return text.replace(/(TEAM )?\{EVIL_TEAM\}/g, (_all, english?: string) => (english ? english + team : team[0] + team.slice(1).toLowerCase()));
}

const speech = (text: string): string =>
  text
    .replaceAll("{POKEBLOCK}", "Pokéblock")
    .replace(/\{(?!PLAYER|RIVAL|STR_VAR_\d|EVIL_TEAM)[^}]*\}/g, "")
    .replace(/\\p/g, "\n")
    .replace(/\\[nl]/g, " ")
    .replace(/ {2,}/g, " ");

/** O inglês sem as quebras de linha, a pontuação que mudou do pokeruby para o pokeemerald e os códigos. */
const plain = (text: string): string => speech(text.replaceAll("{POKEBLOCK}", "")).replaceAll("…", "...").replaceAll("--", " - ").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/**
 * O português do que os treinadores de Ruby e Sapphire dizem e das classes deles: o de trainers.json, o das falas novas
 * (data/translations/<locale>/ruby-sapphire) ou, quando o inglês é o mesmo, o do Emerald.
 */
export function withRubySapphire(file: TrainersFile, translations: TranslationFile, scripts: TranslationFile): TranslationFile {
  const { emerald, "ruby-sapphire": ruby } = file.versionGroups;
  const known = new Map<string, string>();
  const learn = (key: string, en: string) => {
    const entry = translations["emerald." + key];
    if (entry?.en === en) known.set(plain(en), entry.pt);
  };
  for (const [label, en] of Object.entries(emerald.texts)) learn(label, en);
  for (const [id, { displayName }] of Object.entries(emerald.classes)) learn(id, displayName);
  const own: TranslationFile = {};
  const add = (key: string, en: string, script?: TranslationFile[string]) => {
    const pt = script && plain(script.en) === plain(en) ? speech(script.pt) : known.get(plain(en));
    if (pt) own["ruby-sapphire." + key] = { en, pt };
  };
  for (const [label, en] of Object.entries(ruby.texts)) add(label, en, scripts[label]);
  for (const [id, { displayName }] of Object.entries(ruby.classes)) add(id, displayName);
  return { ...own, ...translations };
}
