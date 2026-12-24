import { guest } from "../boot.js";
import type { Me } from "../types.js";
import { useQuery } from "./useQuery.js";

/** Quem entrou (GET /api/eu): undefined enquanto carrega. A conta é o estado global do site, guardado no cache da API. */
export function useMe(): Me | undefined {
  return useQuery<Me>(guest ? null : "/api/eu").data;
}
