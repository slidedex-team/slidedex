import { StringSelectMenuBuilder } from "discord.js";
import { row } from "../../ui/picker.js";
import { hoennMapScreen } from "../../region-map-render/campaignMap.js";
import { hoennSectionAt, hoennSectionName } from "../../hoenn-render/region.js";
import { hoennPlaces, renderHoennMap } from "../../region-map-render/hoenn.js";
import { placeLabel, placeOptions, type RegionPlace } from "../../region-map-render/index.js";
import { resumeScript } from "../engine.js";
import { press, screenId, type EmeraldScreen } from "./screen.js";

const SELECT_MAX = 25;

/** Hoenn tem mais rotas do que cabem num select: cada tipo de lugar tem os dele. */
function placeSelects(places: RegionPlace[]): { placeholder: string; places: RegionPlace[] }[] {
  const kinds = [["town", "Apontar uma cidade"], ["dungeon", "Apontar uma caverna ou lugar"], ["route", "Apontar uma rota"]] as const;
  return kinds.flatMap(([kind, placeholder]) => {
    const all = places.filter((place) => place.kind === kind);
    return Array.from({ length: Math.ceil(all.length / SELECT_MAX) }, (_, index) => {
      const part = all.slice(index * SELECT_MAX, (index + 1) * SELECT_MAX);
      return { placeholder: placeholder + (all.length > SELECT_MAX ? " (" + placeLabel(part[0]!.name) + " a " + placeLabel(part[part.length - 1]!.name) + ")" : ""), places: part };
    });
  });
}

/** FieldShowRegionMap: o mapa da parede dos Centros Pokémon, com o cursor no jogador; o select aponta um lugar. */
export const wallMapScreen: EmeraldScreen<"wall-map"> = {
  async view(session, pause) {
    const { state, host } = session;
    const screen = hoennMapScreen(state, host.female ? "female" : "male", "wall", pause.at);
    const name = placeLabel(hoennSectionName(screen.mapsec ?? hoennSectionAt(screen.cursor.x, screen.cursor.y)));
    const groups = placeSelects(hoennPlaces(state.flags));
    return {
      text: "🗺️ " + (pause.at ? "**" + name + "**" : "Você está em **" + name + "**."),
      image: { png: await renderHoennMap(screen), name: "hoenn-map.png", description: "Mapa de Hoenn: " + name },
      rows: [
        ...groups.map((group, index) => row(new StringSelectMenuBuilder().setCustomId(screenId(session, "p", index)).setPlaceholder(group.placeholder).addOptions(placeOptions(group.places, screen.cursor)))),
        row(press(session, "Onde estou", ["h"], undefined, !pause.at), press(session, "Fechar", ["ok"])),
      ],
    };
  },
  async act(session, pause, [verb], [value]) {
    if (verb === "ok") {
      await resumeScript(session.host);
      return;
    }
    if (verb === "h") delete pause.at;
    const [x, y] = (value ?? "").split(".").map(Number);
    if (verb === "p" && hoennPlaces(session.state.flags).some((place) => place.x === x && place.y === y)) pause.at = { x: x!, y: y! };
  },
};
