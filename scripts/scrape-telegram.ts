import crypto from 'crypto';
import { pool, isSqlite } from '../src/lib/db';
import { extractJobWithAI } from '../src/lib/ai-extractor';

const TELEGRAM_CHANNELS = [
  { handle: 'malitravail', name: 'Telegram — Mali Travail' },
  { handle: 'EmploiMali', name: 'Telegram — Emploi Mali' },
  { handle: 'RecrutementMali', name: 'Telegram — Recrutement Mali' },
];

interface TgMessage {
  id: string;
  url: string;
  text: string;
  date?: string;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<a[^>]+href="([^"]+)"[^>]*>(.*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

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

async function fetchChannelMessages(handle: string): Promise<TgMessage[]> {
  const res = await fetch(`https://t.me/s/${handle}`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36' }
  });
  if (!res.ok) {
    console.warn(`⚠️ Impossible de lire t.me/s/${handle} (HTTP ${res.status})`);
    return [];
  }
  const html = await res.text();
  const messages: TgMessage[] = [];

  // Extraction des blocs de messages Telegram publics
  const blockRegex = /data-post="([^"]+)"[\s\S]*?<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(html)) !== null) {
    const postId = match[1];
    const rawHtml = match[2];
    const text = stripHtml(rawHtml);
    if (text.length < 80) continue; // Ignorer les messages trop courts / salutations
    messages.push({
      id: postId,
      url: `https://t.me/${postId}`,
      text
    });
  }
  return messages.reverse(); // Plus récents d'abord
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const limitArg = process.argv.find(a => a.startsWith('--limit='));
  const limitPerChannel = limitArg ? parseInt(limitArg.split('=')[1], 10) || 5 : 5;

  console.log(`\n📡 Scraping Telegram Mali (${dryRun ? 'DRY-RUN' : 'INSERT'}) — max ${limitPerChannel}/canal\n`);

  let totalInserted = 0;

  for (const ch of TELEGRAM_CHANNELS) {
    console.log(`🔎 Canal @${ch.handle}...`);
    const msgs = await fetchChannelMessages(ch.handle);
    console.log(`   → ${msgs.length} messages exploitables trouvés.`);

    let processed = 0;
    for (const msg of msgs) {
      if (processed >= limitPerChannel) break;

      // Déduplication par URL Telegram
      const exists = await pool.query(
        isSqlite
          ? `SELECT id FROM jobs WHERE original_url = ? LIMIT 1`
          : `SELECT id FROM jobs WHERE original_url = $1 LIMIT 1`,
        [msg.url]
      );
      if ((exists.rows || []).length > 0) continue;

      processed++;
      const extracted = await extractJobWithAI(msg.text);
      if (!extracted || !extracted.title) {
        console.log(`   ⏭️  Ignoré (non pertinent) : ${msg.url}`);
        continue;
      }

      console.log(`   ✨ Extrait : "${extracted.title}" | ${extracted.company || 'N/A'} | ${extracted.location || 'Mali'}`);

      if (!dryRun) {
        const slug = slugify(extracted.title);
        const today = new Date().toISOString().slice(0, 10);
        const contentHash = crypto.createHash('sha256').update(msg.url).digest('hex');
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
          extracted.excerpt || msg.text.slice(0, 180),
          extracted.description || msg.text,
          msg.url,
          ch.name,
          extracted.howToApply || `Voir l'annonce originale sur ${msg.url}`,
          reqs,
          contentHash
        ]);
        totalInserted++;
      }
    }
  }

  console.log(`\n✅ Terminé. ${dryRun ? '(dry-run, aucune insertion)' : `${totalInserted} nouvelles offres insérées.`}\n`);
  await pool.end();
}

main().catch(err => {
  console.error('❌ Erreur:', err);
  process.exit(1);
});
