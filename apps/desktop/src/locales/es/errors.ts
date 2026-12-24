import type { Translation } from '@db/i18n';
import type { errors as en } from '../en/errors';

export const errors = {
  invoke: {
    fallback: 'Error de ejecución',
  },
  query: {
    noMessage: 'La consulta falló sin ningún mensaje del servidor.',
    categories: {
      syntax: 'Error de sintaxis',
      reference: 'Error de referencia',
      constraint: 'Violación de restricción',
      permission: 'Permiso denegado',
      connection: 'Error de conexión',
      timeout: 'Tiempo de espera agotado',
      generic: 'Error',
    },
    facts: {
      detail: 'Detalle',
      constraint: 'Restricción',
      hint: 'Sugerencia',
    },
    lineColumn: 'Línea {line}, columna {column}',
    line: 'Línea {line}',
  },
  rust: {
    folderNameRequired: 'Ingresa el nombre de la carpeta',
    hostRequired: 'Ingresa el host',
    sqlServerNamedInstance:
      'Las instancias con nombre de SQL Server no son compatibles. Usa un host y un puerto.',
    portRange: 'El puerto debe estar entre {min} y {max}',
    dialectNotSupported: '{dialect} no es compatible',
    databaseRequired: 'Ingresa la base de datos',
    usernameRequired: 'Ingresa el usuario',
    sshHostRequired: 'Ingresa el host SSH',
    sshPortRange: 'El puerto SSH debe estar entre {min} y {max}',
    sshUsernameRequired: 'Ingresa el usuario SSH',
    sshPasswordNeedsCredentialManager:
      'La autenticación SSH con contraseña requiere el Administrador de credenciales de Windows',
    sshPasswordNeedsKeychain: 'La autenticación SSH con contraseña requiere el llavero del sistema',
    sshPasswordRequired: 'Ingresa la contraseña SSH',
    sshPrivateKeyRequired: 'Ingresa la clave privada SSH',
    noStoredPassword: 'No hay una contraseña guardada para esta conexión',
    passwordRequired: 'Ingresa la contraseña',
    connectionNotFound: 'Conexión no encontrada',
    notConnected: 'No conectado',
    notSqlConnection: 'Esta conexión es de una base de documentos; los comandos SQL no están disponibles',
    notDocumentConnection: 'Esta conexión es de una base SQL; los comandos de documentos no están disponibles',
    dialectNotSql: '{dialect} es una base de documentos; SQL no está disponible en esta conexión',
    dialectNotDocument: '{dialect} es una base SQL; los comandos de documentos no están disponibles',
    unknownOption: 'Opción de conexión desconocida: {key}',
    invalidOption: 'La opción de conexión {key} no es válida',
    sshSingleHost:
      'Los túneles SSH se conectan a un solo host. Desactiva SRV y quita los hosts adicionales, o desactiva SSH.',
    keyringUnavailableLinux:
      'El llavero del sistema no está disponible. Desbloquea o inicia tu llavero (GNOME Keyring o KWallet) e inténtalo de nuevo.',
    keychainUnavailable: 'El llavero del sistema no está disponible.',
    keychainNotSaved: 'El llavero del sistema no guardó la contraseña.',
    sshTaskFailed: 'Falló la tarea del túnel SSH: {e}',
    sshConnectFailed: 'Falló la conexión SSH: {e}',
    sshSessionFailed: 'Falló la sesión SSH: {e}',
    sshHandshakeFailed: 'Falló el handshake SSH: {e}',
    sshBindFailed: 'No se pudo abrir el puerto del túnel SSH: {e}',
    sshAddressFailed: 'No se pudo obtener la dirección del túnel SSH: {e}',
    sshPasswordAuthFailed: 'Falló la autenticación SSH con contraseña: {e}',
    sshKeyAuthFailed: 'Falló la autenticación SSH con clave: {e}',
    sshAuthFailed: 'Falló la autenticación SSH',
    srvHostNoPort: 'SRV requiere un nombre de host sin puerto, como cluster0.example.net',
    unknownReadPreference: 'Preferencia de lectura desconocida: {other}',
    ttlSeconds: 'El TTL debe ser de cero o más segundos.',
    validationLevel: 'El nivel de validación debe ser off, moderate o strict.',
    validationAction: 'La acción de validación debe ser warn o error.',
    noIdReplace: 'El documento cargado no tiene _id, así que no se puede reemplazar.',
    idChanged: 'El _id no se puede cambiar. Inserta una copia y elimina el original.',
    idIndexDrop: 'El índice _id no se puede eliminar.',
    documentChanged:
      'El documento cambió en el servidor después de cargarse. Vuelve a cargarlo y aplica tu edición otra vez.',
    unrepresentable:
      'Este documento no se puede guardar desde su forma de texto: contiene un valor que Extended JSON no puede expresar con exactitud (por ejemplo, un subdocumento cuya única clave es "$oid"). Edítalo con una consulta.',
    noDatabaseSelected: 'No hay una base de datos seleccionada. Ejecuta use <database> primero.',
    filterNeedsField: 'Un filtro necesita un nombre de campo.',
    connected: 'Conectado ({version})',
    connectTimeout: 'El servidor no respondió en 15 segundos.',
    serverUnreachable: 'No se pudo acceder al servidor: {cause}',
    tlsFailed: 'Falló la conexión TLS: {cause}',
    rootCertificate: 'No se pudo leer un certificado raíz de confianza: {e}',
    userSearchTooSlow:
      'Ningún usuario tiene exactamente este correo o teléfono, y buscarlo dentro de otros tardó demasiado, así que la búsqueda se detuvo. Escribe el correo, teléfono o ID completo.',
    noProjectOverview: 'Esta base de datos no tiene un resumen del proyecto',
    ipv6Hint:
      'Es posible que este host solo sea accesible por IPv6. Si tu red no tiene IPv6, usa la cadena del pooler de sesión desde Connect en el panel de Supabase.',
  },
} satisfies Translation<typeof en>;
