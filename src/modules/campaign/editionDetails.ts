import { readFileSync } from "node:fs";
import path from "node:path";
import type { EditionId } from "../../domain/games.js";
import { paths } from "../../shared/paths.js";
import type { InGameTrade } from "./ingameTrades.js";
import type { World, WorldObject } from "./world.js";

/** O que muda em Ruby e Sapphire fora da história (data/generated/hoenn/ruby-sapphire-details.json, de tools/scraper/overworld/rubySapphireDetails.ts). */
export interface EditionDetails {
  /** a equipe vilã e o lendário da história */
  team: "aqua" | "magma";
  legend: string;
  /** quem vaga pelas rotas depois da Liga */
  roamer: string;
  /** pelo nome da troca do Emerald que fica no mesmo lugar */
  trades: Record<string, InGameTrade>;
  /** os surtos que a TV anuncia */
  outbreaks: { species: string; moves: string[]; level: number; map: string }[];
  /** os itens que o mapa do Emerald tem a mais (o script da Poké Ball ou a flag do escondido) e os que faltam nele */
  items: Record<string, { drop: string[]; add?: Omit<WorldObject, "id">[] }>;
  scripts: World["scripts"]["scripts"];
  /** as cores do caça-níqueis que Ruby e Sapphire têm diferentes entre si: a paleta do Emerald, a posição e a cor (BGR555) */
  slots: Record<string, [index: number, color: number][]>;
}

let details: Partial<Record<EditionId, EditionDetails>> | undefined;
export const editionDetails = (edition: EditionId | undefined): EditionDetails | undefined =>
  edition === "ruby" || edition === "sapphire" ? (details ??= JSON.parse(readFileSync(path.join(paths.generatedData, "hoenn", "ruby-sapphire-details.json"), "utf8")) as Partial<Record<EditionId, EditionDetails>>)[edition] : undefined;
