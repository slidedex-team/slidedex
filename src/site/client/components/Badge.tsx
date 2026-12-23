import type { ReactNode } from "react";
import { boot } from "../boot.js";
import { Link } from "../router.js";
import { Icon } from "./Icon.js";

/** Uma etiqueta pequena (título, "Jogando agora", "Batalha dupla"). */
export function Tag({ children, color, icon }: { children: ReactNode; color?: "red" | "green" | "amber"; icon?: string }) {
  return (
    <span className={"tag" + (color ? " " + color : "")}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </span>
  );
}

/** O tipo do Pokémon: o ícone do bot (FOGO, ÁGUA…) ou, sem ele, a etiqueta colorida. Leva aos golpes do tipo. */
export function TypeBadge({ type, small, link = true }: { type: string; small?: boolean; link?: boolean }) {
  const info = boot.config.tipos[type];
  if (!info) return null;
  const [width, height] = small ? [48, 18] : [64, 24];
  const inner = info.icone ? (
    <img className="block" src={"https://cdn.discordapp.com/emojis/" + info.icone + ".png?size=128"} alt={info.nome} data-tip={info.nome} width={width} height={height} loading="lazy" />
  ) : (
    <span className="type" style={{ ["--c" as string]: info.cor }}>
      {info.nome}
    </span>
  );
  const className = "inline-block leading-none align-middle hover:brightness-110";
  return link ? (
    <Link to={"/golpes?tipo=" + type} className={className}>
      {inner}
    </Link>
  ) : (
    <span className={className}>{inner}</span>
  );
}

/** A insígnia da região (1 a 8) do sprite do cartão de treinador. */
export function BadgeIcon({ index, size = 26, owned = true, hoenn = false }: { index: number; size?: number; owned?: boolean; hoenn?: boolean }) {
  return <span className={"bdg" + (hoenn ? " hoenn" : "") + (owned ? "" : " no")} role="img" aria-label={"Insígnia " + index} style={{ ["--n" as string]: index - 1, ["--s" as string]: size + "px" }} />;
}

/** O preço em pokédólares. */
export function Price({ value }: { value: number | null }) {
  return value ? (
    <span className="price">
      <Icon name="coins" />
      <span>₽{value.toLocaleString("pt-BR")}</span>
    </span>
  ) : (
    <span className="price off">Não vende</span>
  );
}
