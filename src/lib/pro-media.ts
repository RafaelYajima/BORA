import { createClient } from "@/lib/supabase/client";

/** Validação UX de bytes e tamanho; bucket/RLS continuam sendo a autoridade do acesso. */
export async function validarMidiaPro(arquivo: File, tipo: "gif" | "banner") {
  const max = tipo === "gif" ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
  if (!arquivo.size || arquivo.size > max) throw new Error(`Arquivo deve ter até ${tipo === "gif" ? "2" : "5"} MB.`);
  const bytes = new Uint8Array(await arquivo.slice(0, 16).arrayBuffer());
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.slice(a, b));
  const gif = ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a";
  const png = bytes[0] === 137 && ascii(1, 4) === "PNG";
  const jpg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (tipo === "gif") {
    if (!gif || arquivo.type !== "image/gif") throw new Error("Escolha um GIF válido, até 2 MB e 512 × 512 pixels.");
    const largura = bytes[6] | (bytes[7] << 8), altura = bytes[8] | (bytes[9] << 8);
    if (!largura || !altura || largura > 512 || altura > 512) throw new Error("GIF deve ter até 512 × 512 pixels.");
    return "gif";
  }
  if (png && arquivo.type === "image/png") return "png";
  if (jpg && arquivo.type === "image/jpeg") return "jpg";
  if (webp && arquivo.type === "image/webp") return "webp";
  throw new Error("Banner deve ser JPEG, PNG ou WebP válido, até 5 MB. SVG não é permitido.");
}

export async function enviarMidiaPro(arquivo: File, tipo: "gif" | "banner", usuarioId: string, salvar: (path: string) => Promise<void>) {
  const extensao = await validarMidiaPro(arquivo, tipo);
  const path = `${usuarioId}/${crypto.randomUUID()}.${extensao}`;
  const sb = createClient();
  const upload = await sb.storage.from("pro-media").upload(path, arquivo, { contentType: arquivo.type, upsert: false });
  if (upload.error) throw new Error(upload.error.message);
  try { await salvar(path); }
  catch (erro) { await sb.storage.from("pro-media").remove([path]); throw erro; }
  return path;
}
export async function assinarMidiaPro(path: string) {
  const r = await createClient().storage.from("pro-media").createSignedUrl(path, 90);
  if (r.error) throw new Error("Não foi possível carregar a mídia privada.");
  return r.data.signedUrl;
}
