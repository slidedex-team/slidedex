import { regionOf } from "../../db/saves.js";

/** gText_OakForbidsUseOfItemHere; no Emerald, gText_DadsAdvice. */
export const notTheTimeText = (userId: string, item?: string): string => (regionOf(userId) === "hoenn" ? "Conselho do papai: há hora e lugar para tudo!" : "O Prof. Oak avisa: não é hora de usar " + (item ? "**" + item + "**" : "isso") + "!");
