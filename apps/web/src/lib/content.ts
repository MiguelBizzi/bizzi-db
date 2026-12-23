import type { Translator } from '@db/i18n';
import type { WebMessages } from '../i18n';

type T = Translator<WebMessages>['t'];

export type Pillar = {
  title: string;
  body: string;
  footnote: string;
};

export type Feature = {
  title: string;
  body: string;
};

export type Database = {
  id: 'postgres' | 'mysql' | 'sqlserver' | 'supabase' | 'mongodb';
  name: string;
  body: string;
  highlights: string[];
};

export type FaqItem = { q: string; a: string };

export function databases(t: T): Database[] {
  return [
    {
      id: 'postgres',
      name: t('common.engines.postgresql'),
      body: t('databases.postgres.body'),
      highlights: [
        t('databases.postgres.highlight1'),
        t('databases.postgres.highlight2'),
        t('databases.postgres.highlight3'),
      ],
    },
    {
      id: 'mysql',
      name: t('common.engines.mysql'),
      body: t('databases.mysql.body'),
      highlights: [
        t('databases.mysql.highlight1'),
        t('databases.mysql.highlight2'),
        t('databases.mysql.highlight3'),
      ],
    },
    {
      id: 'sqlserver',
      name: t('common.engines.sqlserver'),
      body: t('databases.sqlserver.body'),
      highlights: [
        t('databases.sqlserver.highlight1'),
        t('databases.sqlserver.highlight2'),
        t('databases.sqlserver.highlight3'),
      ],
    },
    {
      id: 'supabase',
      name: t('common.engines.supabase'),
      body: t('databases.supabase.body'),
      highlights: [
        t('databases.supabase.highlight1'),
        t('databases.supabase.highlight2'),
        t('databases.supabase.highlight3'),
      ],
    },
    {
      id: 'mongodb',
      name: t('common.engines.mongodb'),
      body: t('databases.mongodb.body'),
      highlights: [
        t('databases.mongodb.highlight1'),
        t('databases.mongodb.highlight2'),
        t('databases.mongodb.highlight3'),
      ],
    },
  ];
}

export function sharedCapabilities(t: T): string[] {
  return [
    t('databases.capabilities.tableGrid'),
    t('databases.capabilities.export'),
    t('common.terms.sshTunnels'),
    t('databases.capabilities.sslModes'),
    t('common.terms.osKeychain'),
  ];
}

export function sqlCapabilities(t: T): string[] {
  return [
    t('databases.capabilities.sqlEditor'),
    t('common.terms.schemaDesigner'),
    t('features.erd.title'),
  ];
}

export function pillars(t: T): Pillar[] {
  return [
    {
      title: t('pillars.native.title'),
      body: t('pillars.native.body'),
      footnote: t('pillars.native.footnote'),
    },
    {
      title: t('pillars.local.title'),
      body: t('pillars.local.body'),
      footnote: t('pillars.local.footnote'),
    },
    {
      title: t('pillars.keyboard.title'),
      body: t('pillars.keyboard.body'),
      footnote: t('pillars.keyboard.footnote'),
    },
  ];
}

export function features(t: T): Feature[] {
  return [
    { title: t('features.tableGrid.title'), body: t('features.tableGrid.body') },
    { title: t('common.terms.sqlEditor'), body: t('features.sqlEditor.body') },
    { title: t('features.erd.title'), body: t('features.erd.body') },
    { title: t('common.terms.schemaDesigner'), body: t('features.schemaDesigner.body') },
    { title: t('features.ssh.title'), body: t('features.ssh.body') },
    { title: t('features.palette.title'), body: t('features.palette.body') },
  ];
}

export function architecture(t: T): Feature[] {
  return [
    { title: t('architecture.session.title'), body: t('architecture.session.body') },
    { title: t('architecture.window.title'), body: t('architecture.window.body') },
    { title: t('architecture.machine.title'), body: t('architecture.machine.body') },
  ];
}

export function cta(t: T) {
  return { title: t('cta.title'), emphasis: t('cta.emphasis'), body: t('cta.body') };
}

export function faq(t: T): FaqItem[] {
  return [
    { q: t('faq.databases.q'), a: t('faq.databases.a') },
    { q: t('faq.passwords.q'), a: t('faq.passwords.a') },
    { q: t('faq.offline.q'), a: t('faq.offline.a') },
    { q: t('faq.ssh.q'), a: t('faq.ssh.a') },
    { q: t('faq.install.q'), a: t('faq.install.a') },
    { q: t('faq.why.q'), a: t('faq.why.a') },
    { q: t('faq.openSource.q'), a: t('faq.openSource.a') },
    { q: t('faq.production.q'), a: t('faq.production.a') },
    { q: t('faq.supabase.q'), a: t('faq.supabase.a') },
    { q: t('faq.atlas.q'), a: t('faq.atlas.a') },
  ];
}
