import fs from 'fs';
import path from 'path';
import { findCategory, CATEGORIES, normalizeSubCategoryId } from '../config/categories';

const CATEGORIES_DIR = path.resolve(process.cwd(), 'public/images/categories');
const DEFAULT_IMAGE_PATH = '/images/categories/default.webp';

let cachedGlobalPool: string[] | null = null;

function getGlobalFallbackPool(): string[] {
  if (cachedGlobalPool) return cachedGlobalPool;
  const images: string[] = [];
  const scan = (dirPath: string, relDir: string) => {
    if (!fs.existsSync(dirPath)) return;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.resolve(dirPath, entry.name);
      if (entry.isDirectory()) {
        scan(full, `${relDir}/${entry.name}`);
      } else if (/\.(webp|png|jpg|jpeg)$/i.test(entry.name) && entry.name !== 'default.webp') {
        images.push(`${relDir}/${entry.name}`);
      }
    }
  };
  try {
    scan(CATEGORIES_DIR, '/images/categories');
    images.sort();
  } catch (err) {
    console.warn('[ImageBank] Erreur scan global:', err);
  }
  cachedGlobalPool = images;
  return images;
}

function inferCategoryFromText(text?: string | null): string | null {
  if (!text) return null;
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/whatsapp|code|web|app|logiciel|tech|numerique|informatique|digital|cyber/.test(t)) return 'informatique';
  if (/solaire|agri|ferme|elevage|maraich|volaille|poisson|engrais|semence|bio|lait/.test(t)) return 'agriculture_elevage';
  if (/vente|boutique|commerce|finance|comptab|caisse|microfinance|epargne|marche/.test(t)) return 'finance_gestion';
  if (/livret|ecole|formation|cours|soutien|langue|etudiant|universit|pedagog/.test(t)) return 'education_formation';
  if (/hygiene|sante|medical|pharma|nuisible|nettoyage|dechet|assainiss/.test(t)) return 'sante_social';
  if (/sticker|design|video|photo|marketing|publicite|imprim|evenement|comm/.test(t)) return 'communication_marketing';
  if (/couture|artisan|menuis|soudure|fabricat|atelier|reparat|cuiseur|sechoir|meuble/.test(t)) return 'artisanat_metiers';
  if (/btp|construct|batiment|mine|energie|electri|plomb|maçon/.test(t)) return 'btp_mines_industrie';
  if (/livraison|transport|logistique|casier|stockage|gardien|service|pressing|cuisine|traiteur/.test(t)) return 'services_polyvalent';
  return null;
}

function pickFromGlobalPool(seed?: string | null): string {
  const pool = getGlobalFallbackPool();
  if (pool.length === 0) return DEFAULT_IMAGE_PATH;
  return pool[pickIndex(pool.length, seed)];
}

/**
 * Retourne le chemin web absolu/relatif d'une image de fond pour une catégorie et optionnellement une sous-catégorie.
 * 
 * Fonctionnement hiérarchique avec fallback intelligent :
 * 1. Détecte la catégorie (ex: "informatique")
 * 2. Si une sous-catégorie est fournie, cherche dans `public/images/categories/[catId]/[subCatId]/`
 * 3. Si des images y sont présentes, en sélectionne une (déterministe via seed si fourni)
 * 4. Sinon (repli niveau 2), cherche dans le dossier parent `public/images/categories/[catId]/`
 * 5. Sinon (repli niveau 3), renvoie l'image par défaut `default.webp`
 * 
 * @param categoryIdOrLabel ID (ex: "informatique") ou libellé (ex: "Informatique & Numérique")
 * @param subCategory Libellé de la sous-catégorie (ex: "Développement Web & Mobile") ou seed si 2ème arg
 * @param seed Optionnel : clé de hachage (ex: slug ou ID de l'offre) pour une sélection déterministe
 */
