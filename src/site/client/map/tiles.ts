/** Os blocos de uma vista do mapa: só os que aparecem, no nível de detalhe do zoom, com o mapa inteiro em poucos blocos por baixo. */
export interface TileView {
  id: string;
  width: number;
  height: number;
  v?: string;
  tiles?: { size: number; levels: { w: number; h: number }[] };
}

export interface TileCamera {
  tx: number;
  ty: number;
  zoom: number;
  vw: number;
  vh: number;
}

export function tileLevel(view: TileView, zoom: number): number {
  const coarsest = view.tiles!.levels.length - 1;
  const density = zoom * (window.devicePixelRatio || 1);
  return Math.max(0, Math.min(coarsest, Math.floor(Math.log2(1 / density) + 1e-6)));
}

/** O bloco que mudou (história nova) troca só depois que a imagem nova carregou: o antigo fica na tela até lá, sem piscar. */
function swapWhenReady(node: HTMLImageElement, src: string): void {
  node.dataset.next = src;
  const next = new Image();
  next.src = src;
  void next
    .decode()
    .catch(() => undefined)
    .then(() => {
      if (node.dataset.next !== src) return;
      delete node.dataset.next;
      node.src = src;
    });
}

/**
 * Atualiza a camada de blocos (layer) para a câmera: cria os que faltam, troca o endereço dos que mudaram e tira os que
 * saíram da tela. O nível mais grosso fica sempre por baixo, então nunca aparece buraco enquanto os detalhados carregam.
 */
export function updateTiles(layer: HTMLElement, nodes: Map<string, HTMLImageElement>, view: TileView, cam: TileCamera, url: (level: number, x: number, y: number) => string, onError?: () => void): void {
  const tiles = view.tiles;
  if (!tiles) {
    layer.replaceChildren();
    nodes.clear();
    return;
  }
  const coarsest = tiles.levels.length - 1;
  const level = tileLevel(view, cam.zoom);
  const want = new Set<string>();
  const add = (lv: number, visibleOnly: boolean) => {
    const size = tiles.size;
    const { w, h } = tiles.levels[lv]!;
    const sx = view.width / w;
    const sy = view.height / h;
    const cols = Math.ceil(w / size);
    const rows = Math.ceil(h / size);
    let [x0, x1, y0, y1] = [0, cols - 1, 0, rows - 1];
    if (visibleOnly) {
      const margin = size * sx * 0.5;
      x0 = Math.max(0, Math.floor((-cam.tx / cam.zoom - margin) / (size * sx)));
      x1 = Math.min(cols - 1, Math.floor(((cam.vw - cam.tx) / cam.zoom + margin) / (size * sx)));
      y0 = Math.max(0, Math.floor((-cam.ty / cam.zoom - margin) / (size * sy)));
      y1 = Math.min(rows - 1, Math.floor(((cam.vh - cam.ty) / cam.zoom + margin) / (size * sy)));
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const key = lv + "/" + x + "_" + y;
        want.add(key);
        const src = url(lv, x, y);
        const known = nodes.get(key);
        if (known) {
          if (known.getAttribute("src") !== src && known.dataset.next !== src) swapWhenReady(known, src);
          continue;
        }
        const node = document.createElement("img");
        node.className = "mt" + (lv === 0 ? " full" : "");
        node.alt = "";
        node.draggable = false;
        node.decoding = "async";
        node.style.cssText = "left:" + x * size * sx + "px;top:" + y * size * sy + "px;width:" + Math.min(size, w - x * size) * sx + "px;height:" + Math.min(size, h - y * size) * sy + "px;z-index:" + (lv === coarsest ? 0 : 1);
        if (onError) node.addEventListener("error", onError);
        node.src = src;
        layer.append(node);
        nodes.set(key, node);
      }
    }
  };
  add(coarsest, false);
  if (level !== coarsest) add(level, true);
  for (const [key, node] of nodes) {
    if (want.has(key)) continue;
    node.remove();
    nodes.delete(key);
  }
}
