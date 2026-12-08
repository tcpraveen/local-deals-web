'use client';

import Link from 'next/link';
import { Compass, Phone } from 'lucide-react';
import DealTimer from '@/app/DealTimer';
import DealVoucherActions from '@/app/components/DealVoucherActions';
import { Deal } from '@/lib/deals';
import { PublicStoreReview } from '@/lib/publicDeals';
import { useStoredLanguage } from '@/lib/useStoredLanguage';

const TRANSLATIONS: Record<string, string> = {
  'Back to all deals': 'அனைத்து சலுகைகளுக்குத் திரும்பு',
  'Verified local merchant': 'சரிபார்க்கப்பட்ட உள்ளூர் வணிகர்',
  'Customer Reviews': 'வாடிக்கையாளர் மதிப்புரைகள்',
  'No customer reviews yet.': 'இன்னும் வாடிக்கையாளர் மதிப்புரைகள் இல்லை.',
  'View Deal': 'சலுகையைப் பார்க்கவும்',
  'Call Shop': 'கடையை அழைக்கவும்',
  'Get Directions': 'வழியைப் பெறுங்கள்',
  'Landmark': 'அருகிலுள்ள அடையாளம்',
  'Terms': 'விதிமுறைகள்',
  'Valid on in-store purchases': 'கடையில் வாங்குவதற்கு மட்டும் செல்லுபடியாகும்',
};

function localizeLandmark(landmark: string, language: 'en' | 'ta'): string {
  if (language === 'en') return landmark;
  const knownLandmarks: Record<string, string> = {
    'Near Main Bazaar': 'மெயின் பஜாருக்கு அருகில்',
    'Near Authoor': 'ஆத்தூருக்கு அருகில்',
  };
  return knownLandmarks[landmark] || landmark.replace(/^Near\s+/i, 'அருகில் ');
}

