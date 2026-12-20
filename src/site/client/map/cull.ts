/** O pedaço do mapa (em pixels do mapa) que aparece na tela, com uma folga em pixels da tela em volta. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function screenBox(cam: { tx: number; ty: number; zoom: number; vw: number; vh: number }, margin: number): Box {
  const pad = margin / cam.zoom;
  return { x0: -cam.tx / cam.zoom - pad, y0: -cam.ty / cam.zoom - pad, x1: (cam.vw - cam.tx) / cam.zoom + pad, y1: (cam.vh - cam.ty) / cam.zoom + pad };
}

export const inBox = (rect: Rect, box: Box): boolean => rect.x + rect.w > box.x0 && rect.x < box.x1 && rect.y + rect.h > box.y0 && rect.y < box.y1;
