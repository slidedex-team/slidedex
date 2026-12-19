import { slashCommand } from "../../core/slash/build.js";
import { defineSlash } from "../../core/slash/types.js";

/** /jogar: a tela do jogo é pública (o bot edita depois); fora do tópico, o aviso "Seu jogo está em…" fica só para quem usou. */
export const playSlash = defineSlash({
  data: slashCommand("jogar", "Abre o seu jogo: o mapa onde você está e tudo o que dá para fazer"),
  visibility: "public",
  defer: true,
});
