import type { CSSProperties, ReactNode } from "react";

/**
 * O que aparece enquanto a tela carrega: o Skeleton tem o mesmo formato e tamanho do conteúdo que vai chegar (nada de um
 * texto provisório que depois troca por outro, nem a página pulando), e o Spinner (a Poké Ball girando) marca as ações.
 */
type Variant = "text" | "circle" | "rect" | "card";

const SHAPES: Record<Variant, string> = {
  text: "h-[0.9em] rounded",
  circle: "rounded-full",
  rect: "rounded-md",
  card: "rounded-[var(--radius-pixel)] border-2 border-line-2",
};

export function Skeleton({ variant = "text", className = "", style }: { variant?: Variant; className?: string; style?: CSSProperties }) {
  const display = /(^|\s)(inline-block|hidden|flex|grid)(\s|$)/.test(className) ? "" : "block ";
  return <span aria-hidden="true" className={"skel " + display + SHAPES[variant] + " " + className} style={style} />;
}

/** Algumas linhas de texto (a última mais curta, como um parágrafo de verdade). */
export function SkeletonText({ lines = 2, className = "" }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={"flex flex-col gap-2 " + className}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={index === lines - 1 && lines > 1 ? "w-3/5" : "w-full"} />
      ))}
    </span>
  );
}

/** A área que está carregando (avisa o leitor de tela uma vez, o resto é só desenho). */
export function Loading({ children, label = "Carregando", className = "" }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={"late " + className}>
      <span className="sr-only">{label}…</span>
      {children}
    </div>
  );
}

/** A Poké Ball do jogo girando, sempre num múltiplo dos 18 pixels dela: para as ações (salvar, entrar, atualizar) e o mapa abrindo. */
export function Spinner({ size = 20, label, className = "" }: { size?: number; label?: string; className?: string }) {
  return (
    <span role={label ? "status" : undefined} className={"inline-flex items-center gap-2 " + className}>
      <span aria-hidden="true" className="spinner" style={{ ["--s" as string]: Math.max(1, Math.round(size / 18)) * 18 + "px" }} />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  );
}

/** O cabeçalho de uma tela carregando: o título e a linha de baixo. */
export function HeaderSkeleton({ title, aside }: { title?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="flex flex-col items-start justify-between gap-x-6 gap-y-4 lg:flex-row lg:items-end pt-6 pb-5 md:pt-11 md:pb-7">
      <div className="w-full min-w-0 lg:flex-1">
        {title ? <h1>{title}</h1> : <Skeleton className="h-8 w-56 md:h-12 md:w-80" />}
        <Skeleton className="mt-3 h-4 w-full max-w-md" />
      </div>
      {aside ? <div className="max-w-full lg:shrink-0">{aside}</div> : null}
    </header>
  );
}

/** Uma grade de cartões iguais (as listas). */
export function CardGrid({ count, className, item }: { count: number; className: string; item: string }) {
  return (
    <div className={className}>
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} variant="card" className={item} />
      ))}
    </div>
  );
}

/** A página de um Pokémon, golpe, item ou NPC carregando: o voltar, a arte, o título e as caixas. */
export function DetailSkeleton({ art = true, tiles = 0 }: { art?: boolean; tiles?: number }) {
  return (
    <Loading className="mx-auto w-full max-w-[1240px] px-4 pt-5 pb-14 sm:px-6 md:px-7 md:pt-8">
      <Skeleton variant="rect" className="mb-5 h-11 w-40" />
      <section className={"mb-7 grid grid-cols-1 items-center gap-4 md:gap-9 " + (art ? "md:grid-cols-[240px_minmax(0,1fr)]" : "")}>
        {art ? <Skeleton variant="card" className="mx-auto aspect-square w-full max-w-55 md:max-w-none" /> : null}
        <div className="min-w-0">
          <Skeleton className="mb-3 h-4 w-24" />
          <Skeleton className="h-8 w-64 max-w-full md:h-12" />
          <Skeleton className="mt-3 h-4 w-40" />
          <span className="mt-4 flex gap-2">
            <Skeleton variant="rect" className="h-6 w-16" />
            <Skeleton variant="rect" className="h-6 w-16" />
          </span>
          <SkeletonText lines={2} className="mt-5 max-w-xl" />
        </div>
      </section>
      {tiles ? <CardGrid count={tiles} className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" item="h-18" /> : null}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton variant="card" className="h-64" />
        <Skeleton variant="card" className="h-64" />
      </div>
    </Loading>
  );
}

/** A fileira de chips (os filtros que dependem dos dados). */
export function ChipsSkeleton({ count }: { count: number }) {
  return (
    <span aria-hidden="true" className="flex basis-full flex-wrap gap-1.5">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} variant="rect" className={"h-9 rounded-lg " + (index % 3 === 0 ? "w-28" : index % 3 === 1 ? "w-20" : "w-24")} />
      ))}
    </span>
  );
}
