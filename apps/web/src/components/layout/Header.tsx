import { Download } from 'lucide-react';
import { BrandMark } from '../BrandMark';
import { LanguageSwitcher } from '../LanguageSwitcher';
import { Wordmark } from '../Wordmark';
import { RELEASES_URL } from '../../lib/site';
import { useI18n } from '../../i18n';
import { useLatestRelease } from '../../lib/useLatestRelease';

const NAV = [
  { href: '#showcase', labelKey: 'nav.showcase' },
  { href: '#databases', labelKey: 'nav.databases' },
  { href: '#pillars', labelKey: 'nav.philosophy' },
  { href: '#features', labelKey: 'nav.features' },
  { href: '#architecture', labelKey: 'nav.architecture' },
  { href: '#changelog', labelKey: 'nav.changelog' },
  { href: '#faq', labelKey: 'nav.faq' },
  // { href: '#testimonials', labelKey: 'Testimonials' },
] as const;

export function Header() {
  const { version } = useLatestRelease();
  const { locale, t } = useI18n();
  return (
    <header className="sticky top-0 z-40 bg-background/80 backdrop-blur-md border-b border-border/70">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <a href="#top" className="flex items-center gap-3 shrink-0 lg:justify-self-start">
          <BrandMark />
          <span className="font-bold text-lg tracking-tight text-foreground whitespace-nowrap">
            <Wordmark />
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-mono font-semibold hidden sm:inline-block">
            v{version}
          </span>
        </a>

        <nav
          // Translated labels are wider than the English ones; below xl they would push the header past the viewport.
          className={`hidden ${locale === 'en' ? 'lg:flex' : 'xl:flex'} items-center justify-center gap-7 text-xs font-medium text-muted-foreground`}
          aria-label={t('nav.pageLabel')}
        >
          {NAV.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="hover:text-foreground transition-colors whitespace-nowrap"
            >
              {t(item.labelKey)}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-2 shrink-0 lg:justify-self-end">
          <LanguageSwitcher variant="compact" />
          <a
            href={RELEASES_URL}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:opacity-90 text-primary-foreground text-xs font-semibold shadow-md shadow-primary/20 shrink-0 lg:justify-self-end"
          >
            <Download className="w-3.5 h-3.5" />
            {t('common.actions.download')}
          </a>
        </div>
      </div>
    </header>
  );
}
