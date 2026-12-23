import { writeFile } from "node:fs/promises";
import path from "node:path";
import { gifContainer } from "../../../src/modules/battle-anim/gif.js";
import { gifEnding } from "../../../src/modules/battle/turnAnimation.js";
import { FILM_SCALE, READY_FILMS, renderFilmBody } from "../../../src/modules/hoenn-render/films.js";
import { paths } from "../../../src/shared/paths.js";
import { HoennArea, renderSprite, sprite } from "./kit.js";

/**
 * O que as cenas no mapa usam: a Mirage Tower e os pedregulhos do teto (mirage_tower.c) e a pedra da Birth Island em
 * cada cor. E as cenas iguais para todo mundo, já em GIF com a imagem do fim (precisam de hoenn-screens scenes antes).
 */
export async function scrapeHoennFilms(): Promise<void> {
  const area = await HoennArea.open("films");
  // o tile 0 é vazio, e os outros 72 são a torre de 6x12; ela usa a paleta 6 do mapa
  await area.write("tower.png", sprite(await area.tiles("graphics/misc/mirage_tower.png"), (await area.pal("data/tilesets/secondary/mauville/palettes/06.pal"))[0]!, 1, 72, 6));
  // CreateCeilingCrumbleSprites: os pedregulhos saem com a paleta do jogador
  const crumbles = await area.png("graphics/misc/mirage_tower_crumbles.png");
  for (const who of ["brendan", "may"]) await area.write("crumbles-" + who + ".png", renderSprite(crumbles, (await area.pal("graphics/object_events/palettes/" + who + ".pal"))[0]!));
  // sDeoxysRockPalettes: só as quatro primeiras cores mudam
  const rock = await area.png("graphics/object_events/pics/misc/birth_island_stone.png");
  for (let level = 0; level <= 10; level++) {
    const colors = (await area.pal("graphics/field_effects/palettes/deoxys_rock_" + (level + 1) + ".pal"))[0]!;
    await area.write("rock-" + level + ".png", renderSprite(rock, [...colors.slice(0, 4), ...rock.palette.slice(4, 16)]));
  }
  const ready: Record<string, { durationMs: number }> = {};
  for (const film of READY_FILMS) {
    const gif = gifContainer([await renderFilmBody({ film }, FILM_SCALE)], FILM_SCALE, 1);
    const { png, durationMs } = await gifEnding(gif);
    const file = path.join(paths.assets, "hoenn", "films", film);
    await writeFile(file + ".gif", gif);
    await writeFile(file + ".png", png);
    ready[film] = { durationMs };
  }
  await area.manifest({ ready });
}
