import { useI18n } from '../../i18n';
import { ProductShowcase } from '../showcase/ProductShowcase';

export function Showcase() {
  const { t } = useI18n();
  return (
    <section id="showcase" className="pb-20">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center space-y-2 mb-6">
          <span className="block text-xs uppercase tracking-widest font-mono text-primary font-bold">
            {t('showcase.kicker')}
          </span>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            {t('showcase.title')}
          </h2>
          <p className="text-sm text-muted-foreground max-w-xl mx-auto">
            {t('showcase.intro')}
          </p>
        </div>
        <ProductShowcase />
      </div>
    </section>
  );
}
