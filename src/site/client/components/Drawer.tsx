import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon.js";

/**
 * A gaveta: do lado direito no computador e de baixo para cima no celular, com o fundo escurecido. Esc fecha, o foco
 * fica dentro e volta para onde estava ao fechar.
 */
export function Drawer({ open, onClose, label, children, onKey }: { open: boolean; onClose: () => void; label: string; children: ReactNode; onKey?: (event: KeyboardEvent) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    box.current?.querySelector<HTMLElement>("[data-close]")?.focus({ preventScroll: true });
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "Tab" && box.current) {
        const focusable = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled]),input,select,[tabindex='0']")];
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) (event.preventDefault(), last?.focus());
        else if (!event.shiftKey && document.activeElement === last) (event.preventDefault(), first?.focus());
      } else onKey?.(event);
    };
    document.addEventListener("keydown", keys);
    return () => {
      document.removeEventListener("keydown", keys);
      document.documentElement.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, [open, onClose, onKey]);
  if (!open) return null;
  // no body: dentro da página, um pai com transform (as animações de entrada) prenderia o "fixed" na largura do conteúdo
  return createPortal(
    <>
      <div className="fixed inset-0 z-60 animate-fade bg-black/35" onClick={onClose} aria-hidden="true" />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="win-pop fixed inset-x-0 bottom-0 z-61 flex max-h-[90dvh] animate-sheet flex-col overflow-hidden rounded-b-none p-2 pb-[env(safe-area-inset-bottom)] md:inset-x-auto md:top-3 md:right-3 md:bottom-3 md:max-h-none md:w-[460px] md:max-w-[calc(100vw-24px)] md:animate-slide md:rounded-win md:pb-2"
      >
        <button type="button" data-close className="icon-btn absolute top-3 right-3 z-2 bg-raised shadow-soft" aria-label="Fechar" onClick={onClose}>
          <Icon name="x" />
        </button>
        <div className="flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </>,
    document.body,
  );
}
