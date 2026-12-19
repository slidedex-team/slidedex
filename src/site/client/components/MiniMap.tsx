import { useEffect, useRef } from "react";
import { createMini, type MiniMap as Mini } from "../map/mini.js";
import type { MapMeta } from "../types.js";

/**
 * O mapa pequeno (início, perfil, entrar): os mesmos blocos e bonecos do mapa grande, seguindo alguém. O desenho é o
 * imperativo de client/map/mini.ts; aqui ele só nasce e morre com a tela.
 */
export function MiniMap({ meta, focus, follow, names = true, className = "" }: { meta: MapMeta | undefined; focus?: { view: string; x: number; y: number } | null; follow?: string | null; names?: boolean; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const mini = useRef<Mini | null>(null);
  useEffect(() => {
    if (!meta || !root.current) return;
    const map = createMini(root.current, meta, { zoom: 2, names });
    mini.current = map;
    map.focus(meta.region, meta.inicio.x, meta.inicio.y);
    return () => {
      map.destroy();
      mini.current = null;
    };
  }, [meta, names]);
  const target = focus ? focus.view + ":" + Math.round(focus.x) + ":" + Math.round(focus.y) : "";
  useEffect(() => {
    if (!mini.current || !focus) return;
    mini.current.focus(focus.view, focus.x, focus.y);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, meta]);
  useEffect(() => {
    mini.current?.follow(follow ?? null);
  }, [follow, meta]);
  return <div ref={root} className={"mini-map absolute inset-0 overflow-hidden bg-grass " + className} aria-hidden="true" />;
}
