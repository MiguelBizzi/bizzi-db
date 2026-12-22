import type { Translation } from '@db/i18n';
import type { faq as en } from '../en/faq';

export const faq = {
  title: 'Preguntas frecuentes',
  databases: {
    q: '¿Qué bases de datos admite Bizzi DB?',
    a: 'PostgreSQL, MySQL, SQL Server (2017 o posterior, inicio de sesión SQL), MongoDB y Supabase. Cada uno funciona con un adaptador nativo en Rust, y el de Supabase se construye sobre el de PostgreSQL. Las bases de datos SQL comparten la cuadrícula, el editor SQL, el ERD y el diseñador de esquema; MongoDB abre las colecciones en la misma cuadrícula y acepta comandos del shell en la pestaña de consulta. Elige el motor al agregar una conexión.',
  },
  passwords: {
    q: '¿Dónde se guardan las contraseñas de las conexiones?',
    a: 'En tu máquina. Activa el llavero del sistema en Configuración o guarda los secretos en un archivo local dentro del directorio de datos de la app. No se sube nada.',
  },
  offline: {
    q: '¿Funciona sin internet?',
    a: 'Sí. La app de escritorio no necesita internet para conectarse a instancias locales o privadas de PostgreSQL, MySQL, SQL Server y MongoDB, ni a un Supabase que corra en tu máquina. La búsqueda de actualizaciones usa GitHub Releases solo cuando se lo pides.',
  },
  ssh: {
    q: '¿Puedo conectarme por SSH?',
    a: 'Sí. Una conexión puede abrir un túnel SSH con contraseña o con clave privada. El túnel llega a un solo host, así que no funciona con direcciones mongodb+srv ni con conexiones de MongoDB que incluyen varios hosts. Los modos SSL se configuran por perfil.',
  },
  install: {
    q: '¿Cómo se instala?',
    a: 'Descarga el DMG universal para macOS, el instalador x64 para Windows o el .deb o AppImage para Linux x86_64 desde la última versión en GitHub. En Windows, el instalador aún no tiene firma de código, así que la primera vez SmartScreen muestra "Windows protegió su PC": elige Más información y luego Ejecutar de todas formas. Las actualizaciones posteriores se instalan desde la propia app y se verifican antes de ejecutarse.',
  },
  why: {
    q: '¿Por qué Rust y Tauri?',
    a: 'Rust ejecuta la sesión con la base de datos, SSH y la validación, para que la gestión de las conexiones quede fuera del hilo de la interfaz. Tauri 2 lo envuelve en una ventana nativa con la WebView del sistema, en lugar de incluir Chromium.',
  },
} satisfies Translation<typeof en>;
