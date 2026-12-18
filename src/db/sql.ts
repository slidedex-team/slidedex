import { sql, type SQL } from "drizzle-orm";

/** O valor se for uma lista JSON, senão a lista vazia (o json_array_elements do Postgres falha com outra coisa; o json_each do SQLite só não devolvia nada). */
export function jsonArray(value: SQL): SQL {
  return sql`(CASE WHEN json_typeof(${value}) = 'array' THEN ${value} ELSE '[]'::json END)`;
}
