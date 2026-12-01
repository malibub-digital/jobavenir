import { pool, isSqlite } from '../src/lib/db';

const MALI_KEYWORDS = [
  'mali', 'bamako', 'segou', 'ségou', 'sikasso', 'kayes', 'mopti',
  'koulikoro', 'gao', 'tombouctou', 'kidal', 'menaka', 'ménaka', 'taoudenit',
  'koutiala', 'san', 'niono', 'kita', 'bougouni', 'kati', 'nioro', 'diola',
  'bandiagara', 'djenne', 'djenné', 'kolondieba', 'yanfolila', 'kangaba',
  'distanciel', 'en ligne', 'télétravail', 'teletravail', 'remote', 'national'
];

const NOISY_SOURCES = ['scholars4dev'];

function normalize(str: string | null | undefined): string {
  return (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function isRelevantToMali(job: any): boolean {
  const source = normalize(job.original_source);
  if (NOISY_SOURCES.some(s => source.includes(s))) {
    // Garder uniquement si le titre ou le lieu mentionne explicitement le Mali ou l'Afrique de l'Ouest
    const text = normalize(`${job.title} ${job.location}`);
    return text.includes('mali') || text.includes('afrique de l\'ouest') || text.includes('sahel');
  }

  const loc = normalize(job.location);
  if (!loc || loc === 'non precise' || loc === 'non specifie') return true;
  return MALI_KEYWORDS.some(k => loc.includes(normalize(k)));
}

async function main() {
  const apply = process.argv.includes('--apply');
  const hardDelete = process.argv.includes('--delete');
  const today = new Date().toISOString().slice(0, 10);

  const modeLabel = hardDelete ? 'MODE DELETE (DÉFINITIF)' : apply ? 'MODE APPLY (DÉSACTIVATION)' : 'DRY-RUN';
  console.log(`\n🧹 Audit & Nettoyage des opportunités (${modeLabel}) — Date: ${today}\n`);

  const res = await pool.query(
    `SELECT id, slug, title, company, location, opportunity_type, original_source, deadline, is_active, created_at
     FROM jobs
     ORDER BY id DESC`
  );
  const jobs = res.rows || [];

  const toDeactivate: Array<{ id: number; slug: string; title: string; reason: string }> = [];
  const seenKeys = new Set<string>();

  for (const job of jobs) {
    const isActive = Boolean(job.is_active);
    // En mode --delete, on nettoie aussi les offres déjà désactivées qui sont expirées ou hors Mali
    if (!isActive && !hardDelete) continue;

    // 1. Date limite dépassée
    if (job.deadline && /^\d{4}-\d{2}-\d{2}/.test(String(job.deadline))) {
      const deadlineDate = String(job.deadline).slice(0, 10);
      if (deadlineDate < today) {
        toDeactivate.push({ id: job.id, slug: job.slug, title: job.title, reason: `Expirée (${deadlineDate})` });
        continue;
      }
    }

    // 2. Hors périmètre Mali / source bruyante
    if (!isRelevantToMali(job)) {
      toDeactivate.push({
        id: job.id,
        slug: job.slug,
        title: job.title,
        reason: `Hors Mali (${job.location || 'N/A'} — ${job.original_source || 'N/A'})`
      });
      continue;
    }

    // 3. Doublon exact (titre + entreprise)
    const dupKey = `${normalize(job.title)}::${normalize(job.company)}`;
    if (seenKeys.has(dupKey)) {
      toDeactivate.push({ id: job.id, slug: job.slug, title: job.title, reason: 'Doublon' });
      continue;
    }
    seenKeys.add(dupKey);
  }

  const activeCount = jobs.filter((j: any) => Boolean(j.is_active)).length;
  console.log(`📊 Total en base : ${jobs.length} | Actives : ${activeCount}`);
  console.log(`🚩 À désactiver  : ${toDeactivate.length} | Resteront actives : ${activeCount - toDeactivate.length}\n`);

  for (const item of toDeactivate.slice(0, 25)) {
    console.log(`  - [#${item.id}] ${item.title.slice(0, 60)} → ${item.reason}`);
  }
  if (toDeactivate.length > 25) {
    console.log(`  ... et ${toDeactivate.length - 25} autres.`);
  }

  if (hardDelete && toDeactivate.length > 0) {
    for (const item of toDeactivate) {
      if (isSqlite) {
        await pool.query(`DELETE FROM jobs WHERE id = ?`, [item.id]);
      } else {
        await pool.query(`DELETE FROM jobs WHERE id = $1`, [item.id]);
      }
    }
    console.log(`\n🗑️  ${toDeactivate.length} opportunités supprimées définitivement.`);
  } else if (apply && toDeactivate.length > 0) {
    for (const item of toDeactivate) {
      if (isSqlite) {
        await pool.query(`UPDATE jobs SET is_active = 0 WHERE id = ?`, [item.id]);
      } else {
        await pool.query(`UPDATE jobs SET is_active = false WHERE id = $1`, [item.id]);
      }
    }
    console.log(`\n✅ ${toDeactivate.length} opportunités désactivées avec succès.`);
  } else if (!apply && !hardDelete) {
    console.log(`\nℹ️  Mode dry-run : aucune modification effectuée. Relance avec --apply ou --delete.`);
  }

  await pool.end();
}

main().catch(err => {
  console.error('❌ Erreur:', err);
  process.exit(1);
});
