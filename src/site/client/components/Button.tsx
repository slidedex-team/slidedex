import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { Icon } from "./Icon.js";

type Variant = "red" | "ink" | "ghost" | "float" | "discord";
type Size = "m" | "s" | "xs";

interface Common {
  variant?: Variant;
  size?: Size;
  icon?: string;
  /** a fonte do jogo (os botões grandes, como no menu) */
  game?: boolean;
  children?: ReactNode;
}

const classes = ({ variant = "ghost", size = "m", game }: Common, extra = "") =>
  ["btn", "btn-" + variant, size === "s" ? "btn-s" : size === "xs" ? "btn-xs" : "", game ? "btn-game" : "", extra].filter(Boolean).join(" ");

/** O botão do jogo (a caixinha de pixel); com href vira link. */
export function Button({ variant, size, icon, game, children, className, ...rest }: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={classes({ variant, size, game }, className)} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </button>
  );
}

export function ButtonLink({ variant, size, icon, game, children, className, ...rest }: Common & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a className={classes({ variant, size, game }, className)} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {children}
    </a>
  );
}
