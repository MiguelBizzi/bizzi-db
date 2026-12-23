export type SettingsSectionId = 'themes' | 'language' | 'accessibility' | 'security' | 'updates';

export interface SettingsSection {
  id: SettingsSectionId;
  group: 'personalize' | 'application';
}

/** In sidebar order. Copy lives in `settings.sections.<id>` and `settings.groups.<group>`. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: 'themes', group: 'personalize' },
  { id: 'language', group: 'personalize' },
  { id: 'accessibility', group: 'personalize' },
  { id: 'security', group: 'application' },
  { id: 'updates', group: 'application' },
];

export function groupedSections(): { group: SettingsSection['group']; sections: SettingsSection[] }[] {
  const groups: { group: SettingsSection['group']; sections: SettingsSection[] }[] = [];
  for (const section of SETTINGS_SECTIONS) {
    const existing = groups.find(({ group }) => group === section.group);
    if (existing) existing.sections.push(section);
    else groups.push({ group: section.group, sections: [section] });
  }
  return groups;
}

export function adjacentSection(id: SettingsSectionId, step: 1 | -1): SettingsSectionId {
  const index = SETTINGS_SECTIONS.findIndex((section) => section.id === id);
  return SETTINGS_SECTIONS[index + step]?.id ?? id;
}

export function sectionStep(key: string): 1 | -1 | null {
  if (key === 'ArrowDown') return 1;
  if (key === 'ArrowUp') return -1;
  return null;
}