function directionsUrl(deal: Deal): string {
  if (deal.google_maps_url) return deal.google_maps_url;
  if (typeof deal.lat === 'number' && typeof deal.lng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${deal.lat},${deal.lng}&travelmode=driving`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${deal.business}, ${deal.store_address || deal.location || ''}`
  )}`;
}

export default function ShopfrontExperience({
  deals,
  reviews,
}: {
  deals: Deal[];
  reviews: PublicStoreReview[];
}) {
  const [language, setLanguage] = useStoredLanguage();
  const translate = (text: string) => language === 'ta' ? TRANSLATIONS[text] || text : text;

  const store = deals[0];
  if (!store) return null;

  const storeName = store.storeName || store.business;
  const ratings = reviews.map((review) => Number(review.rating)).filter(Number.isFinite);
  const averageRating = typeof store.rating === 'number'
    ? store.rating
    : ratings.length
      ? ratings.reduce((total, rating) => total + rating, 0) / ratings.length
      : undefined;
  const phone = (store.whatsappNumber || store.phone || '').replace(/\D/g, '');
  const whatsappNumber = phone.length === 10 ? `91${phone}` : phone;
  const landmark = localizeLandmark(
    store.landmark?.trim() || (store.location ? `Near ${store.location}` : 'Near Main Bazaar'),
    language
  );

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 pb-24 text-slate-100 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="text-sm font-semibold text-slate-400 transition hover:text-white">
            ← {translate('Back to all deals')}
          </Link>
          <div role="group" aria-label="Select language" className="inline-flex items-center rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-xs font-bold">
            <button type="button" onClick={() => setLanguage('en')} aria-pressed={language === 'en'} className={`rounded-md px-2.5 py-1 ${language === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>EN</button>
            <span className="px-0.5 text-slate-600" aria-hidden="true">|</span>
            <button type="button" onClick={() => setLanguage('ta')} aria-pressed={language === 'ta'} className={`rounded-md px-2.5 py-1 ${language === 'ta' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>தமிழ்</button>
          </div>
        </div>

        <header className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-8">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              {store.logo_url && <img src={store.logo_url} alt="" className="h-14 w-14 shrink-0 rounded-2xl border border-slate-700 object-cover sm:h-16 sm:w-16" />}
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-blue-300">{translate('Verified local merchant')}</p>
                <h1 className="mt-1 break-words text-2xl font-black text-white sm:text-3xl">{storeName}</h1>
                <p className="mt-1 break-words text-sm text-slate-400">{store.store_address || store.address || store.location}</p>
                <p className="mt-1 break-words text-xs text-slate-500">
                  {translate('Landmark')}: {landmark}
                </p>
                {store.opening_time && store.closing_time && (
                  <p className="mt-1 text-xs text-slate-400">
                    {language === 'ta' ? 'கடை நேரம்' : 'Operating hours'}: {store.opening_time} – {store.closing_time}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {typeof averageRating === 'number' && (
                <span className="flex min-h-10 items-center rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 text-sm font-bold text-amber-200">
                  ★ {averageRating.toFixed(1)} ({store.review_count ?? store.reviewsCount ?? reviews.length})
                </span>
              )}
              {phone && (
                <a href={`tel:${phone}`} className="flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-500">
                  <Phone size={15} aria-hidden="true" /> {translate('Call Shop')}
                </a>
              )}
              {whatsappNumber && (
                <a href={`https://wa.me/${whatsappNumber}`} target="_blank" rel="noopener noreferrer" className="flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-600">
                  💬 WhatsApp
                </a>
              )}
              <a href={directionsUrl(store)} target="_blank" rel="noopener noreferrer" className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700">
                <Compass size={15} aria-hidden="true" /> {translate('Get Directions')}
              </a>
            </div>
          </div>
        </header>

        <section>
          <h2 className="mb-4 text-xl font-black text-white">
            {language === 'ta' ? 'செயலில் உள்ள சலுகைகள்' : 'Active Deals'} <span className="text-sm font-semibold text-slate-500">({deals.length})</span>
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {deals.map((deal) => (
              <article key={deal.id} className="min-w-0 overflow-hidden rounded-3xl border border-slate-800 bg-slate-900">
                {(deal.image_url || deal.image) && (
                  <img src={deal.image_url || deal.image} alt="" className="h-48 w-full object-cover" />
                )}
                <div className="space-y-3 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="min-w-0 break-words text-lg font-bold text-white">{deal.title}</h3>
                    <span className="shrink-0 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-black text-emerald-950">
                      {deal.discountBadge || deal.discount}
                    </span>
                  </div>
                  {deal.description && <p className="break-words text-sm text-slate-300">{deal.description}</p>}
                  <p className="text-xl font-black text-white">
                    {deal.deal_price !== undefined ? `₹${deal.deal_price}` : deal.discountPrice !== undefined ? `₹${deal.discountPrice}` : deal.discount}
                  </p>
                  <DealTimer expiresAt={deal.expires_at} isDemo={deal.is_demo} language={language} />
                  <p className="break-words text-xs text-slate-400">{translate('Landmark')}: {localizeLandmark(deal.landmark || store.landmark || landmark, language)}</p>
                  <p className="break-words text-xs text-slate-500">
                    {translate('Terms')}: {translate(deal.terms?.trim() || 'Valid on in-store purchases')}
                  </p>
                  <DealVoucherActions deal={deal} language={language} />
                  <Link href={`/deal/${deal.id}`} className="flex min-h-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-100 hover:bg-slate-700">
                    {translate('View Deal')}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="rounded-3xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
          <h2 className="text-xl font-black text-white">{translate('Customer Reviews')}</h2>
          {reviews.length ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {reviews.map((review) => (
                <article key={review.id} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-bold text-amber-300">{'★'.repeat(Math.max(0, Math.min(5, Number(review.rating))))}</span>
                    {review.created_at && <time className="text-[11px] text-slate-500">{new Date(review.created_at).toLocaleDateString(language === 'ta' ? 'ta-IN' : 'en-IN')}</time>}
                  </div>
                  {review.tags?.length ? <p className="mt-2 break-words text-xs text-blue-200">{review.tags.join(' · ')}</p> : null}
                  {review.comment && <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">{review.comment}</p>}
                </article>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-400">{translate('No customer reviews yet.')}</p>
          )}
        </section>
      </div>
    </main>
  );
}
