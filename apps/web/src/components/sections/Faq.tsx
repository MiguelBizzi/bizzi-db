import { ChevronDown } from 'lucide-react';
import { useI18n } from '../../i18n';
import { faq } from '../../lib/content';

export function Faq() {
  const { t } = useI18n();

  return (
    <section id="faq" className="py-20 border-t border-border bg-card/20">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="text-center space-y-3">
          <span className="text-xs uppercase tracking-widest font-mono text-primary font-bold">
            {t('nav.faq')}
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold text-foreground tracking-tight">
            {t('faq.title')}
          </h2>
        </div>

        <div className="space-y-3">
          {faq(t).map((item, idx) => (
            <details
              key={item.q}
              name="faq"
              open={idx === 0}
              className="group rounded-xl border border-border bg-card overflow-hidden"
            >
              <summary className="list-none cursor-pointer p-4 flex items-center justify-between gap-4 font-semibold text-sm text-foreground hover:text-primary group-open:text-primary transition-colors [&::-webkit-details-marker]:hidden">
                <h3>{item.q}</h3>
                <ChevronDown className="w-4 h-4 transition-transform duration-200 shrink-0 text-muted-foreground group-open:rotate-180 group-open:text-primary" />
              </summary>
              <div className="px-4 pb-4 text-xs text-muted-foreground leading-relaxed border-t border-border/40 pt-3">
                {item.a}
              </div>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
