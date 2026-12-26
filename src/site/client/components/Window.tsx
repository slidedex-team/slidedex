import type { HTMLAttributes, ReactNode } from "react";

/** A janela do menu do jogo (a moldura do FireRed): as caixas grandes das telas. */
export function Window({ className = "", children, as: Tag = "section", ...rest }: HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "aside" | "article" }) {
  return (
    <Tag className={"win min-w-0 p-4 md:px-6 md:py-5 " + className} {...rest}>
      {children}
    </Tag>
  );
}

/** O título de uma caixa: a seta do menu e o texto na fonte do jogo. */
export function Heading({ children, className = "", level = 2, id }: { children: ReactNode; className?: string; level?: 2 | 3; id?: string }) {
  const Tag = level === 2 ? "h2" : "h3";
  return (
    <Tag id={id} className={"menu-arrow mb-3 flex items-center " + (level === 2 ? "pixel-2 " : "pixel-1 ") + className}>
      {children}
    </Tag>
  );
}

/** O cabeçalho de uma tela: o título grande, a linha de baixo e, do lado, as abas ou ações. */
export function PageHeader({ title, children, aside }: { title: ReactNode; children?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="flex flex-col items-start justify-between gap-x-6 gap-y-4 lg:flex-row lg:items-end pt-6 pb-5 md:pt-11 md:pb-7">
      <div className="min-w-0">
        <h1>{title}</h1>
        {children ? <p className="mt-2 text-read text-ink-2">{children}</p> : null}
      </div>
      {aside ? <div className="max-w-full lg:shrink-0">{aside}</div> : null}
    </header>
  );
}

/** A coluna do site (a largura e as margens de cada tela). */
export function Page({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={"mx-auto w-full max-w-[1240px] animate-enter px-4 pb-14 sm:px-6 md:px-7 md:pb-22 " + className}>{children}</div>;
}
