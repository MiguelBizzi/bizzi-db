import type { Translation } from '@db/i18n';
import type { enWeb } from '../en';
import { architecture } from './architecture';
import { changelog } from './changelog';
import { compare } from './compare';
import { cta } from './cta';
import { databases } from './databases';
import { faq } from './faq';
import { features } from './features';
import { hero } from './hero';
import { meta } from './meta';
import { nav } from './nav';
import { pillars } from './pillars';
import { showcase } from './showcase';

export const ptBRWeb = {
  meta,
  nav,
  hero,
  databases,
  pillars,
  features,
  architecture,
  showcase,
  changelog,
  compare,
  faq,
  cta,
} satisfies Translation<typeof enWeb>;
