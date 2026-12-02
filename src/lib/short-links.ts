/**
 * Utilitaires pour les liens courts et le partage WhatsApp lisible sur Mali Job.
 */

/**
 * Extrait un code court stable à partir d'un slug d'opportunité ou d'idée.
 * Exemple : "feu-vert-du-cnt-pour-la-creation-...-d16815" -> "d16815"
 * Si le slug ne contient pas de suffixe court alphanumérique, retourne le slug complet.
 */
export function getShortCodeFromSlug(slug: string): string {
  if (!slug) return '';
  const match = slug.match(/-([a-z0-9]{5,12})$/i);
  return match?.[1] || slug;
}

/**
 * Construit une URL de partage WhatsApp courte et lisible :
 * - Titre concis (sans redondance "Offre: ... | Mali Job")
 * - Lien court sur une seule ligne (sans paramètres utm_* visibles)
 */
export function buildWhatsAppShareUrl(options: {
  title: string;
  url: string;
  emoji?: string;
}): string {
  const cleanTitle = (options.title || '')
    .replace(/\s*[|—–-]\s*Mali\s*Job\s*$/i, '')
    .trim();
  const prefix = options.emoji ? `${options.emoji} ` : '📌 ';
  const message = `${prefix}${cleanTitle}\n\n👉 ${options.url}`;
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}
