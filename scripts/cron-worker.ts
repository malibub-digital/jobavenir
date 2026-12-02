import cron from 'node-cron';
import { exec } from 'child_process';

function runTask(name: string, cmd: string) {
  console.log(`[CRON] ▶️ Démarrage : ${name} (${new Date().toISOString()})`);
  exec(cmd, { cwd: process.cwd(), maxBuffer: 1024 * 1024 * 10 }, (err, stdout, stderr) => {
    if (err) {
      console.error(`[CRON] ❌ Erreur sur ${name}:`, err.message);
      if (stderr) console.error(stderr.slice(0, 1000));
      return;
    }
    console.log(`[CRON] ✅ Terminé : ${name}`);
    if (stdout) console.log(stdout.slice(-600));
  });
}

console.log('[CRON] 🚀 Scheduler Mali Job initialisé (heure UTC / Bamako GMT)');

// 2x par jour (07h00 et 17h00 GMT) : nettoyage expirées + recherche générale Mali
cron.schedule('0 7,17 * * *', () => {
  runTask(
    'Nettoyage & Scraping Mali (2x/jour)',
    'npx tsx scripts/clean-obsolete.ts --apply && npx tsx scripts/scrape-mali-curated.ts --limit=10'
  );
}, { timezone: 'Africa/Bamako' });

// 1x par jour (12h30 heure de Paris / 11h30 Bamako) : génération d'idées business calibrée (max 2/jour)
cron.schedule('30 12 * * *', () => {
  runTask(
    'Génération Idées Business (1x/jour, max 2)',
    'npx tsx scripts/scrape-ideas.ts --limit=2'
  );
}, { timezone: 'Europe/Paris' });
