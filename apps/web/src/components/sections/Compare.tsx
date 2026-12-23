import { Check, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { COMPARISON_CHECKED, comparedClients, fit } from '../../lib/content';

export function Compare() {
  const { t, rich, format } = useI18n();
  const { good, notYet } = fit(t);
  const lists = [
    { title: t('compare.good.title'), items: good, Icon: Check, tone: 'text-primary' },
    { title: t('compare.notYet.title'), items: notYet, Icon: X, tone: 'text-muted-foreground' },
  ];
  const columns = [
    t('compare.columns.client'),
    t('compare.columns.price'),
    t('compare.columns.license'),
    t('compare.columns.runtime'),
    t('compare.columns.engines'),
  ];
  const checked = format.date(new Date(COMPARISON_CHECKED), { dateStyle: 'long', timeZone: 'UTC' });

  return (
    <section id="compare" className="py-24 border-t border-border scroll-mt-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <span className="text-xs uppercase tracking-widest font-mono text-primary font-bold">
          {t('compare.kicker')}
        </span>
        <h2 className="mt-3 text-3xl sm:text-5xl font-extrabold text-foreground tracking-tight leading-[1.08]">
          {t('compare.title')}
        </h2>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-2 gap-12">
          {lists.map(({ title, items, Icon, tone }) => (
            <div key={title}>
              <h3 className="text-xl font-bold text-foreground tracking-tight">{title}</h3>
              <ul className="mt-5 space-y-3">
                {items.map((item) => (
                  <li key={item} className="flex gap-3 text-sm text-muted-foreground leading-relaxed">
                    <Icon aria-hidden className={`mt-1 w-3.5 h-3.5 shrink-0 ${tone}`} />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div
          role="region"
          aria-label={t('compare.caption')}
          tabIndex={0}
          className="mt-14 overflow-x-auto rounded-2xl border border-border bg-card"
        >
          <table className="w-full min-w-[56rem] text-left text-xs leading-relaxed text-muted-foreground">
            <caption className="sr-only">{t('compare.caption')}</caption>
            <thead>
              <tr className="font-mono">
                {columns.map((column) => (
                  <th key={column} scope="col" className="px-5 py-3.5 font-medium">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comparedClients(t).map((client, index) => (
                <tr key={client.name} className={`border-t border-border align-top ${index === 0 ? 'bg-primary/5' : ''}`}>
                  <th scope="row" className="px-5 py-4 font-semibold">
                    <a
                      href={client.url}
                      className={`underline underline-offset-4 decoration-border transition-colors hover:text-primary ${index === 0 ? 'text-primary' : 'text-foreground'}`}
                    >
                      {client.name}
                    </a>
                  </th>
                  <td className="px-5 py-4">{client.price}</td>
                  <td className="px-5 py-4">{client.license}</td>
                  <td className="px-5 py-4">{client.runtime}</td>
                  <td className="px-5 py-4">{client.engines}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-4 max-w-4xl text-xs text-muted-foreground leading-relaxed">
          {rich(
            'compare.note',
            {
              time: (chunk) => (
                <time dateTime={COMPARISON_CHECKED} suppressHydrationWarning>
                  {chunk}
                </time>
              ),
            },
            { date: checked },
          )}
        </p>
      </div>
    </section>
  );
}
