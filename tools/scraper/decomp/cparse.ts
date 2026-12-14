export type Defines = Map<string, number>;

export function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
}

const SAFE_EXPRESSION = /^[\d\s+\-*/()<>|&^~x.a-fA-F]+$/;

export function evaluate(expression: string, defines: Defines): number | undefined {
  let substituted = expression.trim();
  if (/^-?\d+$/.test(substituted)) return Number(substituted);
  substituted = substituted.replace(/\b[A-Za-z_]\w*\b/g, (identifier) => {
    if (/^0x[0-9a-fA-F]+$/.test(identifier)) return identifier;
    const value = defines.get(identifier);
    return value === undefined ? "@" : String(value);
  });
  if (substituted.includes("@") || !SAFE_EXPRESSION.test(substituted)) return undefined;
  const result = Function(`"use strict"; return (${substituted});`)() as unknown;
  return typeof result === "number" && Number.isFinite(result) ? Math.trunc(result) : undefined;
}

export function parseDefines(source: string, into: Defines = new Map()): Defines {
  const pattern = /^[ \t]*#define[ \t]+([A-Za-z_]\w*)[ \t]+(.+?)[ \t]*$|\benum\b[^{;]*\{([^}]*)\}/gm;
  for (const match of stripComments(source).matchAll(pattern)) {
    const [, name, body, enumBody] = match;
    if (enumBody === undefined) {
      const value = evaluate(body!, into);
      if (value !== undefined) into.set(name!, value);
      continue;
    }
    let next = 0;
    for (const member of splitTopLevel(enumBody)) {
      const [memberName, explicit] = member.split("=").map((part) => part.trim());
      if (!memberName || !/^[A-Za-z_]\w*$/.test(memberName)) continue;
      const value = explicit !== undefined ? evaluate(explicit, into) : next;
      if (value === undefined) continue;
      into.set(memberName, value);
      next = value + 1;
    }
  }
  return into;
}

export function invertDefines(defines: Defines, prefix: string): Map<number, string> {
  const inverted = new Map<number, string>();
  for (const [name, value] of defines) {
    if (name.startsWith(prefix) && !inverted.has(value)) inverted.set(value, name);
  }
  return inverted;
}

function matchingBrace(source: string, open: number): number {
  let depth = 0;
  let inString = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return i;
  }
  throw new Error("Chave sem fechamento no código C");
}

export function splitTopLevel(body: string, separator = ","): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inString = false;
  let current = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (inString) {
      current += ch;
      if (ch === "\\") current += body[++i] ?? "";
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{" || ch === "(") depth++;
    else if (ch === "}" || ch === ")") depth--;
    if (ch === separator && depth === 0) {
      if (current.trim()) parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

export function arrayBody(source: string, arrayName: string): string {
  const clean = stripComments(source);
  const start = new RegExp(`\\b${arrayName}\\s*\\[[^\\]]*\\](?:\\s*\\[[^\\]]*\\])*\\s*=\\s*\\{`).exec(clean);
  if (!start) throw new Error(`Array ${arrayName} não encontrado`);
  const open = start.index + start[0].length - 1;
  return clean.slice(open + 1, matchingBrace(clean, open));
}

export function parseDesignatedArray(source: string, arrayName: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const part of splitTopLevel(arrayBody(source, arrayName))) {
    const match = /^\[\s*([^\]]+?)\s*\]\s*=\s*([\s\S]+)$/.exec(part);
    if (match) entries.set(match[1]!, match[2]!.trim());
  }
  return entries;
}

export function unwrapBraces(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("{") && trimmed.endsWith("}") ? trimmed.slice(1, -1) : trimmed;
}

export function parseStruct(value: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const part of splitTopLevel(unwrapBraces(value))) {
    const match = /^\.(\w+)\s*=\s*([\s\S]+)$/.exec(part);
    if (match) fields[match[1]!] = match[2]!.trim();
  }
  return fields;
}

export function parseList(value: string): string[] {
  return splitTopLevel(unwrapBraces(value));
}

export function parseCString(value: string): string {
  const match = /_\(\s*"((?:[^"\\]|\\.)*)"\s*\)/.exec(value) ?? /^"((?:[^"\\]|\\.)*)"$/.exec(value.trim());
  if (!match) throw new Error(`String C inválida: ${value}`);
  return match[1]!.replace(/\\n|\\l|\\p/g, " ").replace(/\s+/g, " ").trim();
}

export function parseStaticStrings(source: string): Map<string, string> {
  const strings = new Map<string, string>();
  for (const match of stripComments(source).matchAll(/(?:static\s+)?const\s+u8\s+(\w+)\[\]\s*=\s*(_\("(?:[^"\\]|\\.)*"\))\s*;/g)) {
    strings.set(match[1]!, parseCString(match[2]!));
  }
  return strings;
}
