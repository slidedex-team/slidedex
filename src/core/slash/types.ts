import type { ApplicationCommandOptionChoiceData, ChatInputCommandInteraction, Guild, RESTPostAPIChatInputApplicationCommandsJSONBody } from "discord.js";
import type { Container } from "../container.js";

/** personal: só quem usou vê ("só você pode ver"); public: fica no canal (a tela do jogo, que o bot edita depois). */
export type SlashVisibility = "personal" | "public";

/** O que a pessoa escolheu no comando de barra: o grupo, o subcomando e cada campo (usuário e canal viram o id). */
export interface SlashOptions {
  group: string | undefined;
  subcommand: string | undefined;
  values: Record<string, string | number | boolean>;
}

/** O campo que a pessoa está digitando (autocompletar). */
export interface SlashFocus {
  name: string;
  value: string;
  subcommand: string | undefined;
  options: SlashOptions;
}

export interface SlashAutocompleteContext {
  userId: string;
  guild: Guild | null;
  container: Container;
}

export interface SlashSpec {
  /** O SlashCommandBuilder, com nome e descrições em pt-BR. */
  data: { name: string; toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody };
  /** As opções viram os args do comando com ponto (o mesmo handler roda nos dois). Sem isso, nenhum arg. */
  args?(options: SlashOptions): string[];
  /** Padrão personal. Uma resposta pode trocar com personal()/publicly() do responder. */
  visibility?: SlashVisibility | ((interaction: ChatInputCommandInteraction) => SlashVisibility);
  /** Reserva a resposta na hora (o handler desenha imagem). Sem isso, reserva sozinho se passar de 2 s. */
  defer?: boolean;
  autocomplete?(focus: SlashFocus, context: SlashAutocompleteContext): Promise<ApplicationCommandOptionChoiceData[]>;
}

export function defineSlash(spec: SlashSpec): SlashSpec {
  return spec;
}
