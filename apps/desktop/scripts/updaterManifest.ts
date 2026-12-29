export const DARWIN_PLATFORMS = ['darwin-aarch64', 'darwin-x86_64'] as const;
export const WINDOWS_PLATFORMS = ['windows-x86_64'] as const;
export const LINUX_PLATFORMS = ['linux-x86_64', 'linux-x86_64-deb'] as const;

type Platform = { signature?: unknown; url?: unknown };

/**
 * Checks the `latest.json` that tauri-action publishes. Returns one message
 * per problem; an empty list means installed apps will be able to update.
 */
export function validateUpdaterManifest(
  manifest: unknown,
  tag: string,
  required: readonly string[] = DARWIN_PLATFORMS,
): string[] {
  if (!manifest || typeof manifest !== 'object') {
    return ['latest.json is missing or is not a JSON object'];
  }
  const { version, platforms } = manifest as {
    version?: unknown;
    platforms?: Record<string, Platform>;
  };
  const problems: string[] = [];

  const expected = tag.replace(/^v/, '');
  if (version !== expected) {
    problems.push(`version is ${String(version)} but the tag is ${expected}`);
  }

  for (const name of required) {
    const entry = platforms?.[name];
    if (!entry) {
      problems.push(`platform ${name} is missing`);
      continue;
    }
    if (typeof entry.signature !== 'string' || !entry.signature.trim()) {
      problems.push(`platform ${name} has an empty signature`);
    }
    if (typeof entry.url !== 'string' || !entry.url.startsWith('https://')) {
      problems.push(`platform ${name} needs an https url`);
    }
  }
  return problems;
}

type UpdaterManifest = {
  version: string;
  notes: string;
  pub_date: string;
  platforms: Record<string, { signature: string; url: string }>;
};

// Installed apps look these keys up. An app asks for its own package type first (`linux-x86_64-deb`) and older ones
// only for the system (`linux-x86_64`), so both forms have to stay.
const UPDATER_ASSETS: Record<string, readonly string[]> = {
  '_universal.app.tar.gz': ['aarch64', 'x86_64', 'universal'].flatMap((arch) => [`darwin-${arch}`, `darwin-${arch}-app`]),
  '-setup.exe': ['windows-x86_64', 'windows-x86_64-nsis'],
  '.AppImage': ['linux-x86_64', 'linux-x86_64-appimage'],
  '.deb': ['linux-x86_64-deb'],
};

/**
 * Builds `latest.json` from the signatures of the uploaded packages, keyed by asset name. A platform whose build
 * failed has no signature and is left out, so its installed apps stay on the version they have.
 */
export function buildUpdaterManifest(input: {
  tag: string;
  version: string;
  repo: string;
  notes: string;
  pubDate: string;
  signatures: Record<string, string>;
}): UpdaterManifest {
  const platforms: UpdaterManifest['platforms'] = {};
  for (const [asset, signature] of Object.entries(input.signatures)) {
    const suffix = Object.keys(UPDATER_ASSETS).find((ending) => asset.endsWith(ending));
    if (!suffix) throw new Error(`${asset} is signed but belongs to no updater platform`);
    const url = `https://github.com/${input.repo}/releases/download/${input.tag}/${asset}`;
    for (const key of UPDATER_ASSETS[suffix]) {
      if (platforms[key]) throw new Error(`more than one *${suffix} among the release assets`);
      platforms[key] = { signature, url };
    }
  }
  return { version: input.version, notes: input.notes, pub_date: input.pubDate, platforms };
}

/** One line for each package the manifest links to that cannot be downloaded. */
export async function unreachablePackages(
  manifest: { platforms: Record<string, { url: string }> },
  statusOf: (url: string) => Promise<number>,
): Promise<string[]> {
  const urls = [...new Set(Object.values(manifest.platforms).map(({ url }) => url))];
  const statuses = await Promise.all(urls.map(statusOf));
  return urls.flatMap((url, index) => (statuses[index] === 200 ? [] : [`${url} returned HTTP ${statuses[index]}`]));
}
