// Run before a release is made public: writes latest.json from the *.sig files of its packages, and fails when
// installed apps could not update with it.
// Usage: bun scripts/write-updater-manifest.ts <tag> <version> <owner/repo> <sig-dir> <notes-file> <out-file> <platform,platform,...>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildUpdaterManifest, validateUpdaterManifest } from './updaterManifest';

const [tag, version, repo, sigDir, notesFile, outFile, required] = process.argv.slice(2);
if (!required) {
  console.error('usage: write-updater-manifest.ts <tag> <version> <owner/repo> <sig-dir> <notes-file> <out-file> <platforms>');
  process.exit(2);
}

const signatures = Object.fromEntries(
  readdirSync(sigDir)
    .filter((name) => name.endsWith('.sig'))
    .map((name) => [name.slice(0, -'.sig'.length), readFileSync(join(sigDir, name), 'utf8')]),
);

try {
  const notes = readFileSync(notesFile, 'utf8');
  const manifest = buildUpdaterManifest({ tag, version, repo, notes, pubDate: new Date().toISOString(), signatures });
  // The version, not the tag: a rehearsal's tag is not a version.
  const problems = validateUpdaterManifest(manifest, `v${version}`, required.split(','));
  if (problems.length > 0) throw new Error(problems.join('; '));
  writeFileSync(outFile, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`latest.json lists ${Object.keys(manifest.platforms).join(', ')}`);
} catch (error) {
  console.error(`::error::latest.json: ${(error as Error).message}`);
  process.exit(1);
}
