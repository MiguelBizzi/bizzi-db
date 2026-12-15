import { Coffee } from 'lucide-react';
import { DownloadButtons } from '../DownloadButtons';
import { BrandMark } from '../BrandMark';
import { useI18n } from '../../i18n';
import { cta } from '../../lib/content';
import { SUPPORT_URL } from '../../lib/site';

export function Cta() {
  const { t } = useI18n();
  const copy = cta(t);
  return (
    <section className="py-20 border-t border-border relative overflow-hidden bg-gradient-to-b from-background to-primary/5">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-8 relative z-10">
        <div className="inline-flex">
          <BrandMark />
        </div>

        <div className="space-y-3 max-w-3xl mx-auto">
          <h2 className="text-3xl sm:text-5xl font-extrabold text-foreground tracking-tight">
            {copy.title}{' '}
            <span className="text-primary">{copy.emphasis}</span>
          </h2>
          <p className="text-base text-muted-foreground max-w-xl mx-auto">
            {copy.body}
          </p>
        </div>

        <DownloadButtons />

        <div className="flex flex-col items-center gap-3">
          <p className="text-sm text-muted-foreground">{t('cta.enjoying')}</p>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl bg-[#FFDD00] px-5 py-2.5 text-sm font-semibold text-[#0D0C22] shadow-md shadow-black/10 transition-transform hover:-translate-y-0.5 hover:brightness-95"
          >
            <Coffee className="w-4 h-4" />
            {t('nav.coffee')}
          </a>
        </div>

        <div className="pt-4 flex flex-wrap items-center justify-center gap-6 text-xs text-muted-foreground font-mono">
          <span>{t('cta.requirements.macos')}</span>
          <span>{t('cta.requirements.windows')}</span>
          <span>{t('cta.requirements.linux')}</span>
        </div>
      </div>
    </section>
  );
}
