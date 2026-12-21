import { loadWorld, mapLabel } from "../campaign/world.js";
import { parseDuration } from "./moderation.js";

/** Um lugar do jogo para a moderação: o nome sem o andar ("Pokémon Tower") e todos os mapas dele. */
export interface Place {
  key: string;
  label: string;
  maps: string[];
}

const norm = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** O nome sem o andar ou a parte: "Pokémon Tower (2º andar)" -> "Pokémon Tower". */
const baseLabel = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, "").trim();

let cache: Map<string, Place> | undefined;
/** Os lugares do jogo, cada um com os mapas que têm o mesmo nome (os andares e as partes juntos). */
export function places(): Map<string, Place> {
  if (cache) return cache;
  cache = new Map();
  const ids = Object.keys(loadWorld().maps);
  // o andar de cima com o nome genérico ("Centro Pokémon (2º andar)") fica com o nome do térreo ("Centro Pokémon de Viridian")
  const stem = (id: string) => id.replace(/_(B?\d+F)$/, "");
  const floors = new Map<string, string[]>();
  for (const id of ids) floors.set(stem(id), [...(floors.get(stem(id)) ?? []), id]);
  const labelOf = (id: string) => {
    const base = baseLabel(mapLabel(id));
    const specific = (floors.get(stem(id)) ?? []).map((other) => baseLabel(mapLabel(other))).find((other) => other !== base && other.startsWith(base));
    return specific ?? base;
  };
  for (const id of ids) {
    const label = labelOf(id);
    const key = norm(label);
    if (!key) continue;
    const place = cache.get(key) ?? { key, label, maps: [] };
    place.maps.push(id);
    cache.set(key, place);
  }
  return cache;
}

function exact(text: string): Place | undefined {
  const all = places();
  const hit = all.get(norm(text));
  if (hit) return hit;
  const id = text.trim().toUpperCase();
  if (/^MAP_[A-Z0-9_]+$/.test(id) && loadWorld().maps[id]) return { key: norm(id), label: mapLabel(id), maps: [id] };
  return undefined;
}

/**
 * O lugar no começo das palavras (o resto é o tempo e o motivo): o nome inteiro do lugar ("pokemon tower 2h obras"),
 * ou, sem nome exato, a parte até o tempo que bate com um lugar só. Vários parecidos: pede para escolher.
 */
export function placeFrom(words: string[]): { place: Place; rest: string[] } | { error: string } {
  for (let end = words.length; end > 0; end--) {
    const place = exact(words.slice(0, end).join(" "));
    if (place) return { place, rest: words.slice(end) };
  }
  let end = words.findIndex((word) => parseDuration(word) !== undefined);
  if (end < 0) end = words.length;
  const asked = norm(words.slice(0, end).join(" "));
  if (!asked) return { error: "Diga qual lugar. Ex.: Pokémon Tower, Game Corner, Route 5, Safari Zone." };
  const found = [...places().values()].filter((place) => place.key.includes(asked));
  if (found.length === 1) return { place: found[0]!, rest: words.slice(end) };
  if (!found.length) return { error: "Não achei um lugar chamado **" + words.slice(0, end).join(" ") + "**. Use o nome como aparece no jogo (Ex.: Pokémon Tower, Celadon City, Route 5)." };
  const names = found.slice(0, 8).map((place) => "**" + place.label + "**");
  return { error: "Mais de um lugar com esse nome: " + names.join(", ") + (found.length > 8 ? " e mais " + (found.length - 8) : "") + ". Escreva o nome inteiro." };
}
