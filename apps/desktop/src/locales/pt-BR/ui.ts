import type { Translation } from '@db/i18n';
import type { ui as en } from '../en/ui';

export const ui = {
  copy: {
    copied: 'Copiado',
    failed: 'Não foi possível copiar para a área de transferência',
    copyError: 'Copiar erro',
  },
  moreActions: 'Mais ações',
  sidebarResize: {
    label: 'Redimensionar barra lateral',
    hint: 'Arraste para redimensionar, clique duas vezes para restaurar',
  },
  splitHandle: {
    panes: 'Redimensionar painéis',
    editorAndResults: 'Redimensionar editor e resultados',
  },
  select: {
    searchPlaceholder: 'Buscar…',
    noMatches: 'Nenhum resultado',
  },
} satisfies Translation<typeof en>;
