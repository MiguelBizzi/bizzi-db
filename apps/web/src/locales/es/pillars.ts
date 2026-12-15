import type { Translation } from '@db/i18n';
import type { pillars as en } from '../en/pillars';

export const pillars = {
  kicker: 'Diseño central',
  title: 'Construido como una herramienta de bases de datos nativa',
  intro: 'Rust para la sesión. Tauri para la ventana. La interfaz no se interpone entre tú y tus datos.',
  native: {
    title: 'Nativo con Tauri, no Electron',
    body: 'Bizzi DB es una aplicación de escritorio en Tauri 2. La ventana es una WebView del sistema. Los pools de conexiones, la ejecución de SQL y los túneles SSH corren en Rust, sin un proceso de Chromium incluido.',
    footnote: 'Núcleo en Rust · ventana Tauri 2',
  },
  local: {
    title: 'Local primero, para cualquier base de datos',
    body: 'Las contraseñas se quedan en tu máquina, en el llavero del sistema cuando lo activas. El texto de tus consultas nunca sale de la app. No hay cuenta en la nube ni telemetría.',
    footnote: 'Llavero · sin sincronización remota',
  },
  keyboard: {
    title: 'Espacio de trabajo pensado para el teclado',
    body: 'Salta entre tablas y consultas con la paleta de comandos, ejecuta SQL con Mod-Enter y mantén las ediciones en espera hasta que revises las instrucciones generadas.',
    footnote: '⌘K / Ctrl+K · Mod-Enter para ejecutar',
  },
} satisfies Translation<typeof en>;