export function getCategoryImage(
  categoryIdOrLabel?: string | null,
  subCategoryOrSeed?: string | null,
  seedParam?: string | null
): string {
  const effectiveSeed = seedParam ?? subCategoryOrSeed ?? categoryIdOrLabel ?? null;

  if (!categoryIdOrLabel) {
    const inferred = inferCategoryFromText(effectiveSeed);
    if (!inferred) {
      return pickFromGlobalPool(effectiveSeed);
    }
    categoryIdOrLabel = inferred;
  }

  // Gestion souple de la signature : getCategoryImage(category, seed) OU getCategoryImage(category, subCategory, seed)
  let subCategory: string | null = null;
  let seed: string | null = null;

  if (seedParam !== undefined && seedParam !== null) {
    subCategory = subCategoryOrSeed || null;
    seed = seedParam;
  } else if (subCategoryOrSeed) {
    // Si seulement 2 arguments sont passés :
    // On vérifie si le 2ème argument ressemble à une sous-catégorie ou plutôt à un slug
    const cat = findCategory(categoryIdOrLabel);
    const isSub = cat?.subCategories.some(s => 
      s.toLowerCase() === subCategoryOrSeed.toLowerCase() || 
      normalizeSubCategoryId(s) === normalizeSubCategoryId(subCategoryOrSeed)
    );

    if (isSub) {
      subCategory = subCategoryOrSeed;
    } else {
      seed = subCategoryOrSeed;
    }
  }

  const cat = findCategory(categoryIdOrLabel);
  const catId = cat ? cat.id : categoryIdOrLabel.toLowerCase().trim().replace(/[^a-z0-9_]/g, '_');

  // 1. TENTATIVE AU NIVEAU DE LA SOUS-CATÉGORIE
  if (subCategory) {
    const subCatId = normalizeSubCategoryId(subCategory);
    const subTargetDir = path.join(CATEGORIES_DIR, catId, subCatId);

    try {
      if (fs.existsSync(subTargetDir)) {
        const subFiles = fs.readdirSync(subTargetDir).filter(f => 
          /\.(webp|png|jpg|jpeg)$/i.test(f)
        );

        if (subFiles.length > 0) {
          subFiles.sort();
          const index = pickIndex(subFiles.length, seed);
          return `/images/categories/${catId}/${subCatId}/${subFiles[index]}`;
        }
      }
    } catch (err) {
      console.warn(`[ImageBank] Erreur sous-catégorie ${catId}/${subCatId}:`, err);
    }
  }

  // 2. TENTATIVE AU NIVEAU DE LA MACRO-CATÉGORIE (REPLI ÉTENDU : RACINE + SOUS-DOSSIERS)
  const targetDir = path.join(CATEGORIES_DIR, catId);

  try {
    if (fs.existsSync(targetDir)) {
      // Lister récursivement toutes les images disponibles dans la catégorie et ses sous-catégories
      const allCategoryImages: string[] = [];
      
      const scanDir = (dirPath: string, relativeDir: string) => {
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const res = path.resolve(dirPath, entry.name);
          if (entry.isDirectory()) {
            scanDir(res, `${relativeDir}/${entry.name}`);
          } else if (/\.(webp|png|jpg|jpeg)$/i.test(entry.name)) {
            allCategoryImages.push(`${relativeDir}/${entry.name}`);
          }
        }
      };

      scanDir(targetDir, `/images/categories/${catId}`);

      if (allCategoryImages.length > 0) {
        allCategoryImages.sort();
        const index = pickIndex(allCategoryImages.length, seed);
        return allCategoryImages[index];
      }
    }
  } catch (err) {
    console.warn(`[ImageBank] Erreur macro-catégorie ${catId}:`, err);
  }

  // 3. REPLI GLOBAL VARIÉ (inférence sur le slug/titre puis pool global déterministe)
  const inferredFromSeed = inferCategoryFromText(seed);
  if (inferredFromSeed && inferredFromSeed !== catId) {
    const inferredDir = path.join(CATEGORIES_DIR, inferredFromSeed);
    try {
      if (fs.existsSync(inferredDir)) {
        const imgs: string[] = [];
        const scanInferred = (dirPath: string, relDir: string) => {
          for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
            const full = path.resolve(dirPath, entry.name);
            if (entry.isDirectory()) scanInferred(full, `${relDir}/${entry.name}`);
            else if (/\.(webp|png|jpg|jpeg)$/i.test(entry.name)) imgs.push(`${relDir}/${entry.name}`);
          }
        };
        scanInferred(inferredDir, `/images/categories/${inferredFromSeed}`);
        if (imgs.length > 0) {
          imgs.sort();
          return imgs[pickIndex(imgs.length, seed)];
        }
      }
    } catch {
      // fallback to global pool
    }
  }
  return pickFromGlobalPool(seed);
}

/**
 * Calcule l'index sélectionné à partir d'un seed ou aléatoirement
 */
function pickIndex(length: number, seed?: string | null): number {
  if (seed) {
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash << 5) - hash + seed.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % length;
  }
  return Math.floor(Math.random() * length);
}


/**
 * Récupère le chemin disque absolu d'une image pour manipulation serveur (ex: Sharp)
 */
export function getAbsoluteImagePath(webPath: string): string {
  const cleanPath = webPath.startsWith('/') ? webPath.slice(1) : webPath;
  return path.resolve(process.cwd(), 'public', cleanPath);
}
