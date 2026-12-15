import type { Translation } from '@db/i18n';
import type { settings as en } from '../en/settings';

export const settings = {
  state: {
    on: 'Activado',
    off: 'Desactivado',
  },
  keychain: {
    storedIn:
      'Cuando está activado, las contraseñas y los secretos de SSH se guardan en el almacén seguro del sistema ({store}). Cuando está desactivado, se guardan localmente en un archivo que solo tú puedes leer.',
    notFound:
      'No se encontró un almacén seguro del sistema ({store}). Las contraseñas se guardan en un archivo local que solo tú puedes leer.',
    lessSecure:
      'El almacenamiento local de secretos es menos seguro. Activa el almacén seguro del sistema ({store}) para proteger las credenciales con el sistema operativo.',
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
      'Las animaciones vienen activadas por defecto. Elige Seguir el sistema para respetar la configuración de reducir movimiento de tu sistema operativo, o Reducido para desactivar casi todas las animaciones.',
  },
  updates: {
    title: 'Actualizaciones',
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
