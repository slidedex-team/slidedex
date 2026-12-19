/** Onde o seu boneco está numa vista do mapa (pixels da vista). */
export interface Spot {
  view: string;
  x: number;
  y: number;
}

/** O que a pessoa estava fazendo com o mapa quando o bot salvou você em outro mapa. */
export interface Watching {
  /** O Seguir da viagem está ligado. */
  seguir: boolean;
  /** O mapa estava acompanhando o seu boneco (clicou em você na lista ou no mapa). */
  seguindoVoce: boolean;
  /** O seu boneco estava na tela (no mapa aberto, dentro do que aparece). */
  naTela: boolean;
}

/**
 * Trocou de mapa (escada, porta, buraco, Fly, Dig, Escape Rope, fim da viagem): quem estava olhando o próprio boneco
 * (na tela, seguindo ele ou com o Seguir da viagem ligado) vai junto para o mapa novo, centrado nele; quem estava
 * olhando outro lugar de propósito fica onde está e recebe um aviso que leva até o boneco. Andar no mesmo mapa não
 * muda nada aqui (o boneco anda sozinho).
 */
export function mapChange(before: Spot | null | undefined, after: Spot | null | undefined, watching: Watching): "acompanhar" | "avisar" | "nada" {
  if (!before || !after || before.view === after.view) return "nada";
  return watching.seguir || watching.seguindoVoce || watching.naTela ? "acompanhar" : "avisar";
}
