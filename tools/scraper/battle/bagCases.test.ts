import assert from "node:assert/strict";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { parseDiscPaletteOffsets, parseMenuInfoIcons } from "./bagCases.js";
import { decodeIndexedPng } from "./gba.js";

test("parseDiscPaletteOffsets lê sTMSpritePaletteOffsetByType", () => {
  const offsets = parseDiscPaletteOffsets(`static const u16 sTMSpritePaletteOffsetByType[NUMBER_OF_MON_TYPES] = {
    [TYPE_NORMAL]   = 0x000,
    [TYPE_FIRE]     = 0x010,
    [TYPE_DRAGON]   = 0x100
};`);
  assert.deepEqual([...offsets], [["normal", 0], ["fire", 16], ["dragon", 256]]);
});

test("parseMenuInfoIcons separa ícones de tipo (TYPE_X + 1) e rótulos (MENU_INFO_ICON_X)", () => {
  const icons = parseMenuInfoIcons(`static const struct MoveMenuInfoIcon sMenuInfoIcons[] =
{   // { width, height, offset }
    [MENU_INFO_ICON_CAUGHT] = { 12, 12, 0x00 },
    [TYPE_NORMAL + 1]   = { 32, 12, 0x20 },
    [MENU_INFO_ICON_POWER]     = { 40, 12, 0xC0 },
};`);
  assert.deepEqual(icons.get("normal"), { width: 32, height: 12, offset: 0x20 });
  assert.deepEqual(icons.get("icon:power"), { width: 40, height: 12, offset: 0xc0 });
  assert.equal(icons.size, 3);
});

test("decodeIndexedPng inverte PNG em tons de cinza como o gbagfx (branco = índice 0)", () => {
  // PNG 2x1 em tons de cinza de 4 bits: branco (15) e preto (0)
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(1, 4);
  header.set([4, 0, 0, 0, 0], 8);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from([0, 0xf0]))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  const image = decodeIndexedPng(new Uint8Array(png));
  assert.deepEqual([...image.indices], [0, 15]);
});
