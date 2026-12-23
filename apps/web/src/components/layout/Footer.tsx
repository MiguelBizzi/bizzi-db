import { BrandMark } from '../BrandMark';
import { LanguageSwitcher } from '../LanguageSwitcher';
import { Wordmark } from '../Wordmark';
import { useI18n } from '../../i18n';
import {
  LICENSE_URL,
  PRODUCT_NAME,
  RELEASES_URL,
  REPO_URL,
  SUPPORT_URL,
} from '../../lib/site';

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="py-10 border-t border-border bg-card text-xs text-muted-foreground">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 sm:grid-cols-3 items-center gap-4">
        <div className="flex items-center gap-2 justify-center sm:justify-start">
          <BrandMark size="sm" />
          <span className="font-semibold text-foreground"><Wordmark /></span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <a
            href={RELEASES_URL}
            className="hover:text-foreground transition-colors"
          >
            {t('nav.releases')}
          </a>
          <a
            href={REPO_URL}
            className="hover:text-foreground transition-colors"
          >
            {t('nav.github')}
          </a>
          <a
            href={LICENSE_URL}
            className="hover:text-foreground transition-colors"
          >
            {t('nav.license')}
          </a>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-foreground transition-colors"
          >
            {t('nav.coffee')}
          </a>
        </div>

        <div className="font-mono text-[11px] text-center sm:text-right">
          {/* The page may be opened in a later year than the one it was prerendered in. */}
          © <span suppressHydrationWarning>{new Date().getFullYear()}</span> {PRODUCT_NAME}
        </div>

        <div className="sm:col-span-3">
          <LanguageSwitcher variant="full" />
        </div>

        <p className="sm:col-span-3 text-center text-[11px]">{t('nav.privacy')}</p>
      </div>
    </footer>
  );
}
