import { readFile } from 'node:fs/promises';
import { verifyLocalArchive } from '../local-backups.js';
const path = process.argv[2];
if (!path) {
  console.error('Usage: node scripts/verify-local-backup.js <archive.nbackup.gz>');
  process.exitCode = 1;
} else
  try {
    const result = await verifyLocalArchive(await readFile(path));
    console.log(JSON.stringify({ ...result, restore_tested: false }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
