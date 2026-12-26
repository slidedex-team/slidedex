import { boot, guest } from "../boot.js";
import { fetchJson, load } from "../hooks/useQuery.js";

/** O mapa inteiro, com a versão no endereço (o mesmo que a casca já manda baixar). */
export const MAP_URL = "/api/mapa" + (boot.config.mapa ? "?v=" + boot.config.mapa : "");

/** O seu jogo no mapa (onde você está e a história de agora), pedido antes de o mapa abrir. */
export interface Arrival {
  jogo: unknown;
}

const FRESH_MS = 8000;
const WAIT_MS = 5000;
let asked: { at: number; reply: Promise<Arrival> } | null = null;

/** Já pede o mapa e o seu jogo nele (o dedo encostou no link, ou a página já é a do mapa). */
export function prepareMap(): void {
  if (guest) return;
  void load(MAP_URL);
  if (asked && performance.now() - asked.at < FRESH_MS) return;
  // sem no-store: aproveita o que a casca mandou baixar junto com o script
  const reply = fetchJson("/api/eu/mapa", { cache: "default" }).then(({ status, body }) => ({ jogo: (status === 200 && body?.jogo) || null }));
  const late = new Promise<Arrival>((resolve) => window.setTimeout(resolve, WAIT_MS, { jogo: null }));
  asked = { at: performance.now(), reply: Promise.race([reply, late]) };
}

/** Onde o mapa abre: espera o seu jogo para nascer já em cima de você, em vez de abrir na cidade do começo e pular. */
export function arrive(): Promise<Arrival> {
  if (guest) return Promise.resolve({ jogo: null });
  prepareMap();
  const { reply } = asked!;
  asked = null;
  return reply;
}
