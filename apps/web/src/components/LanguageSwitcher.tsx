import { LOCALE_LABELS, SUPPORTED_LOCALES, saveStoredLocale } from '@db/i18n';
import { Globe } from 'lucide-react';
import { useI18n } from '../i18n';
import { pathForLocale } from '../lib/localeRoute';

export function LanguageSwitcher({ variant }: { variant: 'compact' | 'full' }) {
  const { locale, t } = useI18n();

  const links = SUPPORTED_LOCALES.map((target) => (
    <a
      key={target}
      href={pathForLocale(target)}
      hrefLang={target}
      lang={target}
      aria-current={target === locale ? 'true' : undefined}
      onClick={() => saveStoredLocale(target)}
      className={
        variant === 'full'
          ? `hover:text-foreground transition-colors ${target === locale ? 'text-foreground font-semibold' : ''}`
          : `block px-3 py-1.5 rounded-lg whitespace-nowrap hover:bg-muted hover:text-foreground ${target === locale ? 'text-foreground font-semibold' : ''}`
      }
    >
      {LOCALE_LABELS[target]}
    </a>
  ));

  if (variant === 'full') {
    return (
      <nav aria-label={t('common.language.label')} className="flex items-center justify-center gap-4">
        {links}
      </nav>
    );
  }

  return (
    <details className="relative group text-xs font-medium text-muted-foreground">
      <summary
        aria-label={t('common.language.label')}
        className="list-none cursor-pointer inline-flex items-center gap-1.5 px-2 py-2 rounded-xl hover:text-foreground [&::-webkit-details-marker]:hidden"
      >
        <Globe className="w-3.5 h-3.5" />
        <span className="hidden sm:inline whitespace-nowrap">{LOCALE_LABELS[locale]}</span>
      </summary>
      <div className="absolute right-0 top-full mt-2 min-w-40 p-1 rounded-xl border border-border bg-card shadow-lg">
        {links}
      </div>
    </details>
  );
}
