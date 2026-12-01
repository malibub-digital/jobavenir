/**
 * Importateur semi-automatisé d'offres copiées depuis les chaînes WhatsApp Mali.
 *
 * Chaînes WhatsApp Mali recommandées :
 *  - Mali Emploi (19K)          : https://whatsapp.com/channel/0029Va8cu80CnA7xupt6Df0J
 *  - Recrutement UMO-MALI (4.4K): https://whatsapp.com/channel/0029Vb7X19TLNSa6V6FEQr3b
 *  - APEJ Mali (3K)             : https://whatsapp.com/channel/0029VbBsc1UAjPXRie9Ub72r
 *  - Barasɔrɔ Sira Teliman      : https://whatsapp.com/channel/0029VaHmAGzDzgTFTHBOzb11
 *  - FNABIO MALI (agro/bio)     : https://whatsapp.com/channel/0029VbBAgdtFsn0nvU7AJ63r
 *
 * Usage :
 *   npx tsx scripts/import-whatsapp-text.ts --file /tmp/offres-wa.txt --source "WhatsApp — Mali Emploi" [--dry-run]
 *   (Séparer chaque annonce par une ligne contenant uniquement "---")
 */
import fs from 'fs';
import crypto from 'crypto';
import { pool, isSqlite } from '../src/lib/db';
import { extractJobWithAI } from '../src/lib/ai-extractor';

function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const hash = crypto.createHash('md5').update(text + Date.now()).digest('hex').slice(0, 6);
  return `${base}-${hash}`;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const fileIdx = args.indexOf('--file');
  const sourceIdx = args.indexOf('--source');

  const filePath = fileIdx !== -1 ? args[fileIdx + 1] : '';
  const sourceName = sourceIdx !== -1 ? args[sourceIdx + 1] : 'WhatsApp — Mali Emploi';

  if (!filePath || !fs.existsSync(filePath)) {
    console.error('❌ Usage: npx tsx scripts/import-whatsapp-text.ts --file <fichier.txt> [--source "Nom Chaîne"] [--dry-run]');
    process.exit(1);
  }

  const raw = fs.readFileSync(filePath, 'utf-8');
  const blocks = raw
    .split(/\n---+\n/)
    .map(b => b.trim())
    .filter(b => b.length >= 60);

  console.log(`\n💬 Import WhatsApp (${sourceName}) — ${blocks.length} annonce(s) détectée(s) [${dryRun ? 'DRY-RUN' : 'INSERT'}]\n`);

  let inserted = 0;
  for (const block of blocks) {
    const contentHash = crypto.createHash('sha256').update(block).digest('hex');
    const exists = await pool.query(
      isSqlite
        ? `SELECT id FROM jobs WHERE content_hash = ? LIMIT 1`
        : `SELECT id FROM jobs WHERE content_hash = $1 LIMIT 1`,
      [contentHash]
    );
    if ((exists.rows || []).length > 0) {
      console.log('⏭️  Doublon ignoré.');
      continue;
    }

    const extracted = await extractJobWithAI(block);
    if (!extracted || !extracted.title) {
      console.log('⏭️  Bloc ignoré (non reconnu comme offre).');
      continue;
    }

    console.log(`✨ "${extracted.title}" | ${extracted.company || 'N/A'} | ${extracted.location || 'Mali'} | DL: ${extracted.deadline || 'N/A'}`);

    if (!dryRun) {
      const slug = slugify(extracted.title);
      const today = new Date().toISOString().slice(0, 10);
      const reqs = JSON.stringify(extracted.requirements || []);
      const sql = isSqlite
        ? `INSERT OR IGNORE INTO jobs (slug, title, company, location, contract_type, opportunity_type, category, domain, salary, deadline, published_date, excerpt, description, original_url, original_source, how_to_apply, requirements, content_hash, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        : `INSERT INTO jobs (slug, title, company, location, contract_type, opportunity_type, category, domain, salary, deadline, published_date, excerpt, description, original_url, original_source, how_to_apply, requirements, content_hash, is_active) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,true) ON CONFLICT (slug) DO NOTHING`;

      await pool.query(sql, [
        slug,
        extracted.title,
        extracted.company || 'Non précisé',
        extracted.location || 'Bamako, Mali',
        extracted.contractType || 'Autre',
        extracted.opportunityType || 'JOB',
        extracted.category || 'Autres',
        extracted.domain || '',
        extracted.salary || '',
        extracted.deadline || null,
        today,
        extracted.excerpt || block.slice(0, 180),
        extracted.description || block,
        '',
        sourceName,
        extracted.howToApply || 'Voir les instructions dans la description.',
        reqs,
        contentHash
      ]);
      inserted++;
    }
  }

  console.log(`\n✅ Terminé. ${dryRun ? '(dry-run)' : `${inserted} offre(s) insérée(s).`}\n`);
  await pool.end();
}

main().catch(err => {
  console.error('❌ Erreur:', err);
  process.exit(1);
});
