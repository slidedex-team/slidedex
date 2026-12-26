/**
 * O que só abre depois da Liga, pelo mapa. Em Kanto o Tri-Pass leva às ilhas 1 a 3 no meio da história; o Rainbow Pass
 * (ilhas 4 a 7), a trilha do Ruby no Mt. Ember, a Cerulean Cave e os bilhetes vêm depois do Hall of Fame. No Emerald, a
 * parte nova da Safari Zone, as cavernas da Battle Frontier, as ilhas
 * dos bilhetes, o Beldum da casa do Steven e os iniciais de Johto no laboratório do Birch.
 */
const POST_GAME =
  /^MAP_(CERULEAN_CAVE|(FOUR|FIVE|SIX|SEVEN)_ISLAND|MT_EMBER_RUBY_PATH|NAVEL_ROCK|BIRTH_ISLAND|FARAWAY_ISLAND|SOUTHERN_ISLAND|ALTERING_CAVE|ARTISAN_CAVE|DESERT_UNDERPASS|BATTLE_FRONTIER|METEOR_FALLS_STEVENS_CAVE|MARINE_CAVE|TERRA_CAVE|SAFARI_ZONE_(NORTHEAST|SOUTHEAST)$|MOSSDEEP_CITY_STEVENS_HOUSE|LITTLEROOT_TOWN_PROFESSOR_BIRCHS_LAB)/;

export const isPostGame = (map: string, region: "kanto" | "hoenn"): boolean => POST_GAME.test(map) && !(region === "kanto" && map.startsWith("MAP_SAFARI_ZONE"));
