export const whatsNew = {
  badge: "What's new",
  closeLabel: "Close what's new",
  installed: 'Installed',
  releases: 'Releases',
  allNotes: 'All release notes on GitHub',
  gotIt: 'Got it',
  kinds: {
    new: 'New',
    better: 'Better',
    fixed: 'Fixed',
  },
  chips: {
    new: { one: '<b>{amount}</b> new', other: '<b>{amount}</b> new' },
    better: { one: '<b>{amount}</b> better', other: '<b>{amount}</b> better' },
    fixed: { one: '<b>{amount}</b> fixed', other: '<b>{amount}</b> fixed' },
  },
  subtitle: {
    sinceMany: 'Everything since v{since}, across {releases} releases.',
    upToDate: "You're up to date from v{since}.",
    all: 'Every release so far, {releases} in all.',
  },
} as const;
