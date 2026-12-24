import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { keyOf, type Block, type Control, type Screen } from "../tutorial.js";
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
          <p key={index} className={kind}>
            {rest ? inline(rest) : "\u00a0"}
          </p>
        );
      })}
    </div>
  );
}

const STYLES: Record<number, string> = { 1: "dc-blue", 2: "", 3: "dc-green", 4: "dc-red", 5: "" };

/** O menu de seleção do Discord: abre embaixo, com a opção que a aula pede piscando. */
function SelectMenu({ control, target, onPick }: { control: Extract<Control, { t: "select" }>; target: string | undefined; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const wanted = control.options.find((option) => keyOf(control.id, option.value) === target);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => !box.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    box.current?.querySelector(".dc-hot")?.scrollIntoView({ block: "nearest" });
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const chosen = control.options.find((option) => option.on);
  return (
    <div ref={box} className="dc-select" onKeyDown={(event) => event.key === "Escape" && setOpen(false)}>
      <button type="button" className={"dc-pick" + (wanted && !open ? " dc-hot" : "")} disabled={control.off} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{chosen ? chosen.label : control.hint}</span>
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
              <span>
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

function BlockView({ block, target, onClick }: { block: Block; target: string | undefined; onClick: (key: string, control: Control) => void }) {
  if (block.t === "text") return <DiscordText text={block.text} />;
  if (block.t === "line") return <hr />;
  if (block.t === "image") return block.file ? <img className="dc-image" src={"/img/tutorial/" + block.file} alt={block.alt} width={block.w} height={block.h} draggable={false} /> : null;
  return (
    <div className="dc-row">
      {block.items.map((control) =>
        control.t === "select" ? (
          <SelectMenu key={control.id} control={control} target={target} onPick={(value) => onClick(keyOf(control.id, value), control)} />
        ) : (
          <button
            key={control.id || control.url}
            type="button"
            disabled={control.off}
            aria-label={control.label ? undefined : NAMES[control.id.split(":").pop() ?? ""]}
            className={"dc-btn " + (STYLES[control.style] ?? "") + (keyOf(control.id) === target ? " dc-hot" : "")}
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
const NAMES: Record<string, string> = { up: "Andar para cima", down: "Andar para baixo", left: "Andar para a esquerda", right: "Andar para a direita" };

/** A resposta do bot como aparece no Discord: a caixa com a faixa colorida, a imagem, os menus e os botões. */
export function DiscordScreen({ screen, target, onClick }: { screen: Screen; target?: string | undefined; onClick: (key: string, control: Control) => void }) {
  return (
    <div className="dc-card" style={screen.cor === undefined ? undefined : { borderLeftColor: "#" + screen.cor.toString(16).padStart(6, "0") }}>
      {screen.blocos.map((block, index) => (
        <Fragment key={index}>
          <BlockView block={block} target={target} onClick={onClick} />
        </Fragment>
      ))}
    </div>
  );
}

/** Uma mensagem do bot: o avatar, o nome e a resposta. */
export function DiscordMessage({ children }: { children: ReactNode }) {
  return (
    <div className="dc-msg">
      <span className="dc-av" aria-hidden="true">
        <span className="ball" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="dc-name">
          SlideDex <span className="dc-app">APP</span>
        </p>
        {children}
      </div>
    </div>
  );
}
