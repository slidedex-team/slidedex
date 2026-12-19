import { ApplicationCommandOptionType, type CommandInteractionOption } from "discord.js";
import type { SlashOptions } from "./types.js";

type RawOption = Pick<CommandInteractionOption, "name" | "type" | "value"> & { options?: readonly RawOption[] | undefined; focused?: boolean | undefined };

/** Separa o texto em palavras, com "aspas" juntando várias (o mesmo do comando com ponto). */
export function tokenize(input: string): string[] {
  return [...input.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);
}

/** As opções da interação (interaction.options.data) num objeto simples: grupo, subcomando e os valores. */
export function readOptions(data: readonly RawOption[]): SlashOptions {
  const options: SlashOptions = { group: undefined, subcommand: undefined, values: {} };
  const walk = (list: readonly RawOption[]) => {
    for (const option of list) {
      if (option.type === ApplicationCommandOptionType.SubcommandGroup) {
        options.group = option.name;
        walk(option.options ?? []);
      } else if (option.type === ApplicationCommandOptionType.Subcommand) {
        options.subcommand = option.name;
        walk(option.options ?? []);
      } else if (option.value !== undefined && option.value !== null) {
        options.values[option.name] = option.value;
      }
    }
  };
  walk(data);
  return options;
}

/** O valor de um campo como texto (o arg do comando com ponto), ou undefined se ficou vazio. */
export function optionText(options: SlashOptions, name: string): string | undefined {
  const value = options.values[name];
  if (value === undefined) return undefined;
  const text = String(value).trim();
  return text ? text : undefined;
}

/** Os args na ordem dada, pulando os campos vazios. */
export function argsOf(options: SlashOptions, ...names: string[]): string[] {
  return names.map((name) => optionText(options, name)).filter((value): value is string => value !== undefined);
}

/** Texto para comparar o que foi digitado com um nome: sem acento, sem maiúscula, sem espaço e pontuação. */
export function searchable(value: string): string {
  return value.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Os 25 primeiros que combinam com o que foi digitado (os que começam com o texto antes dos que só contêm). */
export function matchChoices<T>(entries: T[], typed: string, keys: (entry: T) => string[], limit = 25): T[] {
  const needle = searchable(typed);
  if (!needle) return entries.slice(0, limit);
  const starts: T[] = [];
  const contains: T[] = [];
  for (const entry of entries) {
    const haystack = keys(entry).map(searchable);
    if (haystack.some((key) => key.startsWith(needle))) starts.push(entry);
    else if (haystack.some((key) => key.includes(needle))) contains.push(entry);
  }
  return [...starts, ...contains].slice(0, limit);
}
