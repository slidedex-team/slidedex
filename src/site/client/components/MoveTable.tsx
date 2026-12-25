import { Link } from "../router.js";
import type { MoveRow } from "../types.js";
import { TypeBadge } from "./Badge.js";

const none = <span className="text-ink-3" aria-label="nenhum">–</span>;

/**
 * Os golpes numa tabela (no computador e no tablet) que vira cartões no celular: nada de rolar de lado. A primeira
 * coluna é o nível, a TM ou nada.
 */
export function MoveTable({ rows, first }: { rows: { first?: string; firstHref?: string; golpe: MoveRow }[]; first?: string }) {
  const cell = "border-b-2 border-line px-2 py-1.5 align-middle";
  const head = "border-b-2 border-line px-2 py-2.5 text-left pixel-1 text-ink-2 whitespace-nowrap";
  return (
    <>
      <table className="hidden w-full border-collapse text-read sm:table">
        <thead>
          <tr>
            {first !== undefined ? <th className={head}>{first}</th> : null}
            <th className={head}>Golpe</th>
            <th className={head}>Tipo</th>
            <th className={head}>Categoria</th>
            <th className={head + " text-right"}>Poder</th>
            <th className={head + " text-right"}>Precisão</th>
            <th className={head + " text-right"}>PP</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ first: lead, firstHref, golpe }, index) => (
            <tr key={golpe.slug + index} className="hover:bg-bg-2 [&:last-child>td]:border-b-0">
              {first !== undefined ? <td className={cell + " whitespace-nowrap tnum"}>{lead ? firstHref ? <Link to={firstHref} className="font-semibold hover:text-red">{lead}</Link> : lead : none}</td> : null}
              <td className={cell}>
                <Link to={"/golpes/" + golpe.slug} className="font-semibold hover:text-red">
                  {golpe.nome}
                </Link>
              </td>
              <td className={cell}>{golpe.tipo ? <TypeBadge type={golpe.tipo} small /> : null}</td>
              <td className={cell}>{golpe.categoria}</td>
              <td className={cell + " text-right tnum"}>{golpe.poder ?? none}</td>
              <td className={cell + " text-right tnum"}>{golpe.precisao ? golpe.precisao + "%" : none}</td>
              <td className={cell + " text-right tnum"}>{golpe.pp ?? none}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="grid gap-2 sm:hidden">
        {rows.map(({ first: lead, golpe }, index) => (
          <li key={golpe.slug + index}>
            <Link to={"/golpes/" + golpe.slug} className="box flex min-h-11 items-center gap-3 bg-raised px-3 py-2 max-[22.5rem]:gap-2 max-[22.5rem]:px-2">
              {first !== undefined ? <span className="w-12 shrink-0 pixel-1 text-ink-2 max-[22.5rem]:w-8">{lead ?? "–"}</span> : null}
              <span className="min-w-0 flex-1">
                <b className="block text-read">{golpe.nome}</b>
                <span className="text-label text-ink-2">
                  {golpe.categoria}
                  {golpe.poder ? " · Poder " + golpe.poder : ""}
                  {golpe.precisao ? " · " + golpe.precisao + "%" : ""}
                  {golpe.pp ? " · PP " + golpe.pp : ""}
                </span>
              </span>
              {golpe.tipo ? <TypeBadge type={golpe.tipo} small link={false} /> : null}
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
