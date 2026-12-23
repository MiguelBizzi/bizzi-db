import type { Translation } from '@db/i18n';
import type { nav as en } from '../en/nav';

export const nav = {
  pageLabel: 'Página',
  showcase: 'Demonstração',
  databases: 'Bancos de dados',
  philosophy: 'Filosofia',
  features: 'Recursos',
  architecture: 'Arquitetura',
  changelog: 'Novidades',
  faq: 'FAQ',
  releases: 'Versões',
  github: 'GitHub',
  license: 'Licença MIT',
  coffee: 'Me pague um café',
  privacy: 'Este site conta as visitas sem usar cookies. O app em si não tem telemetria.',
} satisfies Translation<typeof en>;
