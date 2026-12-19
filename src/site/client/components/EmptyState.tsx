import type { ReactNode } from "react";

/** A tela vazia (nada encontrado, precisa entrar, deu erro), com o que fazer. */
export function EmptyState({ title, children, action, art }: { title: string; children?: ReactNode; action?: ReactNode; art?: ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-5 py-16 text-center text-ink-2 md:py-24" role="status">
      {art ? <div className="mb-3 flex justify-center">{art}</div> : null}
      <p className="pixel-2 text-ink">{title}</p>
      {children ? <p className="mt-2">{children}</p> : null}
      {action ? <div className="mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
