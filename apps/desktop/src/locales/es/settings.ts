import type { Translation } from '@db/i18n';
import type { settings as en } from '../en/settings';

export const settings = {
  back: 'Volver',
  groups: {
    personalize: 'Personalización',
    application: 'Aplicación',
  },
  sections: {
    themes: {
      title: 'Temas',
      description: 'Colores, modo claro y oscuro, fuentes y tamaño del texto.',
    },
    language: {
      title: 'Idioma',
      description: 'El idioma de los menús, los botones y los mensajes.',
    },
    accessibility: {
      title: 'Accesibilidad',
      description: 'Cuánto se mueve la interfaz.',
    },
    security: {
      title: 'Seguridad',
      description: 'Dónde se guardan las contraseñas y los secretos de SSH en esta computadora.',
    },
    updates: {
      title: 'Actualizaciones',
      description: 'La versión instalada y las versiones nuevas.',
    },
  },
  themes: {
    mode: {
      label: 'Modo',
      light: 'Claro',
      dark: 'Oscuro',
      system: 'Seguir el sistema',
      now: { light: 'Claro ahora', dark: 'Oscuro ahora' },
    },
    theme: {
      label: 'Tema',
      description: 'Cada tema tiene una versión clara y una oscura.',
    },
    uiFont: {
      label: 'Fuente de la interfaz',
      description: 'Se usa en menús, botones y textos.',
    },
    uiSize: {
      label: 'Tamaño de la interfaz',
      description: 'Ajusta textos, iconos y espacios en conjunto.',
    },
    codeFont: {
      label: 'Fuente del código',
      description: 'Se usa en el editor SQL y en los datos.',
    },
    codeSize: {
      label: 'Tamaño del código y los datos',
      description: 'Texto del editor SQL y de las cuadrículas de datos.',
    },
    fonts: {
      themeDefault: 'Según el tema ({font})',
      notInstalled: '{font} (no instalada)',
      bundled: 'Incluidas en la app',
      installed: 'Instaladas',
      unavailable: 'No se pudieron leer las fuentes instaladas. Las fuentes incluidas en la app siguen disponibles.',
    },
    size: {
      smaller: 'Reducir',
      larger: 'Aumentar',
      reset: 'Volver a {size}',
    },
    sample: {
      label: 'Muestra',
      heading: 'Pedidos de esta semana',
      text: 'La mayoría de los pedidos se pagó el mismo día. Uno sigue con el pago pendiente.',
    },
  },
  state: {
    on: 'Activado',
    off: 'Desactivado',
  },
  keychain: {
    storedIn:
      'Cuando está activado, las contraseñas y los secretos de SSH se guardan en el {store}. Cuando está desactivado, se guardan localmente en un archivo que solo tú puedes leer.',
    notFound:
      'No se encontró el {store}. Las contraseñas se guardan en un archivo local que solo tú puedes leer.',
    lessSecure:
      'El almacenamiento local de secretos es menos seguro. Activa el {store} para proteger las credenciales con el sistema operativo.',
    stores: {
      windows: {
        short: 'Administrador de credenciales de Windows',
        long: 'Administrador de credenciales de Windows',
      },
      linux: {
        short: 'llavero del sistema',
        long: 'llavero Secret Service, como GNOME Keyring o KWallet',
      },
      macos: { short: 'llavero del sistema', long: 'llavero del sistema operativo' },
    },
  },
  motion: {
    label: 'Movimiento',
    system: 'Seguir el sistema',
    reduced: 'Reducido',
    description:
      'Las animaciones vienen activadas de forma predeterminada. Elige Seguir el sistema para respetar la configuración de reducir movimiento de tu sistema operativo, o Reducido para desactivar casi todas las animaciones.',
  },
  updates: {
    version: 'Versión {version}',
    check: 'Buscar actualizaciones',
    retry: 'Reintentar',
    restart: 'Reiniciar para actualizar',
    idle: 'Bizzi DB busca actualizaciones automáticamente y las descarga en segundo plano.',
    checking: 'Buscando actualizaciones…',
    upToDate: 'Tienes la versión más reciente.',
    available: 'La versión {version} está disponible.',
    ready: 'La versión {version} se descargó. Reinicia para terminar la actualización.',
    downloading: 'Descargando actualización…',
    downloadingPercent: 'Descargando actualización… {percent}%',
    installing: 'Instalando la actualización. La app se reiniciará.',
    failure: '{reason}: {message}',
    checkFailed: 'No se pudo buscar actualizaciones',
    downloadFailed: 'No se pudo descargar la actualización',
    installFailed: 'No se pudo instalar la actualización',
  },
} satisfies Translation<typeof en>;
