import crypto from 'crypto';
import { pool, isSqlite } from '../src/lib/db';
import { extractJobWithAI } from '../src/lib/ai-extractor';

interface CuratedSource {
  id: string;
  name: string;
  url: string;
  type: 'wp-json' | 'rss' | 'html';
  linkPattern?: RegExp;
}

const CURATED_MALI_SOURCES: CuratedSource[] = [
  {
    id: 'maliavis',
    name: 'Maliavis',
    url: 'https://maliavis.com/wp-json/wp/v2/posts?per_page=30',
    type: 'wp-json',
  },
  {
    id: 'yabara',
    name: "Y'a bara",
    url: 'https://yabara.org/wp-json/wp/v2/posts?per_page=20',
    type: 'wp-json',
  },
  {
    id: 'malitravail',
    name: 'Mali Travail',
    url: 'https://malitravail.net/feed/',
    type: 'rss',
  },
  {
    id: 'malipages',
    name: 'Malipages',
    url: 'https://malipages.com/wp-json/wp/v2/posts?per_page=20',
    type: 'wp-json',
  },
  {
    id: 'mali24',
    name: 'Mali24 Info',
    url: 'https://mali24.info/wp-json/wp/v2/posts?per_page=15',
    type: 'wp-json',
  },
  {
    id: 'voxafrica',
    name: 'VoxafricaTV',
    url: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCqEk9JhLAynCslam_YcN9vw',
    type: 'rss',
  },
  {
    id: 'emploietmoi',
    name: 'Emploi Et Moi',
    url: 'https://www.emploietmoi.com/offers',
    type: 'html',
    linkPattern: /emploietmoi\.com\/offers\/[^"'\s#?]+/i,
  },
  {
    id: 'fongim',
    name: 'FONGIM Emploi Mali',
    url: 'https://www.fongim.org/offres-emploi',
    type: 'html',
    linkPattern: /\/offre[s]?-emploi\/[^"'\s#?]+|\/emploi\/[^"'\s#?]+/i,
  },
  {
    id: 'apej',
    name: 'APEJ Mali',
    url: 'https://www.apej.ml',
    type: 'html',
    linkPattern: /apej\.ml\/(offre|emploi|stage|formation|appel|actualite)[^"'\s#?]{4,}/i,
  },
  {
    id: 'humanitairehub',
    name: 'Humanitaire Hub Mali',
    url: 'https://humanitairehub.com/pays/mali/',
    type: 'html',
    linkPattern: /humanitairehub\.com\/emploi\/[^"'\s#?]+/i,
  },
];

const EXCLUDED_COUNTRIES = [
  'rd congo', 'rdc', 'congo', 'senegal', 'sénégal', 'niger', 'tchad', 'guinee', 'guinée',
  'burkina', 'cote d\'ivoire', 'côte d\'ivoire', 'cameroun', 'benin', 'bénin', 'togo',
  'madagascar', 'sierra leone', 'france', 'royaume-uni', 'autriche', 'finlande',
  'pays-bas', 'australie', 'japon', 'etats-unis', 'états-unis', 'canada', 'allemagne', 'suisse', 'belgique'
];

function normalize(str: string | null | undefined): string {
  return (str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#8217;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function slugify(text: string): string {
  const base = normalize(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  const hash = crypto.createHash('md5').update(text + Date.now()).digest('hex').slice(0, 6);
  return `${base}-${hash}`;
}

function isLocationValidForMali(location: string | null | undefined): boolean {
  const loc = normalize(location);
  if (!loc) return true;
  if (loc.includes('mali') || loc.includes('bamako') || loc.includes('segou') || loc.includes('sikasso') || loc.includes('kayes') || loc.includes('mopti') || loc.includes('koulikoro') || loc.includes('gao') || loc.includes('tombouctou') || loc.includes('koutiala') || loc.includes('distanciel') || loc.includes('en ligne')) {
    return true;
  }
  return !EXCLUDED_COUNTRIES.some(c => loc.includes(normalize(c)));
}

async function fetchWithTimeout(url: string, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json, application/rss+xml, application/xml, text/html;q=0.9, */*;q=0.8',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8'
      }
    });
  } finally {
    clearTimeout(id);
  }
}

async function fetchItemsFromSource(source: CuratedSource, limit: number): Promise<Array<{ url: string; title?: string; text: string }>> {
  const items: Array<{ url: string; title?: string; text: string }> = [];
  try {
    const res = await fetchWithTimeout(source.url);
    if (!res.ok) {
      console.warn(`   ⚠️ HTTP ${res.status} sur ${source.url}`);
      return [];
    }

    if (source.type === 'rss') {
      const xml = await res.text();
      // Support RSS (<item>) et Atom/YouTube (<entry>)
      const itemRegex = /<(?:item|entry)>([\s\S]*?)<\/(?:item|entry)>/gi;
      let m: RegExpExecArray | null;
      while ((m = itemRegex.exec(xml)) !== null && items.length < limit) {
        const block = m[1];
        const title = stripHtml((block.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1] || ''));
        const link = (
          block.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ||
          block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || ''
        ).trim();
        const content = stripHtml(
          block.match(/<content:encoded>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/content:encoded>/i)?.[1] ||
          block.match(/<media:description>([\s\S]*?)<\/media:description>/i)?.[1] ||
          block.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/i)?.[1] || ''
        );
        const fullText = content.length >= 40 ? `${title}\n\n${content}` : title;
        if (!link || fullText.length < 25) continue;
        items.push({ url: link, title, text: fullText.slice(0, 4500) });
      }
      return items;
    }

    if (source.type === 'wp-json') {
      const posts = await res.json();
      if (!Array.isArray(posts)) return [];
      for (const p of posts.slice(0, limit)) {
        const title = stripHtml(p.title?.rendered || '');
        const body = stripHtml(p.content?.rendered || p.excerpt?.rendered || '');
        if (body.length < 100) continue;
        items.push({
          url: p.link,
          title,
          text: `${title}\n\n${body.slice(0, 4500)}`
        });
      }
      return items;
    }

    // Mode HTML : extraire les liens d'offres puis récupérer chaque page
    const html = await res.text();
    const baseUrl = new URL(source.url);
    const hrefRegex = /href=["']([^"']+)["']/gi;
    const candidateUrls = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = hrefRegex.exec(html)) !== null) {
      let href = m[1].trim();
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('javascript:')) continue;
      try {
        const abs = new URL(href, baseUrl).toString();
        if (source.linkPattern && !source.linkPattern.test(abs)) continue;
        if (abs === source.url || abs === `${source.url}/`) continue;
        if (/\.(jpg|jpeg|png|webp|pdf|css|js|svg|ico)(\?|$)/i.test(abs)) continue;
        candidateUrls.add(abs);
      } catch {
        // ignore invalid URLs
      }
    }

    const urlsToFetch = Array.from(candidateUrls).slice(0, limit);
    for (const url of urlsToFetch) {
      try {
        const pageRes = await fetchWithTimeout(url, 10000);
        if (!pageRes.ok) continue;
        const pageHtml = await pageRes.text();
        const titleMatch = pageHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || pageHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const title = titleMatch ? stripHtml(titleMatch[1]) : '';
        const text = stripHtml(pageHtml);
        if (text.length < 150) continue;
        items.push({
          url,
          title,
          text: `${title}\n\n${text.slice(0, 4500)}`
        });
      } catch {
        // ignore failed detail page
      }
    }
  } catch (err: any) {
    console.warn(`   ⚠️ Erreur sur ${source.name}: ${err?.message || err}`);
  }
  return items;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const limitArg = process.argv.find(a => a.startsWith('--limit='));
  const limitPerSource = limitArg ? parseInt(limitArg.split('=')[1], 10) || 8 : 8;
  const sourceArg = process.argv.find(a => a.startsWith('--source='));
  const selectedIds = sourceArg ? sourceArg.split('=')[1].split(',').map(s => s.trim().toLowerCase()) : null;

  const sources = selectedIds
    ? CURATED_MALI_SOURCES.filter(s => selectedIds.includes(s.id))
    : CURATED_MALI_SOURCES;

  const today = new Date().toISOString().slice(0, 10);
  console.log(`\n🇲🇱 Scraping Web Curated Mali (${dryRun ? 'DRY-RUN' : 'INSERT'}) — ${sources.length} source(s), max ${limitPerSource}/source\n`);

  let totalInserted = 0;
  let totalSkipped = 0;
  let totalRejected = 0;

  for (const source of sources) {
    console.log(`🔎 [${source.id}] ${source.name} (${source.url})`);
    const items = await fetchItemsFromSource(source, limitPerSource);
    console.log(`   → ${items.length} page(s) récupérée(s)`);

    for (const item of items) {
      // Déduplication par URL
      const exists = await pool.query(
        isSqlite
          ? `SELECT id FROM jobs WHERE original_url = ? LIMIT 1`
          : `SELECT id FROM jobs WHERE original_url = $1 LIMIT 1`,
        [item.url]
      );
      if ((exists.rows || []).length > 0) {
        totalSkipped++;
        continue;
      }

      const extracted = await extractJobWithAI(item.text, item.title);
      if (!extracted || !extracted.title || extracted.title.length < 8) {
        totalRejected++;
        continue;
      }

      // Filtre date limite expirée
      if (extracted.deadline && /^\d{4}-\d{2}-\d{2}/.test(extracted.deadline)) {
        if (extracted.deadline.slice(0, 10) < today) {
          console.log(`   ⏭️  Expirée (${extracted.deadline}) : ${extracted.title.slice(0, 55)}`);
          totalRejected++;
          continue;
        }
      }

      // Filtre localisation Mali
      if (!isLocationValidForMali(extracted.location)) {
        console.log(`   ⏭️  Hors Mali (${extracted.location}) : ${extracted.title.slice(0, 55)}`);
        totalRejected++;
        continue;
      }

      // Déduplication par titre + entreprise
      const dupCheck = await pool.query(
        isSqlite
          ? `SELECT id FROM jobs WHERE lower(title) = ? AND lower(company) = ? LIMIT 1`
          : `SELECT id FROM jobs WHERE lower(title) = $1 AND lower(company) = $2 LIMIT 1`,
        [extracted.title.toLowerCase(), (extracted.company || '').toLowerCase()]
      );
      if ((dupCheck.rows || []).length > 0) {
        totalSkipped++;
        continue;
      }

      console.log(`   ✨ [${extracted.opportunityType || 'JOB'}] ${extracted.title.slice(0, 65)} | ${extracted.company || 'N/A'} | ${extracted.location || 'Bamako, Mali'} | DL: ${extracted.deadline || 'N/A'}`);

      if (!dryRun) {
        const slug = slugify(extracted.title);
        const contentHash = crypto.createHash('sha256').update(item.url).digest('hex');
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
          extracted.excerpt || item.text.slice(0, 180),
          extracted.description || item.text.slice(0, 3000),
          item.url,
          source.name,
          extracted.howToApply || `Voir l'annonce complète sur ${item.url}`,
          reqs,
          contentHash
        ]);
        totalInserted++;
      }
    }
  }

  console.log(`\n📊 Bilan : ${totalInserted} insérée(s) | ${totalSkipped} doublon(s) ignoré(s) | ${totalRejected} rejetée(s) (expirées/hors-Mali/non-offres)\n`);
  await pool.end();
}

main().catch(err => {
  console.error('❌ Erreur:', err);
  process.exit(1);
});
