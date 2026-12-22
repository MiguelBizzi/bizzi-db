import { Check } from 'lucide-react';
import { MongoLogo } from '../MongoLogo';
import { MysqlLogo } from '../MysqlLogo';
import { PostgresLogo } from '../PostgresLogo';
import { SqlServerLogo } from '../SqlServerLogo';
import { SupabaseLogo } from '../SupabaseLogo';
import { useI18n } from '../../i18n';
import { databases, sharedCapabilities, sqlCapabilities, type Database } from '../../lib/content';

const LOGOS: Record<Database['id'], typeof PostgresLogo> = {
  postgres: PostgresLogo,
  mysql: MysqlLogo,
  sqlserver: SqlServerLogo,
  supabase: SupabaseLogo,
  mongodb: MongoLogo,
};

const GLOW: Record<Database['id'], string> = {
  postgres: 'from-[#336791]/25',
  mysql: 'from-[#00758F]/25',
  sqlserver: 'from-[#CC2927]/25',
  supabase: 'from-[#3ECF8E]/25',
  mongodb: 'from-[#13AA52]/25',
};

function CapabilityRow({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <span className="mr-2 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
        {label}
      </span>
      {items.map((item) => (
        <span
          key={item}
          className="rounded-full border border-border bg-card px-3.5 py-1.5 text-xs text-muted-foreground"
        >
          {item}
        </span>
      ))}
    </div>
  );
}

export function Databases() {
  const { t } = useI18n();
  return (
    <section id="databases" className="py-24 border-t border-border scroll-mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-xl mb-14">
          <span className="text-xs uppercase tracking-widest font-mono text-primary font-bold">
            {t('databases.kicker')}
          </span>
          <h2 className="mt-3 text-3xl sm:text-5xl font-extrabold text-foreground tracking-tight leading-[1.1]">
            {t('databases.title')}
          </h2>
          <p className="mt-4 text-base text-muted-foreground leading-relaxed">
            {t('databases.intro')}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-6">
          {databases(t).map((db, index) => {
            const Logo = LOGOS[db.id];
            return (
              <article
                key={db.id}
                className={`group relative overflow-hidden rounded-2xl border border-border bg-card p-8 transition-all duration-300 hover:-translate-y-1 hover:border-primary/40 hover:shadow-xl md:last:col-span-2 lg:last:col-span-3 ${index < 3 ? 'lg:col-span-2' : 'lg:col-span-3'}`}
              >
                <div
                  className={`pointer-events-none absolute inset-x-0 top-0 h-40 bg-gradient-to-b ${GLOW[db.id]} to-transparent opacity-60 transition-opacity group-hover:opacity-100`}
                />
                <div className="relative">
                  <div className="flex items-center gap-4">
                    <span className="flex size-16 items-center justify-center rounded-xl border border-border bg-background shadow-sm">
                      <Logo className="size-11" />
                    </span>
                    <h3 className="text-2xl font-bold text-foreground tracking-tight">
                      {db.name}
                    </h3>
                  </div>
                  <p className="mt-5 text-sm text-muted-foreground leading-relaxed">
                    {db.body}
                  </p>
                  <ul className="mt-6 space-y-2.5">
                    {db.highlights.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-2.5 text-sm text-foreground/90"
                      >
                        <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-8 space-y-4">
          <CapabilityRow label={t('databases.allEngines')} items={sharedCapabilities(t)} />
          <CapabilityRow label={t('databases.sqlEngines')} items={sqlCapabilities(t)} />
        </div>
      </div>
    </section>
  );
}
