/** O que um mapa tem, para montar uma aula: npx tsx tools/site/lessons/mapa.ts MAP_VERMILION_CITY_GYM [grade] */
import { loadWorld, mapLabel } from "../../../src/modules/campaign/world.js";
import { behaviorName } from "../../../src/modules/campaign/engine.js";
import { cellCollision } from "../../../src/modules/campaign/world.js";
const world = loadWorld("kanto");
const [name, grid] = process.argv.slice(2);
if (!world.maps[name!]) console.log(Object.keys(world.maps).filter((id) => id.includes(name!.replace(/^MAP_/, ""))).join(" "));
else {
  const map = world.maps[name!]!;
  console.log(map.id, mapLabel(map.id), map.width + "x" + map.height);
  console.log("portas", map.warps.map((warp, index) => index + ":(" + warp.x + "," + warp.y + ")→" + warp.dest + "#" + warp.destWarp).join(" "));
  for (const o of map.objects) console.log("pessoa", o.id, o.gfx.replace("OBJ_EVENT_GFX_", ""), "(" + o.x + "," + o.y + ")", o.script, o.flag ?? "");
  for (const [index, b] of map.bgs.entries()) console.log("bg", index, b.type, "(" + b.x + "," + b.y + ")", b.script ?? b.item ?? "", b.flag ?? "");
  if (grid) for (let y = 0; y < map.height; y++) console.log(String(y).padStart(3), Array.from({ length: map.width }, (_, x) => { const cell = map.cells[y * map.width + x]!; const b = behaviorName(world, cell) ?? ""; return cellCollision(cell) ? "#" : /GRASS/.test(b) ? "w" : /WATER|OCEAN|POND/.test(b) ? "~" : /SPIN_(\w)/.test(b) ? { R: ">", L: "<", U: "^", D: "v" }[/SPIN_(\w)/.exec(b)![1]!] : /STOP/.test(b) ? "o" : /WARP|DOOR|LADDER|STAIR/.test(b) ? "D" : /JUMP/.test(b) ? "_" : b && b !== "MB_NORMAL" ? "?" : "."; }).join(""));
}
