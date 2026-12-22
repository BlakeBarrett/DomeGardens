// Structured data for the marketing page, built from the same dictionary as
// the visible copy so JSON-LD never drifts from what the page says — in either
// language. Used by server/marketing.js (SSR for crawlers) and by the page's
// inline script (keeps structured data in step when the language toggle is
// used without a reload).
//
// Usage: buildMarketingJsonLd(t) where t(key) -> localized string.

export function buildMarketingJsonLd(t) {
  const faq = (q, a) => ({
    '@type': 'Question',
    name: t(q),
    acceptedAnswer: { '@type': 'Answer', text: t(a) },
  });
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'VideoGame',
        name: 'Dome Gardens',
        url: 'https://domegardens.co/',
        description: t('marketing.desc'),
        inLanguage: ['en', 'es', 'pt'],
        genre: ['Simulation', 'Casual game', 'Multiplayer'],
        playMode: 'MultiPlayer',
        applicationCategory: 'Game',
        operatingSystem: 'Web browser',
        isAccessibleForFree: true,
        image: 'https://domegardens.co/public/icons/og-image.png',
        codeRepository: 'https://github.com/BlakeBarrett/DomeGardens',
        license: 'https://github.com/BlakeBarrett/DomeGardens/blob/main/LICENSE',
      },
      {
        '@type': 'FAQPage',
        mainEntity: [
          faq('marketing.faq3Q', 'marketing.faq3A'),
          faq('marketing.faq1Q', 'marketing.faq1A'),
          faq('marketing.faq2Q', 'marketing.faq2A'),
        ],
      },
      {
        '@type': 'WebSite',
        name: 'Dome Gardens',
        url: 'https://domegardens.co/',
      },
    ],
  };
}
