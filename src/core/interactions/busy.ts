import sharp from "sharp";
import { AttachmentBuilder, type Attachment } from "discord.js";
import type { ComponentInteraction } from "./types.js";

/** Depois disso sem a próxima tela pronta, a imagem atual escurece com a ampulheta por cima. */
export const BUSY_MS = 500;

type RawComponent = { type: number; disabled?: boolean; components?: RawComponent[]; accessory?: RawComponent; items?: { media?: { url?: string } }[]; media?: { url?: string } };

const INTERACTIVE_TYPES = new Set([2, 3, 5, 6, 7, 8]);
const IMAGE = /\.(png|gif|jpe?g|webp)$/i;

/** Cópia dos componentes com botões e menus desativados e a imagem trocada (url antiga para attachment://novo). */
function rewrite(component: RawComponent, from: string, to: string, disable: boolean): RawComponent {
  const copy: RawComponent = { ...component };
  if (disable && INTERACTIVE_TYPES.has(copy.type)) copy.disabled = true;
  if (copy.components) copy.components = copy.components.map((child) => rewrite(child, from, to, disable));
  if (copy.accessory) copy.accessory = rewrite(copy.accessory, from, to, disable);
  // a mídia recebida traz o id, o tamanho e o proxy do anexo antigo; mandar isso de volta com outro arquivo é recusado
  if (copy.items) copy.items = copy.items.map((item) => (item.media?.url && sameFile(item.media.url, from) ? { ...item, media: { url: to } } : item));
  if (copy.media?.url && sameFile(copy.media.url, from)) copy.media = { url: to };
  return copy;
}

/** A url da mídia nos componentes e a do anexo apontam para o mesmo arquivo (o Discord muda os parâmetros). */
function sameFile(url: string, name: string): boolean {
  return url === "attachment://" + name || new URL(url, "https://x").pathname.endsWith("/" + name);
}

/** A ampulheta do modelo enviado pelo dono do bot (caixa de 106 x 145): barras, paredes que quase se tocam e a areia. */
const HOURGLASS_W = 106;
const HOURGLASS_H = 145;
const HOURGLASS =
  '<rect x="0" y="1" width="106" height="9" rx="4.5"/><rect x="0" y="135" width="106" height="9" rx="4.5"/>' +
  '<g fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">' +
  '<path d="M14.5 10V38C14.5 52 42.5 60 42.5 72C42.5 84 14.5 92 14.5 106V135"/><path d="M91.5 10V38C91.5 52 63.5 60 63.5 72C63.5 84 91.5 92 91.5 106V135"/></g>' +
  '<g stroke="#fff" stroke-width="3" stroke-linejoin="round"><path d="M30.5 31.5H75.5V37.5L53 57L30.5 37.5Z"/><path d="M53 92.5C57 92.5 75.5 105 75.5 112V125.5H30.5V112C30.5 105 49 92.5 53 92.5Z"/></g>';

/** A imagem escurecida com um círculo e a ampulheta no meio (o último quadro, se for GIF). */
export async function busyImage(source: Buffer): Promise<Buffer> {
  const meta = await sharp(source, { pages: -1 }).metadata();
  const frame = sharp(source, { page: Math.max(0, (meta.pages ?? 1) - 1) });
  const { width = 1, height = 1 } = await frame.metadata();
  const radius = Math.max(16, Math.round(Math.min(width, height) * 0.14));
  const iconH = radius * 1.05;
  const scale = iconH / HOURGLASS_H;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">' +
    '<rect width="100%" height="100%" fill="#000" fill-opacity="0.55"/>' +
    '<circle cx="' + width / 2 + '" cy="' + height / 2 + '" r="' + radius + '" fill="#141414" fill-opacity="0.92"/>' +
    '<g transform="translate(' + (width / 2 - (HOURGLASS_W * scale) / 2) + " " + (height / 2 - iconH / 2) + ") scale(" + scale + ')" fill="#fff">' + HOURGLASS + "</g></svg>";
  return frame.composite([{ input: Buffer.from(svg) }]).png().toBuffer();
}

/** Uma imagem da mensagem: o nome do arquivo, de onde baixar e o id do anexo (para manter os outros na edição). */
interface ImageRef {
  name: string;
  url: string;
  id?: string;
}

