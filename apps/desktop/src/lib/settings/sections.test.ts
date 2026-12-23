import { describe, expect, test } from 'bun:test';
import { SETTINGS_SECTIONS, adjacentSection, groupedSections, sectionStep } from './sections';

describe('settings sections', () => {
  test('ids are unique', () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('Settings opens on Themes', () => {
    expect(SETTINGS_SECTIONS[0].id).toBe('themes');
  });

  test('groups keep the registry order and hold every section once', () => {
    const groups = groupedSections();
    expect(groups.map(({ group }) => group)).toEqual(['personalize', 'application']);
    expect(groups.flatMap(({ sections }) => sections)).toEqual([...SETTINGS_SECTIONS]);
    for (const { group, sections } of groups) {
      expect(sections.every((section) => section.group === group)).toBe(true);
    }
  });

  test('puts security and updates under Application', () => {
    const application = groupedSections().find(({ group }) => group === 'application');
    expect(application?.sections.map(({ id }) => id)).toEqual(['security', 'updates']);
  });

  test('adjacentSection crosses groups and stops at the ends', () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id);
    expect(adjacentSection('accessibility', 1)).toBe('security');
    expect(adjacentSection('security', -1)).toBe('accessibility');
    expect(adjacentSection(ids[0], -1)).toBe(ids[0]);
    expect(adjacentSection(ids[ids.length - 1], 1)).toBe(ids[ids.length - 1]);
  });

  test('only the vertical arrows move through the sections', () => {
    expect(sectionStep('ArrowDown')).toBe(1);
    expect(sectionStep('ArrowUp')).toBe(-1);
    expect(sectionStep('ArrowRight')).toBeNull();
    expect(sectionStep('Enter')).toBeNull();
  });
});
