import { readFile } from 'node:fs/promises';
import { runRecoveryDrill } from '../recovery-drill.js';
try {
  if (!process.argv[2]) throw Error('Usage: npm run backup:drill -- <archive.nbackup.gz>');
  console.log(JSON.stringify(await runRecoveryDrill(await readFile(process.argv[2])), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