interface Target {
  attachment: ImageRef;
  data: Buffer;
}

type ImageMessage = { attachments: { values(): IterableIterator<Attachment> }; components: { toJSON(): unknown }[] };
type RawMedia = { url?: string; id?: string; attachment_id?: string };

/**
 * As imagens da mensagem na ordem em que aparecem (galerias e miniaturas). A mensagem que vem no clique de um botão
 * pode não trazer a lista de anexos (componentes v2): por isso o que vale é a url da mídia nos componentes.
 */
function imagesOf(message: ImageMessage): { target?: ImageRef; keep: { id: string }[] } {
  const refs: ImageRef[] = [];
  const media = (entry: RawMedia | undefined) => {
    if (!entry?.url || entry.url.startsWith("attachment://")) return;
    const name = decodeURIComponent(new URL(entry.url, "https://x").pathname.split("/").pop() ?? "");
    const id = entry.attachment_id ?? entry.id;
    if (IMAGE.test(name)) refs.push({ name, url: entry.url, ...(id ? { id: String(id) } : {}) });
  };
  const visit = (component: RawComponent & { items?: { media?: RawMedia }[]; media?: RawMedia }) => {
    for (const item of component.items ?? []) media(item.media);
    media(component.media);
    for (const child of component.components ?? []) visit(child);
    if (component.accessory) visit(component.accessory);
  };
  for (const component of message.components) visit(component.toJSON() as RawComponent);
  const attachments = [...message.attachments.values()];
  const target = refs[0] ?? attachments.filter((attachment) => IMAGE.test(attachment.name)).map((attachment) => ({ name: attachment.name, url: attachment.url, id: attachment.id }))[0];
  const keep = new Map<string, { id: string }>();
  for (const ref of refs.slice(1)) if (ref.id && ref.id !== target?.id) keep.set(ref.id, { id: ref.id });
  for (const attachment of attachments) if (attachment.id !== target?.id && attachment.name !== target?.name) keep.set(attachment.id, { id: attachment.id });
  return { ...(target ? { target } : {}), keep: [...keep.values()] };
}

const controllers = new WeakMap<ComponentInteraction, BusyController>();

export interface BusyController {
  /** Mostra a ampulheta agora (sem esperar o tempo). Responde se mostrou. */
  now(): Promise<boolean>;
  /** Volta a imagem e os botões como estavam (a ação não fez nada). Responde se havia algo a desfazer. */
  restore(): Promise<boolean>;
  /** O handler acabou: se a ampulheta ficou e ninguém trocou a tela, desfaz. */
  finish(): Promise<void>;
}

/**
 * Enquanto o handler trabalha numa tela com imagem: depois de BUSY_MS a imagem atual escurece com a ampulheta e os
 * botões ficam desativados, até a próxima tela chegar. As respostas do handler esperam essa edição terminar, para a
 * tela de espera nunca chegar depois da tela nova.
 */
