import type { ReactNode } from "react";
import { Button } from "./Button.js";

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

/** Uma ficha que não abriu: ela não existe (404), ou o site não respondeu e dá para tentar de novo. */
export function Missing({ title, status, reload, action, children }: { title: string; status: number; reload: () => Promise<void>; action: ReactNode; children: ReactNode }) {
  if (status === 404) return <EmptyState title={title} action={action}>{children}</EmptyState>;
  return (
    <EmptyState title="Não deu para abrir" action={<Button icon="refresh-cw" onClick={() => void reload()}>Tentar de novo</Button>}>
      {children}
    </EmptyState>
  );
}
