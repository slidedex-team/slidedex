import { useEffect, useState } from "react";
import { Icon } from "./Icon.js";
import { EmojiText } from "./Emoji.js";

/** Os avisos rápidos embaixo da tela ("Copiado", "Visual salvo", "Começou o evento"); o do evento tem um botão. */
interface Toast {
  id: number;
  text: string;
  icon?: string;
  img?: string;
  ms: number;
  action?: { label: string; run: () => void };
  out?: boolean;
}

let counter = 0;
const watchers = new Set<(toast: Toast) => void>();

export function toast(text: string, options: { icon?: string; img?: string; ms?: number; action?: Toast["action"] } = {}): void {
  const entry: Toast = { id: ++counter, text, ms: options.ms ?? 3400, ...(options.icon ? { icon: options.icon } : {}), ...(options.img ? { img: options.img } : {}), ...(options.action ? { action: options.action } : {}) };
  for (const watcher of watchers) watcher(entry);
}

export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    const add = (entry: Toast) => {
      setList((current) => [...current.slice(-2), entry]);
      window.setTimeout(() => setList((current) => current.map((item) => (item.id === entry.id ? { ...item, out: true } : item))), entry.ms);
      window.setTimeout(() => setList((current) => current.filter((item) => item.id !== entry.id)), entry.ms + 320);
    };
    watchers.add(add);
    return () => void watchers.delete(add);
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-[calc(var(--tab)+14px+env(safe-area-inset-bottom))] left-1/2 z-90 flex w-max max-w-[min(42rem,calc(100vw-32px))] -translate-x-1/2 flex-col items-center gap-2 md:bottom-6 [body:has([role=alertdialog])_&]:z-70" role="status" aria-live="polite">
      {list.map((item) => (
        <div key={item.id} className={"toast" + (item.out ? " out" : "")}>
          {item.img ? <img src={item.img} alt="" /> : item.icon ? <span className="ti"><Icon name={item.icon} /></span> : null}
          <span>
            <EmojiText text={item.text} />
          </span>
          {item.action ? (
            <button type="button" className="toast-act" onClick={item.action.run}>
              {item.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
