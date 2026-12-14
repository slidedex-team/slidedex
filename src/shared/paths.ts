import { fileURLToPath } from "node:url";
import path from "node:path";

export const PROJECT_ROOT = fileURLToPath(new URL("../../", import.meta.url));

export const paths = {
  root: PROJECT_ROOT,
  assets: path.join(PROJECT_ROOT, "assets"),
  generatedData: path.join(PROJECT_ROOT, "data", "generated"),
  spriteManifest: path.join(PROJECT_ROOT, "data", "generated", "sprites.json"),
  emojiManifest: path.join(PROJECT_ROOT, "data", "generated", "emojis.json"),
  gen3Data: path.join(PROJECT_ROOT, "data", "generated", "gen3"),
  translations: path.join(PROJECT_ROOT, "data", "translations"),
  cache: path.join(PROJECT_ROOT, ".cache"),
  resolve: (relativePath: string) => path.join(PROJECT_ROOT, relativePath),
};
