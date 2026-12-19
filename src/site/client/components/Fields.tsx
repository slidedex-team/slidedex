import type { ChangeEvent, ReactNode } from "react";
import { Icon } from "./Icon.js";

/** O campo de busca das listas. */
export function SearchInput({ value, onChange, placeholder, className = "", autoFocus, id }: { value: string; onChange: (value: string) => void; placeholder: string; className?: string; autoFocus?: boolean; id?: string }) {
  return (
    <label className={"input " + className}>
      <Icon name="search" />
      <input id={id} type="search" value={value} placeholder={placeholder} aria-label={placeholder} autoComplete="off" autoFocus={autoFocus} onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)} />
      {value ? (
        <button type="button" className="-mr-2 grid size-9 place-items-center rounded-md text-ink-3 hover:text-ink" aria-label="Limpar a busca" onClick={() => onChange("")}>
          <Icon name="x" />
        </button>
      ) : null}
    </label>
  );
}

/** Uma lista de escolha (lugar, classe, tipo, categoria). */
export function Select({ value, onChange, label, options, className = "" }: { value: string; onChange: (value: string) => void; label: string; options: { id: string; nome: string }[]; className?: string }) {
  return (
    <select className={"select " + className} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.nome}
        </option>
      ))}
    </select>
  );
}

/** O interruptor do jogo ("Só os que dá para pegar no jogo"). */
export function Toggle({ checked, onChange, children, disabled }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode; disabled?: boolean }) {
  return (
    <label className="toggle">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  );
}

/** Um filtro em chips (o tipo, o bolso, o grupo do "Acontecendo"); no celular a fila rola de lado sem vazar da tela. */
export function ChipGroup<T extends string>({ items, value, onChange, label, className = "" }: { items: { id: T; label: ReactNode; icon?: string; count?: number; color?: string }[]; value: T; onChange: (id: T) => void; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={"-mx-4 flex scrollbar-none gap-1.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 " + className}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={"chip " + (item.color ? "aria-pressed:bg-(--c)! aria-pressed:text-white! aria-pressed:shade-top aria-pressed:[&>i]:bg-white" : "")}
          style={item.color ? { ["--c" as string]: item.color } : undefined}
          aria-pressed={item.id === value}
          onClick={() => onChange(item.id)}
        >
          {item.color ? <i className="size-2 rounded-full bg-(--c)" /> : null}
          {item.icon ? <Icon name={item.icon} /> : null}
          {item.label}
          {item.count !== undefined ? <span className="count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
