import type { Translation } from '@db/i18n';
import type { connection as en } from '../en/connection';

export const connection = {
  errors: {
    nameRequired: 'Ingresa un nombre',
    hostRequired: 'Ingresa el host',
    databaseNameRequired: 'Ingresa el nombre de la base de datos',
    usernameRequired: 'Ingresa el usuario',
    passwordRequired: 'Ingresa la contraseña',
    sshHostRequired: 'Ingresa el servidor SSH',
    sshUserRequired: 'Ingresa el usuario SSH',
    sshPasswordRequired: 'Ingresa la contraseña SSH',
    sshKeyPathRequired: 'Ingresa la ruta de la clave privada',
  },
  security: {
    productionPlaintext:
      'Las conexiones de producción deben usar SSL. Las credenciales y los datos se enviarán en texto plano.',
    remoteHost: 'Este host no es local. Activa SSL para cifrar las credenciales y los datos en tránsito.',
  },
  tabs: {
    security: 'SSH / SSL',
  },
  string: {
    label: 'Cadena de conexión',
    placeholder: 'Pega aquí tu cadena de conexión…',
    ignoredOptions: 'Opciones ignoradas: {options}',
    orManual: 'o completa manualmente',
    sessionPooler:
      'El puerto 6543 es el pooler de transacciones de Supabase, que no admite instrucciones preparadas. Bizzi DB usará el pooler de sesión en el puerto 5432.',
    passwordPlaceholder: 'Reemplaza el marcador con la contraseña de tu base de datos.',
  },
  engine: 'Motor de base de datos',
  name: 'Nombre de la conexión',
  folder: 'Carpeta',
  ungrouped: 'Sin carpeta',
  host: 'Host / Endpoint',
  hostHint:
    'Copia la cadena desde Connect en el panel de Supabase. Usa el pooler de sesión si tu red no tiene IPv6.',
  port: 'Puerto',
  databaseName: 'Nombre de la base de datos',
  databaseOptional: 'opcional, define el esquema predeterminado',
  username: 'Usuario',
  password: 'Contraseña',
  params: {
    srv: 'Usar lista de semillas DNS (SRV)',
    authSource: 'Base de datos de autenticación',
    authMechanism: 'Mecanismo de autenticación',
    replicaSet: 'Replica set',
    directConnection: 'Conexión directa',
    readPreference: 'Preferencia de lectura',
    hosts: 'Hosts adicionales',
  },
  paramOptions: {
    default: 'Predeterminado',
    primary: 'Primario',
    primaryPreferred: 'Primario preferido',
    secondary: 'Secundario',
    secondaryPreferred: 'Secundario preferido',
    nearest: 'Más cercano',
  },
  environment: 'Entorno',
  environments: {
    development: 'Desarrollo',
    staging: 'Preproducción',
    production: 'Producción',
  },
  poolSize: 'Tamaño del pool',
  poolTotal:
    'Puede abrir hasta {total} conexiones con tu proyecto: este pool y {extra} más para revisar el esquema, el resumen y la búsqueda de usuarios.',
  ssl: {
    modes: {
      disabled: 'Desactivado',
      require: 'Requerir',
      enabled: 'Activado',
    },
    help: 'Desactivado no cifra la conexión. Requerir cifra y acepta cualquier certificado. Activado cifra y verifica la cadena de certificados.',
  },
  ssh: {
    tunnel: 'Túnel SSH',
    off: 'Desactivado',
    on: 'Mediante SSH',
    server: 'Servidor SSH',
    authentication: 'Autenticación',
    authenticationAria: 'Autenticación SSH',
    methods: {
      password: 'Contraseña',
      privateKey: 'Clave privada',
    },
    password: 'Contraseña SSH',
    needsStore: 'La autenticación SSH con contraseña requiere el {store}.',
    enableStore: 'Activar {store}',
    privateKey: 'Clave privada',
    import: 'Importar',
    passphrase: 'Frase de contraseña',
    keepPassphrase: 'Déjalo en blanco para conservar la frase de contraseña actual',
  },
  hostKey: {
    title: '¿Confiar en este servidor SSH?',
    intro:
      'Bizzi DB aún no conoce {server}. Comprueba que esta huella digital sea la de tu servidor. Tus credenciales solo se envían si confías en él.',
    changedTitle: 'La clave de este servidor SSH cambió',
    changedIntro:
      '{server} mostró una clave distinta de la que tienes como confiable. Es posible que se haya reinstalado el servidor o que alguien esté interceptando la conexión. Tus credenciales no se enviaron.',
    fingerprint: 'Huella digital ({algorithm})',
    trustedKey: 'Clave confiable ({algorithm})',
    newKey: 'Clave nueva ({algorithm})',
    checked: 'Comprobé la clave nueva con quien administra el servidor',
    trust: 'Confiar y conectar',
    replace: 'Reemplazar clave y conectar',
    notAccepted: 'Sin conexión, porque no se aceptó la clave del servidor SSH.',
  },
  actions: {
    test: 'Probar conexión',
    testing: 'Probando…',
    fillRequired: 'Completa todos los campos obligatorios',
    testFailed: 'La prueba falló',
    saveFailed: 'No se pudo guardar la conexión',
  },
} satisfies Translation<typeof en>;
