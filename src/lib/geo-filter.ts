/**
 * Filtre géographique strict (liste blanche) pour Mali Job.
 *
 * N'accepte que les opportunités situées au Mali, en télétravail / en ligne,
 * ou explicitement régionales (Afrique de l'Ouest / UEMOA / UMOA / AES / CEDEAO).
 * Tout autre lieu (Haïti, Comores, Europe, autres pays éloignés, etc.) est rejeté.
 */

const ALLOWED_MALI_KEYWORDS = [
  // Pays & mentions nationales
  'mali',
  'national',
  'pays d\'origine',
  // Régions & grandes villes / cercles du Mali
  'bamako',
  'kayes',
  'koulikoro',
  'sikasso',
  'segou',
  'mopti',
  'tombouctou',
  'gao',
  'kidal',
  'taoudeni',
  'taoudenni',
  'menaka',
  'koutiala',
  'bougouni',
  'kita',
  'san, mali',
  'cercle de san',
  'region de san',
  'nioro',
  'nara',
  'kati',
  'kalabancoro',
  'bandiagara',
  'douentza',
  'dioila',
  'kangaba',
  'yorosso',
  'kolondieba',
  'yanfolila',
  'bla',
  'macina',
  'niono',
  'djenne',
  'dire',
  'goundam',
  'niafunke',
  'ansongo',
  'bourem',
  'tessalit',
  'sevare',
  'fana',
  'bafoulabe',
  'kenieba',
  'yelimane',
  'diema',
  'kolokani',
  'banamba',
  'baroueli',
  'tominian',
  'kadiolo',
  'sikoro',
];

const ALLOWED_REMOTE_AND_REGIONAL_KEYWORDS = [
  'distanciel',
  'teletravail',
  'remote',
  'en ligne',
  'online',
  'a distance',
  'afrique de l\'ouest',
  'west africa',
  'uemoa',
  'umoa',
  'cedeao',
  'ecowas',
  'sahel',
  'aes',
  'sous-region',
];

function normalizeGeo(str: string | null | undefined): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function matchesKeyword(text: string, keyword: string): boolean {
  // Pour les mots très courts (ex: "san", "gao", "bla", "aes"), exiger des limites de mots
  if (keyword.length <= 4) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text);
  }
  return text.includes(keyword);
}

/**
 * Vérifie si une localisation est géographiquement pertinente pour Mali Job.
 * Utilise une liste blanche stricte (Mali, télétravail/en ligne, ou sous-région ouest-africaine).
 */
export function isLocationValidForMali(location: string | null | undefined): boolean {
  const loc = normalizeGeo(location);
  if (!loc) return false;
  if (loc === 'san') return true;

  if (ALLOWED_MALI_KEYWORDS.some((kw) => matchesKeyword(loc, kw))) {
    return true;
  }

  if (ALLOWED_REMOTE_AND_REGIONAL_KEYWORDS.some((kw) => matchesKeyword(loc, kw))) {
    return true;
  }

  return false;
}
