import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keyOf, shotScale, type Block, type Control, type Screen } from "../tutorial.js";
import { EmojiText } from "./Emoji.js";
import { Icon } from "./Icon.js";

/** O emoji do bot: o do Discord (<:nome:id>) vem do site; os outros são os em pixel. */
function BotEmoji({ emoji }: { emoji: string }) {
  const app = /^<a?:(\w+):\d+>$/.exec(emoji);
  return app ? <img className="px-emo" src={"/img/emoji/" + app[1] + ".png"} alt="" draggable={false} /> : <EmojiText text={emoji} />;
}

/** O texto do Discord numa linha: negrito, itálico, código, link e emojis. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(/\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`|\*([^*\s][^*]*)\*|\[([^\]]+)\]\((?:[^)]+)\)|<a?:\w+:\d+>/g)) {
    if (match.index! > last) out.push(<EmojiText key={last} text={text.slice(last, match.index)} />);
    const [whole, bold, under, code, italic, link] = match;
    const key = "m" + match.index;
    if (bold) out.push(<b key={key}>{inline(bold)}</b>);
    else if (under) out.push(<u key={key}>{inline(under)}</u>);
    else if (code) out.push(<code key={key}>{code}</code>);
    else if (italic) out.push(<i key={key}>{inline(italic)}</i>);
    else if (link) out.push(<span key={key} className="dc-link">{inline(link)}</span>);
    else out.push(<BotEmoji key={key} emoji={whole} />);
    last = match.index! + whole.length;
  }
  if (last < text.length) out.push(<EmojiText key={last} text={text.slice(last)} />);
  return out;
}

export function DiscordText({ text }: { text: string }) {
  return (
    <div className="dc-text">
      {text.split("\n").map((line, index) => {
        const [, mark = "", rest = line] = /^(-# |#{1,3} |> |[-*] )?(.*)$/.exec(line) ?? [];
        const kind = mark.startsWith("#") ? "dc-h" + mark.trim().length : mark === "-# " ? "dc-sub" : mark === "> " ? "dc-quote" : mark ? "dc-li" : "";
        return (
          <p key={index} className={rest ? kind : "dc-void"}>
            {rest ? inline(rest) : "\u00a0"}
          </p>
        );
      })}
    </div>
  );
}

const STYLES: Record<number, string> = { 1: "dc-blue", 2: "", 3: "dc-green", 4: "dc-red", 5: "" };

/** O menu de seleção do Discord: a lista abre por cima do cartão (no celular, sobe de baixo), sem empurrar nada. */
function SelectMenu({ control, target, bad, onPick }: { control: Extract<Control, { t: "select" }>; target: string | undefined; bad: string | undefined; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const wanted = control.options.find((option) => keyOf(control.id, option.value) === target);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    const esc = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    const list = box.current?.querySelector<HTMLElement>(".dc-options"), hot = list?.querySelector<HTMLElement>(".dc-hot");
    if (list && hot) list.scrollTop = hot.offsetTop - list.clientHeight / 2;
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const chosen = control.options.find((option) => option.on);
  const wrong = bad !== undefined && bad.startsWith(control.id + "=");
  return (
    <div ref={box} className="dc-select">
      <button type="button" className={"dc-pick" + (wanted && !open ? " dc-hot" : "") + (wrong ? " dc-bad" : "")} disabled={control.off} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="truncate">{chosen ? <EmojiText text={chosen.label} /> : <EmojiText text={control.hint} />}</span>
        <Icon name="chevron-down" />
      </button>
      {open ? (
        <div className="dc-options" role="listbox" aria-label={control.hint}>
          {control.options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option === chosen}
              className={option === wanted ? "dc-hot" : ""}
              onClick={() => {
                setOpen(false);
                onPick(option.value);
              }}
            >
              {option.emoji ? <BotEmoji emoji={option.emoji} /> : null}
              <span className="min-w-0">
                {option.label}
                {option.description ? <small>{option.description}</small> : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

type OnClick = (key: string, control: Control) => void;

function BlockView({ block, target, bad, onClick }: { block: Block; target: string | undefined; bad: string | undefined; onClick: OnClick }) {
  if (block.t === "text") return <DiscordText text={block.text} />;
  if (block.t === "line") return <hr />;
  if (block.t === "image") return null;
  return (
    <div className={"dc-row" + (block.items.every((control) => control.off) ? " off" : "")}>
      {block.items.map((control) =>
        control.t === "select" ? (
          <SelectMenu key={control.id} control={control} target={target} bad={bad} onPick={(value) => onClick(keyOf(control.id, value), control)} />
        ) : (
          <button
            key={control.id || control.url}
            type="button"
            disabled={control.off}
            className={"dc-btn " + (STYLES[control.style] ?? "") + (keyOf(control.id) === target ? " dc-hot" : "") + (keyOf(control.id) === bad ? " dc-bad" : "")}
            onClick={() => onClick(keyOf(control.id), control)}
          >
            {control.emoji ? <BotEmoji emoji={control.emoji} /> : null}
            {control.label ? <span>{control.label}</span> : null}
            {control.url ? <Icon name="arrow-right" /> : null}
          </button>
        ),
      )}
    </div>
  );
}

/** Daqui para cima a imagem fica do lado dos botões; menos que isso, em cima deles (como no celular). */
const SIDE_BY_SIDE = 820;
/** Ou quando a janela é bem mais larga do que alta (o celular deitado). */
const LYING = { width: 560, ratio: 1.8 };
const SIDE = 360;
const GAP = 14;

/** Quanto dá para apertar o que está em volta da imagem (styles/tutorial.css, data-tight); o último é só dos textos compridos. */
const TIGHT = { image: 2, text: 4 };
/** O que vem antes da imagem (o título da tela). */
const headOf = (screen: Screen) => screen.blocos.slice(0, Math.max(0, screen.blocos.findIndex((block) => block.t === "image" && block.file)));

/**
 * A resposta do bot como no Discord, do tamanho exato do espaço: a imagem ocupa o que sobra dos botões e, se não couber,
 * o texto e os botões vão apertando, então a tela inteira cabe sem rolar.
 */
export function DiscordScreen({ screen, telas, target, bad, onClick }: { screen: Screen; telas?: Record<string, Screen>; target?: string | undefined; bad?: string | undefined; onClick: OnClick }) {
  const card = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ wide: true, width: 0 });
  // os títulos das outras telas da aula ficam atrás, invisíveis: o mais alto guarda o lugar, e a imagem não sobe nem desce
  const heads = useMemo(() => [...new Map(Object.values(telas ?? {}).map((one) => [JSON.stringify(headOf(one)), headOf(one)])).values()], [telas]);
  const at = screen.blocos.findIndex((block) => block.t === "image" && block.file);
  const image = at < 0 ? undefined : (screen.blocos[at] as Extract<Block, { t: "image" }>);
  const before = headOf(screen), after = screen.blocos.slice(at + 1);
  const w = image?.w ?? 720, h = image?.h ?? 480;
  useLayoutEffect(() => {
    const measure = () => {
      const box = card.current;
      if (!box) return;
      const style = getComputedStyle(box);
      const inner = { w: box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), h: box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) };
      const wide = inner.w >= SIDE_BY_SIDE || (inner.w >= LYING.width && inner.w > inner.h * LYING.ratio);
      const top = head.current ? head.current.offsetHeight + GAP : 0;
      const tries: { tight: number; width: number; fits: boolean }[] = [];
      for (let tight = 0; tight <= (image ? TIGHT.image : TIGHT.text); tight++) {
        box.dataset.tight = String(tight);
        const stack = side.current?.offsetHeight ?? 0;
        const space = wide ? { w: inner.w - Math.min(SIDE, inner.w * 0.5) - GAP, h: inner.h - top } : { w: inner.w, h: inner.h - top - stack - GAP };
        const width = image ? Math.round(w * shotScale(space, { w, h }, window.devicePixelRatio || 1) * 100) / 100 : 0;
        const fits = !image || wide ? stack <= inner.h - top : (width * h) / w <= space.h;
        tries.push({ tight, width, fits });
        if (fits && (!image || wide || width >= inner.w * 0.6)) break;
      }
      const best = tries.reduce((a, b) => (Number(b.fits) - Number(a.fits) || b.width - a.width || (b.fits ? 0 : 1)) > 0 ? b : a);
      box.dataset.tight = String(best.tight);
      setFit((old) => (old.wide === wide && old.width === best.width ? old : { wide, width: best.width }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    for (const node of [card.current, head.current, side.current]) if (node) watch.observe(node);
    return () => watch.disconnect();
  }, [screen, w, h, fit]);
  const list = (blocks: Block[]) => blocks.map((block, index) => <BlockView key={index} block={block} target={target} bad={bad} onClick={onClick} />);
  return (
    <div ref={card} className={"dc-card" + (image ? (fit.wide ? " wide" : " tall") : screen.blocos.length > 3 ? " text long" : " text")} style={screen.cor === undefined ? undefined : { borderLeftColor: "#" + screen.cor.toString(16).padStart(6, "0") }}>
      {before.length ? (
        <div ref={head} className="dc-head">
          <div>{list(before)}</div>
          {heads.map((blocks, index) => (
            <div key={index} className="invisible" aria-hidden="true">
              {list(blocks)}
            </div>
          ))}
        </div>
      ) : null}
      <div className="dc-body">
        {image ? <img className="dc-image" src={"/img/tutorial/" + image.file} alt={image.alt} style={{ width: fit.width || undefined, aspectRatio: w + " / " + h }} draggable={false} /> : null}
        <div className="dc-side">
          <div ref={side} className="dc-stack">
            {list(after)}
          </div>
        </div>
      </div>
    </div>
  );
}
