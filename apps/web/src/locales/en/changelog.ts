export const changelog = {
  title: 'Better with every release',
  intro: 'Bizzi DB ships often. Here is what changed, in plain words, from the first build to today.',
  currentVersion: 'Current version',
  since: 'Since {date}',
  allReleases: 'every release on GitHub',
  latest: 'Latest',
  pending: 'Just shipped. The notes for this one are on their way.',
  seeRelease: 'See the release',
  nextRelease: 'Next release',
  unreleased: 'Merged, not shipped yet',
  showEarlier: 'Show earlier releases',
  more: '{count} more',
  kinds: {
    new: 'new',
    better: 'better',
    fixed: 'fixed',
  },
  chips: {
    new: { one: '{count} new', other: '{count} new' },
    better: { one: '{count} better', other: '{count} better' },
    fixed: { one: '{count} fixed', other: '{count} fixed' },
  },
} as const;
