import { useEffect, useState } from "react";
import { Icon } from "./Icon.js";

/** Os avisos rápidos embaixo da tela ("Copiado", "Visual salvo"). */
interface Toast {
  id: number;
  text: string;
  icon?: string;
  img?: string;
  out?: boolean;
}

let counter = 0;
const watchers = new Set<(toast: Toast) => void>();

export function toast(text: string, options: { icon?: string; img?: string; ms?: number } = {}): void {
  const entry: Toast = { id: ++counter, text, ...(options.icon ? { icon: options.icon } : {}), ...(options.img ? { img: options.img } : {}) };
  for (const watcher of watchers) watcher(entry);
}

export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    const add = (entry: Toast) => {
      setList((current) => [...current.slice(-2), entry]);
      window.setTimeout(() => setList((current) => current.map((item) => (item.id === entry.id ? { ...item, out: true } : item))), 3400);
      window.setTimeout(() => setList((current) => current.filter((item) => item.id !== entry.id)), 3720);
    };
    watchers.add(add);
    return () => void watchers.delete(add);
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-[calc(var(--tab)+14px+env(safe-area-inset-bottom))] left-1/2 z-90 flex w-max max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col items-center gap-2 md:bottom-6" role="status" aria-live="polite">
      {list.map((item) => (
        <div key={item.id} className={"toast" + (item.out ? " out" : "")}>
          {item.img ? <img src={item.img} alt="" /> : item.icon ? <span className="ti"><Icon name={item.icon} /></span> : null}
          <span>{item.text}</span>
        </div>
      ))}
    </div>
  );
}
