import type { Translation } from '@db/i18n';
import type { ui as en } from '../en/ui';

export const ui = {
  copy: {
    copied: 'Copiado',
    failed: 'No se pudo copiar al portapapeles',
    copyError: 'Copiar error',
  },
  moreActions: 'Más acciones',
  sidebarResize: {
    label: 'Cambiar el tamaño de la barra lateral',
    hint: 'Arrastra para cambiar el tamaño, haz doble clic para restablecer',
  },
  splitHandle: {
    panes: 'Cambiar el tamaño de los paneles',
    editorAndResults: 'Cambiar el tamaño del editor y los resultados',
  },
  select: {
    searchPlaceholder: 'Buscar…',
    noMatches: 'Sin resultados',
  },
} satisfies Translation<typeof en>;
