import type { TypeId } from "./types.js";

/** O que a casca da página traz (src/site/shell.ts): a configuração do site e as leituras da API já feitas. */
export interface Boot {
  config: {
    /** a versão da foto e do boneco com visual (?v= das imagens) */
    look: string;
    /** a versão das imagens de Pokémon e itens (?v=; o Cloudflare guarda até o 404) */
    img: string;
    tipos: Record<TypeId, { nome: string; cor: string; icone?: string }>;
    /** a versão do mapa inteiro (?v= do /api/mapa: fica guardado no navegador até mudar) */
    mapa: string;
    /** a página de quem joga em Hoenn agora (sem isso, Kanto) */
    regiao?: "hoenn";
  };
  dados?: Record<string, { status: number; body: unknown }>;
}

function read(): Boot {
  try {
    const parsed = JSON.parse(document.getElementById("boot")?.textContent ?? "") as Boot;
    if (parsed?.config) return parsed;
  } catch {
    /* sem casca (teste): os padrões */
  }
  return { config: { look: "", img: "2", tipos: {} as Boot["config"]["tipos"], mapa: "" } };
}

export const boot = read();

/** Quem ainda não pode abrir o site (sem login ou na waitlist): a casca vem sem a conta, e só o tutorial abre. */
export const guest = !boot.dados?.["/api/eu"];
