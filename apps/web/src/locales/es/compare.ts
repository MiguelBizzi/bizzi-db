import type { Translation } from '@db/i18n';
import type { compare as en } from '../en/compare';

export const compare = {
  kicker: 'Cómo se compara',
  title: '¿Bizzi DB es para ti?',
  good: {
    title: 'Es buena opción si',
    oneApp: 'Trabajas con PostgreSQL, MySQL, SQL Server, MongoDB o Supabase y quieres una sola app para todos.',
    review: 'Quieres revisar el SQL detrás de una edición antes de que llegue a la base de datos.',
    small: 'Prefieres una app pequeña, pensada para el teclado, sin cuenta y sin plan de pago.',
  },
  notYet: {
    title: 'Busca otra opción si',
    engine: 'Necesitas un motor que no está en esa lista.',
    entra: 'Inicias sesión en SQL Server con cuentas de Windows o de Microsoft Entra. Bizzi DB solo admite el inicio de sesión SQL.',
    team: 'Necesitas espacios de trabajo compartidos en equipo o sincronización en la nube. Aquí todo se queda en tu máquina.',
    arm: 'Usas Linux en ARM. Las versiones para Linux son solo x86_64.',
  },
  caption: 'Bizzi DB y otros cuatro clientes de bases de datos',
  columns: {
    client: 'Cliente',
    price: 'Precio',
    license: 'Licencia',
    runtime: 'Hecho con',
    engines: 'Compatibles aquí',
  },
  price: {
    free: 'Gratis',
    dbeaver: 'Gratis; edición PRO de pago',
    tableplus: 'Gratis con límites; licencia de pago',
    beekeeper: 'Gratis; ediciones de pago',
  },
  paidLicense: 'Licencia de pago',
  runtime: {
    bizzi: 'Rust, WebView del sistema',
    tableplus: 'Nativo',
    pgadmin: 'Python y React, escritorio o servidor',
  },
  engines: {
    dbeaver: 'PostgreSQL, MySQL, SQL Server. MongoDB en PRO',
    beekeeper: 'PostgreSQL, MySQL, SQL Server. MongoDB en las ediciones de pago',
  },
  note:
    'Solo aparecen los motores que admite Bizzi DB; algunos de estos clientes admiten muchos más. Supabase funciona sobre PostgreSQL, así que cualquier cliente de PostgreSQL puede conectarse. Verificado el <time>{date}</time> en el sitio de cada proyecto.',
} satisfies Translation<typeof en>;