export function trackBusy(
  interaction: ComponentInteraction,
  delayMs = BUSY_MS,
  download: (url: string) => Promise<Buffer> = fetchBuffer,
  onError: (error: unknown) => void = () => undefined,
): BusyController {
  const images = imagesOf(interaction.message);
  const attachment = images.target;
  let final = false;
  let shown: Promise<unknown> | null = null;
  let target: Promise<Target | undefined> | undefined;
  let reason = attachment ? "" : "a mensagem não tem imagem";
  const load = () =>
    (target ??= attachment
      ? download(attachment.url).then(
          (data) => ({ attachment, data }),
          (error: unknown) => {
            reason = "não baixou a imagem: " + String(error);
            return undefined;
          },
        )
      : Promise.resolve(undefined));
  if (attachment) void load();
  const original = {
    update: interaction.update.bind(interaction),
    editReply: interaction.editReply.bind(interaction),
    reply: interaction.reply.bind(interaction),
    deferUpdate: interaction.deferUpdate.bind(interaction),
    showModal: interaction.showModal.bind(interaction),
  };
  const others = () => images.keep;
  const send = (payload: Record<string, unknown>) => (interaction.deferred || interaction.replied ? original.editReply(payload as never) : original.update(payload as never));

  const show = async (): Promise<boolean> => {
    if (final || shown || !attachment) return Boolean(shown);
    const loaded = await load();
    if (!loaded || final || shown) return Boolean(shown);
    const name = "carregando-" + loaded.attachment.name.replace(IMAGE, "") + ".png";
    const png = await busyImage(loaded.data).catch((error: unknown) => {
      reason = "não desenhou a ampulheta: " + String(error);
      return undefined;
    });
    if (final && !shown) reason = "a tela nova chegou antes";
    if (!png || final || shown) return Boolean(shown);
    const components = interaction.message.components.map((component) => rewrite(component.toJSON() as RawComponent, loaded.attachment.name, "attachment://" + name, true));
    let failed = false;
    shown = send({ components, files: [new AttachmentBuilder(png, { name })], attachments: others() }).catch((error: unknown) => {
      failed = true;
      reason = "o Discord recusou a edição";
      onError(error);
    });
    await shown;
    // a edição foi recusada: segue sem a ampulheta (quem chamou pode mostrar o aviso de texto)
    if (failed) shown = null;
    return !failed;
  };
  const restore = async (): Promise<boolean> => {
    if (!shown) return false;
    await shown;
    const loaded = await load();
    if (!loaded) return false;
    const { name } = loaded.attachment;
    const components = interaction.message.components.map((component) => rewrite(component.toJSON() as RawComponent, name, "attachment://" + name, false));
    await original.editReply({ components, files: [new AttachmentBuilder(loaded.data, { name })], attachments: others() } as never).catch(onError);
    shown = null;
    return true;
  };

  const patched = interaction as unknown as Record<keyof typeof original, (...args: unknown[]) => Promise<unknown>>;
  patched.update = async (options: unknown) => {
    final = true;
    if (!shown) return original.update(options as never);
    await shown;
    return original.editReply(options as never);
  };
  patched.editReply = async (options: unknown) => {
    final = true;
    if (shown) await shown;
    return original.editReply(options as never);
  };
  patched.deferUpdate = async (options?: unknown) => {
    if (shown) return shown;
    return original.deferUpdate(options as never);
  };
  patched.reply = async (options: unknown) => {
    if (!shown) {
      final = true;
      return original.reply(options as never);
    }
    await shown;
    const sent = await interaction.followUp(options as never);
    await restore();
    return sent;
  };
  patched.showModal = async (modal: unknown, options?: unknown) => {
    final = true;
    return original.showModal(modal as never, options as never);
  };

  const timer = attachment ? setTimeout(() => void show().catch(() => undefined), delayMs) : undefined;
  timer?.unref?.();
  const controller: BusyController = {
    async now() {
      const ok = await show().catch((error: unknown) => {
        reason = String(error);
        return false;
      });
      if (!ok) onError(new Error("Ampulheta não apareceu: " + (reason || "motivo desconhecido")));
      return ok;
    },
    restore,
    async finish() {
      clearTimeout(timer);
      if (shown && !final) await restore();
      final = true;
    },
  };
  controllers.set(interaction, controller);
  return controller;
}

/**
 * Para trocas de tela que não vêm de um clique (a chegada da caminhada): escurece com a ampulheta a imagem que está
 * na mensagem agora. Responde se mostrou.
 */
export async function busyOnReply(interaction: ComponentInteraction, download: (url: string) => Promise<Buffer> = fetchBuffer): Promise<boolean> {
  const message = (await interaction.fetchReply().catch(() => undefined)) as unknown as ImageMessage | undefined;
  const images = message && imagesOf(message);
  const attachment = images?.target;
  if (!message || !images || !attachment) return false;
  const png = await busyImage(await download(attachment.url));
  const name = "carregando-" + attachment.name.replace(IMAGE, "") + ".png";
  const components = message.components.map((component) => rewrite(component.toJSON() as RawComponent, attachment.name, "attachment://" + name, true));
  await interaction.editReply({ components, files: [new AttachmentBuilder(png, { name })], attachments: images.keep } as never);
  return true;
}

export function busyOf(interaction: ComponentInteraction): BusyController | undefined {
  return controllers.get(interaction);
}

async function fetchBuffer(url: string): Promise<Buffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("download " + response.status);
  return Buffer.from(await response.arrayBuffer());
}
