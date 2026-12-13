// Limites de imagem (avatar, ícone de servidor/canal). Os mesmos valem no
// Supabase Storage (supabase-uploads-hardening.sql); aqui só dá a mensagem
// amigável antes de enviar.
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"];
export const MAX_IMAGE_MB = 5;

export function imageFileError(file: { type: string; size: number }): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return "Formato não suportado. Use PNG, JPG, GIF, WEBP ou AVIF.";
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) return `Imagem maior que ${MAX_IMAGE_MB}MB.`;
  return null;
}
