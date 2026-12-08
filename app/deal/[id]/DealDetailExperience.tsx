'use client';

import Link from 'next/link';
import { Compass, Phone, Store } from 'lucide-react';
import { Deal, slugifyStoreName } from '@/lib/deals';
import DealTimer from '@/app/DealTimer';
import DealVoucherActions from '@/app/components/DealVoucherActions';
import { useStoredLanguage } from '@/lib/useStoredLanguage';

const TRANSLATIONS: Record<string, string> = {
  'Back to all deals': 'அனைத்து சலுகைகளுக்குத் திரும்பு',
  'Verified local merchant': 'சரிபார்க்கப்பட்ட உள்ளூர் வணிகர்',
  'Claim on WhatsApp': 'WhatsApp மூலம் பெறுங்கள்',
  'Call Shop': 'கடையை அழைக்கவும்',
  'Get Directions': 'வழியைப் பெறுங்கள்',
  'Landmark': 'அருகிலுள்ள அடையாளம்',
  'Terms': 'விதிமுறைகள்',
  'Valid on in-store purchases': 'கடையில் வாங்குவதற்கு மட்டும் செல்லுபடியாகும்',
  'View All Shop Deals': 'கடையின் அனைத்து சலுகைகளையும் பார்க்கவும்',
  'Deal Price': 'சலுகை விலை',
};

function localizeLandmark(landmark: string, language: 'en' | 'ta'): string {
  if (language === 'en') return landmark;
  const knownLandmarks: Record<string, string> = {
    'Near Main Bazaar': 'மெயின் பஜாருக்கு அருகில்',
    'Near Authoor': 'ஆத்தூருக்கு அருகில்',
  };
  return knownLandmarks[landmark] || landmark.replace(/^Near\s+/i, 'அருகில் ');
}

function getDirectionsUrl(deal: Deal): string {
  if (typeof deal.lat === 'number' && typeof deal.lng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${deal.lat},${deal.lng}&travelmode=driving`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${deal.business}, ${deal.address || deal.store_address || deal.location || ''}`
  )}`;
}

export default function DealDetailExperience({ deal }: { deal: Deal }) {
  const [language, setLanguage] = useStoredLanguage();
  const translate = (text: string) => language === 'ta' ? TRANSLATIONS[text] || text : text;

  const storeName = deal.storeName || deal.business;
  const phone = (deal.whatsappNumber || deal.phone || '').replace(/\D/g, '');
  const whatsappNumber = phone.length === 10 ? `91${phone}` : phone;
  const landmark = deal.landmark?.trim() || (deal.location ? `Near ${deal.location}` : 'Near Main Bazaar');
  const terms = deal.terms?.trim() || 'Valid on in-store purchases';

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-6 pb-24 text-slate-100 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-3xl space-y-5">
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

        <article className="overflow-hidden rounded-3xl border border-slate-800 bg-slate-900 shadow-xl">
          {deal.image_url && (
            <img src={deal.image_url} alt={`${storeName} offer`} className="max-h-80 w-full object-cover" />
          )}
          <div className="space-y-5 p-5 sm:p-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-3 py-1 text-[11px] font-bold text-blue-200">
                ✓ {translate('Verified local merchant')}
              </span>
              <span className="rounded-full bg-emerald-500 px-3 py-1 text-xs font-black text-emerald-950">
                {deal.discountBadge || deal.discount}
              </span>
            </div>

            <header>
              <Link
                href={`/shop/${slugifyStoreName(storeName)}`}
                className="text-sm font-bold text-blue-300 hover:text-blue-200"
              >
                {storeName} →
              </Link>
              <h1 className="mt-2 break-words text-2xl font-black text-white sm:text-3xl">{deal.title}</h1>
              {deal.description && <p className="mt-2 break-words text-sm leading-relaxed text-slate-300">{deal.description}</p>}
              <p className="mt-2 break-words text-xs text-slate-400">
                {deal.store_address || deal.address || deal.location}
              </p>
            </header>

            <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
              <span className="text-xs font-semibold text-slate-400">{translate('Deal Price')}</span>
              <span className="text-3xl font-black text-white">
                {deal.deal_price !== undefined ? `₹${deal.deal_price}` : deal.discountPrice !== undefined ? `₹${deal.discountPrice}` : deal.discount}
              </span>
              {deal.original_price !== undefined && (
                <span className="text-sm text-slate-500 line-through">₹{deal.original_price}</span>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <DealTimer expiresAt={deal.expires_at} isDemo={deal.is_demo} language={language} />
            </div>

            <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs">
              <p className="break-words text-slate-300">
                <strong className="text-white">{translate('Landmark')}:</strong> {localizeLandmark(landmark, language)}
              </p>
              <p className="break-words text-slate-400">
                <strong className="text-slate-300">{translate('Terms')}:</strong> {translate(terms)}
              </p>
              {deal.opening_time && deal.closing_time && (
                <p className="text-slate-400">
                  {language === 'ta' ? 'கடை நேரம்' : 'Shop hours'}: {deal.opening_time} – {deal.closing_time}
                </p>
              )}
            </div>

            <DealVoucherActions deal={deal} language={language} />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {phone && (
                <a href={`tel:${phone}`} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-500/30 bg-blue-950/50 px-3 py-2.5 text-center text-xs font-bold text-blue-100 hover:bg-blue-900/60">
                  <Phone size={15} aria-hidden="true" /> {translate('Call Shop')}
                </a>
              )}
              {whatsappNumber && (
                <a
                  href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hi, I found "${deal.title}" at ${storeName} on Local Deals Hub.`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/50 px-3 py-2.5 text-center text-xs font-bold text-emerald-100 hover:bg-emerald-900/60"
                >
                  💬 {translate('Claim on WhatsApp')}
                </a>
              )}
              <a
                href={getDirectionsUrl(deal)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 py-2.5 text-center text-xs font-bold text-white hover:bg-blue-500"
              >
                <Compass size={15} aria-hidden="true" /> {translate('Get Directions')}
              </a>
            </div>

            <Link
              href={`/shop/${slugifyStoreName(storeName)}`}
              className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-3 text-center text-sm font-bold text-white transition hover:bg-slate-700"
            >
              <Store size={17} aria-hidden="true" />
              {translate('View All Shop Deals')}
            </Link>
          </div>
        </article>
      </div>
    </main>
  );
}
