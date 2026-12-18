import { byId, pageData } from "../dom.js";
import * as live from "../live.js";
import { createMini } from "../map/mini.js";
import { avatar, onlineCount } from "../shell.js";
import type { MapMeta } from "../types.js";

/** Entrar: o mapa ao vivo de um lado (seguindo quem jogou por último) e quantas pessoas estão jogando. */
export function startLogin(): void {
  const data = pageData<{ mapa: MapMeta }>();
  if (!data) return;
  const mini = createMini(byId("login-mini"), data.mapa, { zoom: 2, names: false });
  mini.focus(data.mapa.region, data.mapa.inicio.x, data.mapa.inicio.y);
  let shown: string | null = null;
  const update = () => {
    const online = [...live.players.values()].filter((player) => player.online).sort((a, b) => b.atualizado - a.atualizado);
    const target = online[0];
    if (target && shown !== target.id) {
      shown = target.id;
      mini.focus(target.view, target.x + 8, target.y + 8);
      mini.follow(target.id);
    }
    const count = onlineCount();
    byId("login-who").hidden = count === 0;
    byId("login-avs").replaceChildren(...online.slice(0, 5).map((player) => avatar(player, 32)));
  };
  live.on("players", update);
  live.start();
  update();
}
