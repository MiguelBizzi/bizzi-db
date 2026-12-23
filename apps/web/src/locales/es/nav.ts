import type { Translation } from '@db/i18n';
import type { nav as en } from '../en/nav';

export const nav = {
  pageLabel: 'Página',
  showcase: 'Demostración',
  databases: 'Bases de datos',
  philosophy: 'Filosofía',
  features: 'Funciones',
  architecture: 'Arquitectura',
  changelog: 'Cambios',
  faq: 'Preguntas',
  releases: 'Versiones',
  github: 'GitHub',
  license: 'Licencia MIT',
  coffee: 'Invítame un café',
} satisfies Translation<typeof en>;
