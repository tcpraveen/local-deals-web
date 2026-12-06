"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { isSupabaseConfigured, supabase } from "@/lib/supabaseClient";
import {
  Deal,
  isVerifiedActiveDeal,
  LOCATIONS,
  normalizeDeal,
  slugifyStoreName,
} from "@/lib/deals";
import { calculateDistance, getUserLocation } from "@/lib/geo";
import { isStoreOpen } from "@/lib/storeHours";
import InstallPrompt from "./InstallPrompt";
import SplashScreen from "./SplashScreen";
import AIAssistant from "./AIAssistant";
import DealTimer from "./DealTimer";
import QRCode from "react-qr-code";
import { Compass, Heart, Phone, Share2, Ticket, X } from "lucide-react";
import PushNotificationManager from "./components/PushNotificationManager";

const DealMap = dynamic(() => import("./components/DealMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[460px] items-center justify-center rounded-2xl border border-slate-800 bg-slate-900 text-sm text-slate-400 sm:h-[560px]">
      Loading deal map...
    </div>
  ),
});

function getDirectionsUrl(deal: Deal): string {
  if (typeof deal.lat === 'number' && typeof deal.lng === 'number') {
    return `https://www.google.com/maps/dir/?api=1&destination=${deal.lat},${deal.lng}&destination_place_id=&travelmode=driving`;
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${deal.business}, ${deal.address || deal.store_address || deal.location || ''}`
  )}`;
}

function estimateTravelDuration(distanceKm: number): string {
  const roadDistanceKm = distanceKm * 1.35;
  if (distanceKm < 1) {
    const walkingMinutes = Math.max(1, Math.round((roadDistanceKm / 4.5) * 60));
    return `~${walkingMinutes} min walk`;
  }

  const transitMinutes = Math.max(3, Math.round((roadDistanceKm / 25) * 60));
  return `~${transitMinutes} min drive`;
}

const FAVORITES_STORAGE_KEY = 'ldh_favs';
const CLAIMED_VOUCHERS_STORAGE_KEY = 'ldh_claimed_vouchers';
const LANGUAGE_STORAGE_KEY = 'ldh_lang';

interface ClaimedVoucher {
  dealId: string;
  code: string;
  dealTitle: string;
  shopName: string;
  discount: string;
}

function isClaimedVoucher(value: unknown): value is ClaimedVoucher {
  if (typeof value !== 'object' || value === null) return false;
  return (
    'dealId' in value &&
    typeof value.dealId === 'string' &&
    'code' in value &&
    typeof value.code === 'string' &&
    'dealTitle' in value &&
    typeof value.dealTitle === 'string' &&
    'shopName' in value &&
    typeof value.shopName === 'string' &&
    'discount' in value &&
    typeof value.discount === 'string'
  );
}

const UI_TRANSLATIONS: Record<string, string> = {
  'Claim Voucher': 'வவுச்சரைப் பெறுங்கள்',
  'View QR Pass': 'QR பாஸைப் பார்க்கவும்',
  'Explore': 'தேடுக',
  'Saved': 'சேமித்தவை',
  'My Vouchers': 'வவுச்சர்கள்',
  'Show this at the billing counter': 'இதனை பில்லிங் கவுண்டரில் காட்டுங்கள்',
  'Near': 'அருகில்',
  'Near Main Bazaar': 'மெயின் பஜாருக்கு அருகில்',
  'Main Bazaar': 'மெயின் பஜார்',
  'Anna Nagar': 'அண்ணா நகர்',
  'Beach Road': 'கடற்கரை சாலை',
  'Authoor': 'ஆத்தூர்',
  'North Authoor': 'வடக்கு ஆத்தூர்',
  'Landmark': 'அருகிலுள்ள அடையாளம்',
  'Terms': 'விதிமுறைகள்',
  'Voucher code': 'வவுச்சர் குறியீடு',
  'Claim to reveal code': 'குறியீட்டைக் காணப் பெறுங்கள்',
  'Valid on in-store purchases': 'கடையில் வாங்குவதற்கு மட்டும் செல்லுபடியாகும்',
  'Open Exact Turn-by-Turn Navigation': 'நேரடி வழித்தடம் (GPS)',
  'Get Directions': 'வழியைப் பெறுங்கள்',
  'Claim on WhatsApp': 'WhatsApp மூலம் பெறுங்கள்',
  'Get QR Pass': 'QR பாஸ் பெறுங்கள்',
  Share: 'பகிர்',
  'Link Copied!': 'இணைப்பு நகலெடுக்கப்பட்டது!',
  'Verified Local Partner': 'சரிபார்க்கப்பட்ட உள்ளூர் வணிகர்',
  Trending: 'பிரபலமானது',
  'Calculated Distance': 'தொலைவு',
  'Estimated Transit': 'பயண நேரம்',
  'Call Shop': 'அழைக்கவும்',
  'Merchant Portal': 'வியாபாரி பக்கம்',
  'Open Now': 'இப்போது திறந்திருக்கும்',
  Closed: 'மூடப்பட்டுள்ளது',
  New: 'புதியது',
  'km away': 'கி.மீ. தொலைவில்',
  'vouchers left': 'வவுச்சர்கள் மீதம்',
  'Your Exclusive Voucher Code': 'உங்களுக்கான பிரத்யேக வவுச்சர் குறியீடு',
  'Present this counter-side at checkout': 'கட்டணம் செலுத்தும்போது இந்த குறியீட்டைக் காட்டுங்கள்',
  'Present this code at the counter to claim your offer.': 'சலுகையைப் பெற கடையில் இந்த குறியீட்டைக் காட்டுங்கள்.',
  'Enable GPS for ETA': 'தூரம் மற்றும் நேரத்தைக் காண GPS இயக்கவும்',
  'Local outlet': 'அருகிலுள்ள கடை',
  'Verified local retail discovery': 'சரிபார்க்கப்பட்ட உள்ளூர் சலுகைகள்',
  'Verified local retail discovery • Thoothukudi & Authoor': 'தூத்துக்குடி மற்றும் ஆத்தூரின் சரிபார்க்கப்பட்ட உள்ளூர் சலுகைகள்',
  'Search deals, products, or stores...': 'சலுகைகள், பொருட்கள் அல்லது கடைகளைத் தேடுங்கள்...',
  Radius: 'தூரம்:',
  All: 'அனைத்தும்',
  'Within 2 km': '2 கி.மீ.க்குள்',
  'Within 5 km': '5 கி.மீ.க்குள்',
  'Within 10 km': '10 கி.மீ.க்குள்',
  'Food & Dining': 'உணவு & உணவகம்',
  'Fashion & Textiles': 'ஆடை & ஜவுளி',
  Electronics: 'மின்னணுவியல்',
  'Photography & Studios': 'புகைப்படம் & ஸ்டுடியோ',
  Groceries: 'மளிகை',
  'All Outlets': 'அனைத்து கடைகள்',
};

const DEAL_CATEGORIES = [
  'All',
  'Food & Dining',
  'Fashion & Textiles',
  'Electronics',
  'Photography & Studios',
  'Groceries',
] as const;

const CATEGORY_KEYWORDS: Record<(typeof DEAL_CATEGORIES)[number], string[]> = {
  All: [],
  'Food & Dining': ['food', 'dining', 'restaurant', 'cafe'],
  'Fashion & Textiles': ['fashion', 'textile', 'clothing', 'apparel'],
  Electronics: ['electronic', 'electrical', 'inverter', 'appliance'],
  'Photography & Studios': ['photography', 'photographer', 'photo', 'studio'],
  Groceries: ['grocery', 'groceries', 'supermarket', 'provision'],
};

function matchesDealCategory(deal: Deal, selectedCategory: (typeof DEAL_CATEGORIES)[number]): boolean {
  if (selectedCategory === 'All') return true;
  const searchableText = [deal.category, deal.title, deal.business]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
  return CATEGORY_KEYWORDS[selectedCategory].some((keyword) => searchableText.includes(keyword));
}

async function withTimeout<T>(operation: PromiseLike<T>, timeoutMs: number): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Supabase timeout')), timeoutMs);
  });

  try {
    return await Promise.race([Promise.resolve(operation), timeoutPromise]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

function getDealCreatedAt(deal: Deal): number {
  const createdAt = deal.created_at ? Date.parse(deal.created_at) : Number.NaN;
  if (Number.isFinite(createdAt)) return createdAt;
  const localIdTimestamp = String(deal.id).match(/^local-(\d+)$/);
  return localIdTimestamp ? Number(localIdTimestamp[1]) : 0;
}

function mapSupabaseDeal(record: Record<string, unknown>): Deal {
  return normalizeDeal({
    ...record,
    storeName: record.store_name,
    discountBadge: record.discount_badge,
    discountPrice: record.discount_price,
    originalPrice: record.original_price,
    vouchersLeft: record.vouchers_left,
    whatsappNumber: record.whatsapp_number,
    isOpen: record.is_open,
  });
}

export default function StorefrontPage() {
  const [language, setLanguage] = useState<'en' | 'ta'>('en');
  const [showSplash, setShowSplash] = useState(true);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [dealsLoading, setDealsLoading] = useState(true);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationStatus, setLocationStatus] = useState<
    'gps_active' | 'manual_selected' | 'location_unavailable'
  >('location_unavailable');
  const [locationError, setLocationError] = useState<string | null>(null);
  const locationStatusRef = useRef(locationStatus);
  const [selectedArea, setSelectedArea] = useState<string>("All");
  const [selectedCategory, setSelectedCategory] =
    useState<(typeof DEAL_CATEGORIES)[number]>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [maxRadius, setMaxRadius] = useState<number | null>(null);
  const [discoveryView, setDiscoveryView] = useState<'list' | 'map'>('list');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [claimedDeals, setClaimedDeals] = useState<Record<string, string>>({});
  const [claimedVouchers, setClaimedVouchers] = useState<ClaimedVoucher[]>([]);
  const [activeVoucher, setActiveVoucher] = useState<{ deal: Deal; code: string } | null>(null);
  const [showClaimedVouchers, setShowClaimedVouchers] = useState(false);
  const [claimingDealId, setClaimingDealId] = useState<string | null>(null);
  const claimRequests = useRef(new Set<string>());
  const [storageError, setStorageError] = useState<string | null>(null);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [highlightedDealId, setHighlightedDealId] = useState<string | null>(null);
  const shareToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const engagementCounts = useRef<Record<string, number>>({});
  const viewedDealIds = useRef(new Set<string>());
  const dealListRef = useRef<HTMLElement | null>(null);
  const finishSplash = useCallback(() => setShowSplash(false), []);
  const translate = (text: string) => language === 'ta' ? UI_TRANSLATIONS[text] || text : text;

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const savedFavorites: unknown = JSON.parse(localStorage.getItem(FAVORITES_STORAGE_KEY) || '[]');
        if (Array.isArray(savedFavorites)) {
          setFavorites(savedFavorites.filter((favorite): favorite is string => typeof favorite === 'string'));
        }
        const savedLanguage = localStorage.getItem(LANGUAGE_STORAGE_KEY);
        if (savedLanguage === 'en' || savedLanguage === 'ta') setLanguage(savedLanguage);
        const savedVouchers: unknown = JSON.parse(localStorage.getItem(CLAIMED_VOUCHERS_STORAGE_KEY) || '[]');
        if (Array.isArray(savedVouchers)) {
          const vouchers = savedVouchers.filter(isClaimedVoucher);
          setClaimedVouchers(vouchers);
          setClaimedDeals(Object.fromEntries(vouchers.map((voucher) => [voucher.dealId, voucher.code])));
        }
      } catch (error) {
        console.error('Unable to restore saved storefront preferences:', error);
        setStorageError('Saved favorites or vouchers could not be loaded from this device.');
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const loadDeals = async () => {
      try {
        if (!isSupabaseConfigured) {
          setDeals([]);
          return;
        }

        const { data, error } = await withTimeout(
          supabase
            .from('deals')
            .select('*')
            .eq('is_verified_merchant', true)
            .eq('is_active', true)
            .order('created_at', { ascending: false }),
          3000
        );
        if (error) throw error;
        const mappedDeals = (data || []).map((record: Record<string, unknown>) =>
          mapSupabaseDeal(record)
        ).filter(isVerifiedActiveDeal);
        setDeals(mappedDeals);
      } catch (error) {
        console.error('Error loading verified deals from Supabase:', error);
        setDeals([]);
      } finally {
        setDealsLoading(false);
      }
    };

    queueMicrotask(() => {
      void loadDeals();
    });
  }, []);

  useEffect(() => {
    const setGpsActive = (position: GeolocationPosition) => {
      if (locationStatusRef.current === 'manual_selected') return;
      setCoords({
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      });
      locationStatusRef.current = 'gps_active';
      setLocationStatus('gps_active');
      setLocationError(null);
    };

    if (!navigator.geolocation) {
      queueMicrotask(() => setLocationError('Geolocation is not supported by this browser.'));
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      setGpsActive,
      (error) => {
        if (locationStatusRef.current !== 'manual_selected') {
          locationStatusRef.current = 'location_unavailable';
          setLocationStatus('location_unavailable');
          setLocationError(
            error.code === error.PERMISSION_DENIED
              ? 'Device location permission is disabled.'
              : error.code === error.TIMEOUT
                ? 'Device location timed out.'
                : 'Device location is currently unavailable.'
          );
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000
      }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  const selectTown = (town: 'Authoor' | 'Thoothukudi') => {
    const townCoordinates = town === 'Authoor'
      ? { lat: 8.6256, lng: 78.0772 }
      : { lat: 8.7642, lng: 78.1348 };
    locationStatusRef.current = 'manual_selected';
    setCoords(townCoordinates);
    setLocationStatus('manual_selected');
    setLocationError(null);
  };

  const retryGps = async () => {
    locationStatusRef.current = 'location_unavailable';
    setLocationStatus('location_unavailable');
    setLocationError(null);
    try {
      const position = await getUserLocation();
      locationStatusRef.current = 'gps_active';
      setCoords(position);
      setLocationStatus('gps_active');
    } catch (error) {
      locationStatusRef.current = 'location_unavailable';
      setLocationStatus('location_unavailable');
      const geoError = error as GeolocationPositionError;
      setLocationError(
        geoError.code === geoError.PERMISSION_DENIED
          ? 'Device location permission is disabled.'
          : geoError.code === geoError.TIMEOUT
            ? 'Device location timed out.'
            : error instanceof Error
              ? error.message
              : 'Device location is currently unavailable.'
      );
    }
  };

  const handleClaim = async (deal: Deal) => {
    const dealId = String(deal.id);
    if (claimRequests.current.has(dealId)) return;
    const existingVoucher = claimedVouchers.find((voucher) => voucher.dealId === dealId);
    if (existingVoucher && /^LDH-[A-F0-9]{8}$/.test(existingVoucher.code)) {
      setActiveVoucher({ deal, code: existingVoucher.code });
      return;
    }

    if (!isSupabaseConfigured) {
      setStorageError('Connect to the voucher service before claiming a voucher.');
      return;
    }

    setStorageError(null);
    claimRequests.current.add(dealId);
    setClaimingDealId(dealId);
    let uniqueCode: string;
    try {
      if (!/^\d+$/.test(dealId) || !Number.isSafeInteger(Number(dealId))) {
        throw new Error('This offer is not connected to a claimable database record.');
      }
      const { data, error } = await withTimeout(
        supabase.rpc('claim_voucher', { p_deal_id: Number(dealId) }),
        4000
      );
      if (error) throw error;
      if (typeof data !== 'string' || !/^LDH-[A-F0-9]{8}$/.test(data)) {
        throw new Error('The voucher service returned an invalid code.');
      }
      uniqueCode = data;
    } catch (error) {
      console.error('Unable to issue voucher:', error);
      setStorageError(
        error instanceof Error
          ? `Unable to issue voucher: ${error.message}`
          : 'Unable to issue voucher. Please try again.'
      );
      claimRequests.current.delete(dealId);
      setClaimingDealId(null);
      return;
    }

    const voucher: ClaimedVoucher = {
      dealId,
      code: uniqueCode,
      dealTitle: deal.title,
      shopName: deal.storeName || deal.business,
      discount: deal.discountBadge || deal.discount,
    };
    const nextVouchers = claimedVouchers.some((item) => item.dealId === dealId)
      ? claimedVouchers.map((item) => item.dealId === dealId ? voucher : item)
      : [...claimedVouchers, voucher];
    setClaimedDeals((previous) => ({ ...previous, [dealId]: uniqueCode }));
    setClaimedVouchers(nextVouchers);
    setActiveVoucher({ deal, code: uniqueCode });
    try {
      localStorage.setItem(CLAIMED_VOUCHERS_STORAGE_KEY, JSON.stringify(nextVouchers));
    } catch (error) {
      console.error('Unable to save claimed voucher:', error);
      setStorageError('Your voucher could not be saved on this device.');
    }
    claimRequests.current.delete(dealId);
    setClaimingDealId(null);
  };

  const toggleFavorite = (dealId: Deal['id']) => {
    const favoriteId = String(dealId);
    setFavorites((previous) => {
      const next = previous.includes(favoriteId)
        ? previous.filter((item) => item !== favoriteId)
        : [...previous, favoriteId];
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(next));
      } catch (error) {
        console.error('Unable to save favorite:', error);
        setStorageError('Your saved favorites could not be updated on this device.');
      }
      return next;
    });
  };

  const toggleLanguage = () => {
    const nextLanguage = language === 'en' ? 'ta' : 'en';
    setLanguage(nextLanguage);
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
    } catch (error) {
      console.error('Unable to save language preference:', error);
      setStorageError('Your language preference could not be saved on this device.');
    }
  };

  const handleShareDeal = async (deal: Deal) => {
    const url = new URL(
      `/store/${slugifyStoreName(deal.business)}`,
      window.location.origin
    );
    url.searchParams.set('utm_source', 'whatsapp_share');
    url.searchParams.set('utm_medium', 'social');
    url.searchParams.set('deal_id', String(deal.id));
    void recordDealMetric(deal, 'shares_count');
    const shareData = {
      title: deal.title,
      text: `Check out ${deal.title} at ${deal.business} on Local Deals Hub!`,
      url: url.toString(),
    };

    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
    }

    try {
      await navigator.clipboard.writeText(url.toString());
      setShareToast(translate('Link Copied!'));
    } catch (error) {
      console.error('Unable to share or copy the deal link:', error);
      setShareToast('Unable to share the deal link. Please try again.');
    }

    if (shareToastTimer.current) clearTimeout(shareToastTimer.current);
    shareToastTimer.current = setTimeout(() => setShareToast(null), 2500);
  };

  const recordDealMetric = useCallback(async (
    deal: Deal,
    metric: 'views_count' | 'inquiries_count' | 'whatsapp_clicks' | 'map_clicks' | 'shares_count'
  ) => {
    const counterKey = `${deal.id}:${metric}`;
    const previousValue = engagementCounts.current[counterKey] ?? deal[metric] ?? 0;
    const nextValue = previousValue + 1;
    engagementCounts.current[counterKey] = nextValue;
    setDeals((currentDeals) =>
      currentDeals.map((item) =>
        item.id === deal.id ? { ...item, [metric]: nextValue } : item
      )
    );
    if (typeof deal.id !== 'number') return;

    void withTimeout(
      supabase.rpc('increment_deal_metric', {
        p_deal_id: deal.id,
        p_metric: metric,
      }),
      3000
    )
      .then(({ error }) => {
        if (error) throw error;
      })
      .catch((error: unknown) => {
        if (metric === 'shares_count') return;
        console.error(`Unable to record ${metric} for deal ${deal.id}:`, error);
        const currentValue = engagementCounts.current[counterKey] ?? nextValue;
        engagementCounts.current[counterKey] = Math.max(0, currentValue - 1);
        setDeals((currentDeals) =>
          currentDeals.map((item) =>
            item.id === deal.id
              ? { ...item, [metric]: Math.max(0, (item[metric] || 0) - 1) }
              : item
          )
        );
      });
  }, []);

  const isOutOfAreaGps = useMemo(() => {
    if (locationStatus !== 'gps_active' || !coords) return false;
    const distanceToThoothukudi = calculateDistance(coords.lat, coords.lng, 8.7642, 78.1348);
    const distanceToAuthoor = calculateDistance(coords.lat, coords.lng, 8.6256, 78.0772);
    return Math.min(distanceToThoothukudi, distanceToAuthoor) > 25;
  }, [coords, locationStatus]);

  const outOfAreaDeals = useMemo(() => {
    return deals
      .filter(isVerifiedActiveDeal)
      .map((deal, index) => ({ deal, index }))
      .sort((a, b) => getDealCreatedAt(b.deal) - getDealCreatedAt(a.deal) || a.index - b.index)
      .map(({ deal }) => deal);
  }, [deals]);

  const filteredDeals = useMemo(() => {
    if (isOutOfAreaGps) return outOfAreaDeals;
    return deals.filter((deal) => {
    const normalizedArea = selectedArea.trim().toLocaleLowerCase();
    const matchesArea =
      normalizedArea === 'all' ||
      normalizedArea === 'all outlets' ||
      deal.location?.trim().toLocaleLowerCase() === normalizedArea;
    const query = searchQuery.trim().toLocaleLowerCase();
    const matchesSearch =
      query === '' ||
      [deal.title, deal.business, deal.category, deal.location || '']
        .some((value) => value.toLocaleLowerCase().includes(query));
    const matchesSaved = !showSavedOnly || favorites.includes(String(deal.id));
    const matchesCategory = matchesDealCategory(deal, selectedCategory);
    const distance = coords && typeof deal.lat === 'number' && typeof deal.lng === 'number'
      ? calculateDistance(coords.lat, coords.lng, deal.lat, deal.lng)
      : null;
    const hasActiveLocation =
      locationStatus !== 'location_unavailable' && coords !== null;
    const matchesRadius =
      maxRadius === null ||
      !hasActiveLocation ||
      distance === null ||
      distance <= maxRadius;
    return matchesArea && matchesSearch && matchesSaved && matchesCategory && matchesRadius;
    });
  }, [deals, isOutOfAreaGps, outOfAreaDeals, selectedArea, searchQuery, showSavedOnly, favorites, selectedCategory, coords, maxRadius, locationStatus]);

  useEffect(() => {
    if (discoveryView !== 'list') return;
    const list = dealListRef.current;
    if (!list) return;

    const recordImpression = (dealId: string) => {
      if (viewedDealIds.current.has(dealId)) return;
      const deal = filteredDeals.find((item) => String(item.id) === dealId);
      if (!deal) return;
      viewedDealIds.current.add(dealId);
      void recordDealMetric(deal, 'views_count');
    };

    if (typeof IntersectionObserver === 'undefined') {
      filteredDeals.forEach((deal) => recordImpression(String(deal.id)));
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        if (!(entry.target instanceof HTMLElement)) return;
        const dealId = entry.target.dataset.dealId;
        if (dealId) recordImpression(dealId);
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.15 });

    list.querySelectorAll<HTMLElement>('[data-deal-id]').forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [discoveryView, filteredDeals, recordDealMetric]);

  useEffect(() => {
    if (!highlightedDealId || discoveryView !== 'list') return;
    const list = dealListRef.current;
    const card = list
      ? [...list.querySelectorAll<HTMLElement>('[data-deal-id]')].find(
          (element) => element.dataset.dealId === highlightedDealId
        )
      : undefined;
    if (!card) return;

    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timeout = setTimeout(() => setHighlightedDealId(null), 3000);
    return () => clearTimeout(timeout);
  }, [discoveryView, filteredDeals, highlightedDealId]);

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 selection:bg-blue-600 selection:text-white">
      {showSplash && <SplashScreen onFinish={finishSplash} />}
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#090e1c]/95 px-3 py-2.5 backdrop-blur-md transition sm:px-8 sm:py-3">
        <div className="mx-auto max-w-5xl">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-500 to-cyan-400 text-sm font-black text-white">
                L
              </div>
              <span className="truncate whitespace-nowrap text-sm font-black tracking-tight text-white sm:text-lg">
                <span className="sm:hidden">Local Deals</span>
                <span className="hidden sm:inline">Local Deals <span className="text-blue-400">Hub</span></span>
              </span>
              <span className="hidden shrink-0 rounded-full border border-blue-700/50 bg-blue-900/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-blue-300 sm:inline">
                {locationStatus === 'gps_active'
                  ? 'Live GPS'
                  : locationStatus === 'manual_selected'
                    ? 'Town Selected'
                    : 'GPS Needed'}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
              <div
                role="group"
                aria-label="Select language"
                className="inline-flex shrink-0 items-center rounded-lg border border-slate-700 bg-slate-900 p-0.5 text-[10px] font-bold sm:text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (language !== 'en') toggleLanguage();
                  }}
                  aria-pressed={language === 'en'}
                  className={`rounded-md px-1.5 py-1 transition sm:px-2.5 ${
                    language === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  EN
                </button>
                <span className="px-0.5 text-slate-600" aria-hidden="true">|</span>
                <button
                  type="button"
                  onClick={() => {
                    if (language !== 'ta') toggleLanguage();
                  }}
                  aria-pressed={language === 'ta'}
                  className={`rounded-md px-1.5 py-1 transition sm:px-2.5 ${
                    language === 'ta' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  தமிழ்
                </button>
              </div>
              <InstallPrompt />
            </div>
          </div>

          <p className="mt-1 hidden truncate text-[11px] text-slate-400 sm:block">
            {translate('Verified local retail discovery • Thoothukudi & Authoor')}
          </p>
          <div className="mt-2 hidden items-center justify-end gap-2 md:flex">
            <button
              type="button"
              onClick={() => setShowSavedOnly((savedOnly) => !savedOnly)}
              aria-pressed={showSavedOnly}
              className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                showSavedOnly
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              ♥ {translate('Saved')} ({favorites.length})
            </button>
            <button
              type="button"
              onClick={() => setShowClaimedVouchers(true)}
              className="whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-300 transition hover:bg-slate-800"
            >
              {translate('My Vouchers')} ({claimedVouchers.length})
            </button>
          </div>
        </div>
      </header>

      {locationStatus !== 'gps_active' && (
        <section className="mx-auto mt-3 flex max-w-5xl flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
          <span>📍 Enable device GPS or select your town for accurate distance:</span>
          <button
            type="button"
            onClick={() => selectTown('Authoor')}
            className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
              locationStatus === 'manual_selected' && coords?.lat === 8.6256
                ? 'border-blue-400/50 bg-blue-500/20 text-blue-100'
                : 'border-slate-600 bg-slate-900/70 text-slate-200 hover:bg-slate-800'
            }`}
          >
            Authoor
          </button>
          <button
            type="button"
            onClick={() => selectTown('Thoothukudi')}
            className={`rounded-lg border px-2.5 py-1 font-semibold transition ${
              locationStatus === 'manual_selected' && coords?.lat === 8.7642
                ? 'border-blue-400/50 bg-blue-500/20 text-blue-100'
                : 'border-slate-600 bg-slate-900/70 text-slate-200 hover:bg-slate-800'
            }`}
          >
            Thoothukudi
          </button>
          <button
            type="button"
            onClick={() => void retryGps()}
            className="rounded-lg px-2 py-1 font-semibold text-emerald-300 underline-offset-2 hover:underline"
          >
            Enable GPS
          </button>
          {locationError && <span role="status" className="w-full text-amber-200/80">{locationError}</span>}
        </section>
      )}

      <PushNotificationManager />

      <div className="mx-auto max-w-5xl space-y-4 px-4 pb-24 pt-4 sm:space-y-6 sm:p-6 sm:pb-24 md:pb-6">
        {isOutOfAreaGps && (
          <p role="status" className="text-center text-xs text-slate-400">
            Showing Thoothukudi &amp; Authoor Partner Deals
          </p>
        )}
        {storageError && (
          <p role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {storageError}
          </p>
        )}

        <nav
          aria-label={language === 'ta' ? 'வகை வாரியாக சலுகைகளை வடிகட்டவும்' : 'Filter deals by category'}
          className="filter-pill-row no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto overscroll-x-contain border-none px-1 py-2 outline-none scroll-smooth"
        >
          {DEAL_CATEGORIES.map((category) => (
            <button
              key={category}
              type="button"
              aria-pressed={selectedCategory === category}
              onClick={() => setSelectedCategory(category)}
              className={`no-underline shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-bold transition ${
                selectedCategory === category
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/20'
                  : 'bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              {translate(category)}
            </button>
          ))}
        </nav>

        <section className="flex min-w-0 flex-col gap-2.5 md:flex-row md:items-center">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{translate('Search deals, products, or stores...')}</span>
            <span aria-hidden="true" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-slate-500">🔍</span>
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={translate('Search deals, products, or stores...')}
              className="w-full rounded-2xl border border-slate-800 bg-[#0d162a] py-3 pl-10 pr-4 text-xs text-white placeholder:text-slate-500 outline-none transition focus:border-blue-500"
            />
          </label>
          <div className="no-scrollbar flex max-w-full shrink-0 items-center gap-1 overflow-x-auto rounded-2xl border border-slate-800 bg-[#0d162a] p-1.5">
            <span className="shrink-0 px-2 text-[11px] font-bold text-slate-400">{translate('Radius')}</span>
            {[
              { label: 'All', value: null },
              { label: 'Within 2 km', value: 2 },
              { label: 'Within 5 km', value: 5 },
              { label: 'Within 10 km', value: 10 },
            ].map((option) => (
              <button
                type="button"
                key={option.label}
                onClick={() => setMaxRadius(option.value)}
                className={`shrink-0 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition ${
                  maxRadius === option.value
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {translate(option.label)}
              </button>
            ))}
          </div>
        </section>

        {/* Location Filtering Tabs */}
        <nav
          aria-label="Filter stores by area"
          className="filter-pill-row no-scrollbar flex min-w-0 items-center gap-2 overflow-x-auto overscroll-x-contain border-none px-1 py-2 outline-none scroll-smooth"
        >
          {LOCATIONS.map((loc) => (
            <button
              key={loc}
              onClick={() => setSelectedArea(loc)}
              className={`no-underline shrink-0 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                selectedArea === loc
                  ? "bg-blue-600 text-white shadow-lg shadow-blue-600/25"
                  : "bg-slate-900 text-slate-400 hover:text-slate-200 hover:bg-slate-800"
              }`}
            >
              {loc === "All" ? translate('All Outlets') : loc}
            </button>
          ))}
        </nav>

        <div className="flex justify-end" role="group" aria-label="Deal display mode">
          <div className="inline-flex rounded-xl border border-slate-800 bg-[#0d162a] p-1">
            {(['list', 'map'] as const).map((view) => (
              <button
                key={view}
                type="button"
                aria-pressed={discoveryView === view}
                onClick={() => setDiscoveryView(view)}
                className={`rounded-lg px-4 py-2 text-xs font-bold capitalize transition ${
                  discoveryView === view
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {view === 'list' ? 'List View' : 'Map View'}
              </button>
            ))}
          </div>
        </div>

        {/* Deals Listing */}
        {discoveryView === 'map' ? (
          dealsLoading ? (
            <p className="py-16 text-center text-sm text-slate-400">Loading verified deals...</p>
          ) : filteredDeals.length === 0 ? (
            <p className="rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-12 text-center text-sm text-slate-400">
              No verified deals currently active in this area. Check back soon!
            </p>
          ) : (
            <DealMap
              deals={filteredDeals}
              userCoordinates={locationStatus === 'location_unavailable' ? null : coords}
              language={language}
            />
          )
        ) : (
        <section ref={dealListRef} className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {dealsLoading ? (
            <p className="col-span-full py-16 text-center text-sm text-slate-400">Loading verified deals...</p>
          ) : filteredDeals.length === 0 ? (
            <p className="col-span-full rounded-2xl border border-slate-800 bg-slate-900/70 px-5 py-12 text-center text-sm text-slate-400">
              No verified deals currently active in this area. Check back soon!
            </p>
          ) : filteredDeals.map((deal) => {
            const hasLocation = locationStatus !== 'location_unavailable' && coords !== null;
            const distance = hasLocation && typeof deal.lat === 'number' && typeof deal.lng === 'number'
              ? calculateDistance(coords.lat, coords.lng, deal.lat, deal.lng)
              : null;
            const eta = distance !== null ? estimateTravelDuration(distance) : null;
            const outletNeighborhood = deal.address || deal.store_address || deal.location || deal.business;
            const voucherCode = claimedDeals[String(deal.id)];
            const businessName = deal.storeName || deal.business;
            const discountText = deal.discountBadge || deal.discount;
            const dealPrice = deal.discountPrice ?? deal.deal_price ?? deal.price ?? discountText;
            const vouchersLeft = deal.vouchersLeft ?? deal.vouchers_left;
            const isFavorite = favorites.includes(String(deal.id));
            const landmark =
              deal.landmark?.trim() ||
              (deal.location
                ? `${translate('Near')} ${translate(deal.location)}`
                : translate('Near Main Bazaar'));
            const offerTerms = deal.terms?.trim() || translate('Valid on in-store purchases');
            const storeOpen =
              typeof deal.isOpen === 'boolean'
                ? deal.isOpen
                : typeof deal.opening_time === 'string' &&
                    typeof deal.closing_time === 'string'
                  ? isStoreOpen(deal.opening_time, deal.closing_time)
                  : null;
            const phoneDigits = (deal.whatsappNumber || deal.phone || '').replace(/\D/g, '');
            const whatsappNumber =
              phoneDigits.length === 10
                ? `91${phoneDigits}`
                : phoneDigits;

            return (
              <article
                key={deal.id}
                data-deal-id={String(deal.id)}
                className={`min-w-0 max-w-full overflow-hidden rounded-2xl border bg-slate-900 flex flex-col justify-between transition hover:border-slate-700/80 ${
                  highlightedDealId === String(deal.id)
                    ? 'border-blue-300 ring-2 ring-blue-400/70 shadow-xl shadow-blue-950/50'
                    : 'border-slate-800'
                }`}
              >
                {deal.image_url ? (
                  <img
                    src={deal.image_url}
                    alt={`${businessName} deal`}
                    className="aspect-video w-full rounded-t-2xl object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div
                    role="img"
                    aria-label={`${businessName} image unavailable`}
                    className="aspect-video w-full rounded-t-2xl bg-slate-800/70"
                  />
                )}
                <div className="min-w-0 p-4 sm:p-5">
                  {/* Badges */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      {deal.location}
                    </span>
                    <div className="flex items-center gap-2">
                      {storeOpen !== null && (
                        <span className={`rounded border px-2 py-0.5 text-[10px] font-bold ${
                          storeOpen
                            ? 'border-emerald-700 bg-emerald-950/70 text-emerald-300'
                            : 'border-slate-700 bg-slate-800 text-slate-400'
                        }`}>
                          {translate(storeOpen ? 'Open Now' : 'Closed')}
                        </span>
                      )}
                      <span className="text-xs font-black px-2 py-0.5 rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800">
                        {discountText}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleFavorite(deal.id)}
                        aria-label={`${isFavorite ? 'Remove' : 'Save'} ${businessName} ${isFavorite ? 'from' : 'to'} saved deals`}
                        aria-pressed={isFavorite}
                        className={`rounded-lg border px-2 py-1 text-sm transition ${
                          isFavorite
                            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                            : 'border-slate-700 bg-slate-800/80 text-slate-400 hover:text-rose-300'
                        }`}
                      >
                        ♥
                      </button>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-1 text-[10px] font-semibold text-blue-200">
                      ✓ {translate('Verified Local Partner')}
                    </span>
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-200">
                      ★ {typeof deal.rating === 'number' ? deal.rating.toFixed(1) : translate('New')}
                    </span>
                    {(
                      (deal.views_count || 0) +
                      (deal.whatsapp_clicks || 0) +
                      (deal.map_clicks || 0) >= 10 ||
                      Number((discountText.match(/(\d+(?:\.\d+)?)\s*%/) || [])[1] || 0) >= 30
                    ) && (
                      <span className="rounded-full border border-orange-500/30 bg-orange-500/10 px-2 py-1 text-[10px] font-bold text-orange-200">
                        🔥 {translate('Trending')}
                      </span>
                    )}
                  </div>

                  {/* Title & Shop Details */}
                  <h2 className="mt-3 break-words text-xl font-black text-white">{businessName}</h2>
                  <p className="mt-0.5 break-words text-xs font-medium text-blue-400">{deal.title}</p>
                  {deal.address && (
                    <p className="mt-2 break-words text-xs leading-relaxed text-slate-400">{deal.address}</p>
                  )}
                  <div className="mt-3">
                    <DealTimer expiresAt={deal.expires_at} isDemo={deal.is_demo} language={language} />
                  </div>

                  {/* Live Travel Distance / Navigation Status */}
                  <div className="mt-4 p-3.5 bg-slate-950/90 rounded-xl border border-slate-800/80 flex items-center justify-between">
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">
                        {translate('Calculated Distance')}
                      </span>
                      <span className="break-words text-sm font-black text-slate-100">
                        {distance !== null
                          ? `~${distance.toFixed(1)} ${translate('km away')}`
                          : isOutOfAreaGps
                            ? outletNeighborhood
                            : translate('Enable GPS for ETA')}
                      </span>
                    </div>
                    {(eta !== null || !isOutOfAreaGps) && <div className="min-w-0 text-right">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">
                        {translate('Estimated Transit')}
                      </span>
                      <span className="break-words text-xs font-semibold text-blue-400">
                        {eta || translate('Enable GPS for ETA')}
                      </span>
                    </div>}
                  </div>

                  {/* Pricing Overview */}
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="text-2xl font-black text-white">
                      {deal.deal_price !== undefined || deal.price !== undefined
                        ? `₹${dealPrice}`
                        : discountText}
                    </span>
                    {deal.originalPrice !== undefined && (
                      <span className="text-xs text-slate-500 line-through">
                        ₹{deal.originalPrice}
                      </span>
                    )}
                    {typeof vouchersLeft === 'number' && (
                      <span className="ml-auto text-[11px] font-bold text-amber-400">
                        {vouchersLeft} {translate('vouchers left')}
                      </span>
                    )}
                  </div>

                  <div className="mt-4 rounded-xl border border-blue-600/30 bg-blue-950/30 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 text-[10px] font-semibold text-blue-200">
                        {translate('Voucher code')}
                      </span>
                      <span
                        aria-label={voucherCode ? 'Voucher code hidden' : 'Voucher code locked'}
                        className="shrink-0 rounded-md bg-slate-950/80 px-2 py-1 font-mono text-xs font-bold tracking-widest text-slate-300 blur-[3px] select-none"
                      >
                        LDH-••••••••
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-400">{translate('Claim to reveal code')}</p>
                  </div>
                  <p className="mt-3 truncate text-[10px] text-slate-400" title={`${translate('Terms')}: ${offerTerms}`}>
                    <span className="font-semibold text-slate-300">{translate('Terms')}:</span> {offerTerms}
                  </p>
                </div>

                {/* Direct Actions */}
                <div className="flex flex-col gap-2 border-t border-slate-800/70 px-4 pb-4 pt-3 sm:px-5 sm:pb-5">
                  <div className="grid min-w-0 grid-cols-2 gap-2">
                    {whatsappNumber && (
                    <a
                      href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
                        `Hi, I found your deal "${deal.title}" on Local Deals Hub (Code: LDH20) and would like to claim it!`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void recordDealMetric(deal, 'whatsapp_clicks')}
                      className="col-span-2 flex min-w-0 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-950/40 px-2 py-2.5 text-center text-xs font-bold leading-snug text-emerald-300 transition hover:bg-emerald-900/60 active:scale-95"
                    >
                      <span aria-hidden="true">💬</span> {translate('Claim on WhatsApp')}
                    </a>
                    )}
                    {phoneDigits ? (
                      <a
                        href={`tel:${phoneDigits}`}
                        aria-label={`${translate('Call Shop')} ${businessName}`}
                        className="flex min-w-0 items-center justify-center gap-1.5 rounded-xl border border-blue-500/30 bg-blue-950/40 px-2 py-2.5 text-center text-xs font-bold text-blue-200 transition hover:bg-blue-900/60 active:scale-95"
                      >
                        <Phone size={15} aria-hidden="true" />
                        <span className="truncate">{translate('Call Shop')}</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        disabled
                        className="flex min-w-0 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-2 py-2.5 text-center text-xs font-semibold text-slate-500"
                      >
                        <Phone size={15} aria-hidden="true" />
                        <span className="truncate">{translate('Call Shop')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleShareDeal(deal)}
                      aria-label={`${translate('Share')} ${businessName} deal`}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-2 py-2.5 text-xs font-bold text-slate-300 transition hover:bg-slate-700"
                    >
                      <Share2 size={15} aria-hidden="true" /> {translate('Share')}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleClaim(deal)}
                      disabled={claimingDealId === String(deal.id)}
                      className="col-span-2 flex min-w-0 items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-600/20 px-2 py-2.5 text-center text-xs font-bold leading-snug text-indigo-200 transition hover:bg-indigo-600/30 disabled:cursor-wait disabled:opacity-60"
                    >
                      <Ticket size={15} aria-hidden="true" />
                      {claimingDealId === String(deal.id)
                        ? (language === 'ta' ? 'பெறுகிறது…' : 'Claiming…')
                        : translate(voucherCode ? 'View QR Pass' : 'Claim Voucher')}
                    </button>
                  </div>

                  <div className="mt-1 space-y-2">
                    <p className="break-words text-[11px] leading-relaxed text-slate-400">
                      <span className="font-semibold text-slate-300">{translate('Landmark')}:</span> {landmark}
                    </p>
                    <a
                      href={getDirectionsUrl(deal)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void recordDealMetric(deal, 'map_clicks')}
                      className="flex w-full min-w-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 py-2.5 text-center text-xs font-bold tracking-wide text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-500"
                    >
                      <Compass size={15} aria-hidden="true" />
                      <span>{translate('Get Directions')}</span>
                      <span aria-hidden="true">→</span>
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
        )}
      </div>
      {activeVoucher && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/85 p-4 pb-24 backdrop-blur-sm md:pb-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="voucher-dialog-title"
            className="relative my-auto w-full max-w-sm rounded-3xl bg-white p-5 text-center text-slate-950 shadow-2xl sm:p-6"
          >
            <button
              type="button"
              onClick={() => setActiveVoucher(null)}
              aria-label={language === 'ta' ? 'மூடு' : 'Close QR pass'}
              className="absolute right-3 top-3 rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <X size={18} aria-hidden="true" />
            </button>
            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-700">
              {language === 'ta' ? 'வவுச்சர் தயார்' : 'Voucher ready'}
            </p>
            <h2 id="voucher-dialog-title" className="mt-2 break-words pr-6 text-lg font-black">
              {activeVoucher.deal.storeName || activeVoucher.deal.business}
            </h2>
            <p className="mt-1 break-words text-sm font-medium text-slate-600">{activeVoucher.deal.title}</p>
            <span className="mt-3 inline-flex max-w-full rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-900">
              {activeVoucher.deal.discountBadge || activeVoucher.deal.discount}
            </span>
            <div className="mx-auto mt-4 inline-flex max-w-full rounded-2xl border border-slate-200 bg-white p-2">
              <QRCode
                value={activeVoucher.code}
                size={220}
                bgColor="#ffffff"
                fgColor="#000000"
                level="H"
                className="h-auto w-full max-w-[220px]"
              />
            </div>
            <p className="mt-3 break-all rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-mono text-xl font-black tracking-[0.12em] text-slate-950">
              {activeVoucher.code}
            </p>
            <p className="mt-3 text-xs font-semibold text-slate-600">
              {translate('Show this at the billing counter')}
            </p>
            <button
              type="button"
              onClick={() => setActiveVoucher(null)}
              className="mt-5 w-full rounded-xl bg-slate-950 px-4 py-3 text-sm font-bold text-white transition hover:bg-slate-800"
            >
              {language === 'ta' ? 'முடிந்தது' : 'Done'}
            </button>
          </section>
        </div>
      )}
      {showClaimedVouchers && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setShowClaimedVouchers(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="claimed-vouchers-title"
            className="w-full max-w-md rounded-3xl border border-slate-700 bg-[#0e1628] p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <h2 id="claimed-vouchers-title" className="font-bold text-white">My Claimed Vouchers</h2>
              <button
                type="button"
                onClick={() => setShowClaimedVouchers(false)}
                aria-label="Close claimed vouchers"
                className="rounded-lg px-2 py-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                ✕
              </button>
            </div>
            <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto">
              {claimedVouchers.length ? claimedVouchers.map((voucher) => (
                <article key={voucher.dealId} className="rounded-xl border border-slate-700 bg-slate-950/70 p-3">
                  <p className="text-sm font-bold text-white">{voucher.shopName}</p>
                  <p className="mt-0.5 text-xs text-slate-400">{voucher.dealTitle}</p>
                  <p className="mt-2 font-mono text-sm font-bold tracking-widest text-blue-300">{voucher.code}</p>
                </article>
              )) : (
                <p className="py-8 text-center text-sm text-slate-400">You haven&apos;t claimed any vouchers yet.</p>
              )}
            </div>
          </section>
        </div>
      )}
      {shareToast && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-slate-700 bg-[#0e1628] px-4 py-3 text-sm font-medium text-white shadow-2xl"
        >
          {shareToast}
        </div>
      )}
      <footer className="border-t border-slate-800/80 px-4 py-5 text-center">
        <Link
          href="/merchant"
          className="text-xs text-slate-500 transition hover:text-slate-300"
        >
          {translate('Merchant Portal')}
        </Link>
      </footer>
      <nav
        aria-label={language === 'ta' ? 'முதன்மை வழிசெலுத்தல்' : 'Main navigation'}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-700/80 bg-[#090e1c]/[0.98] px-2 pt-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.3)] backdrop-blur-xl md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-3 gap-1">
          <button
            type="button"
            aria-current={!showSavedOnly ? 'page' : undefined}
            onClick={() => {
              setShowSavedOnly(false);
              setDiscoveryView('list');
            }}
            className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition ${
              !showSavedOnly ? 'text-blue-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Compass size={18} aria-hidden="true" />
            <span>{translate('Explore')}</span>
          </button>
          <button
            type="button"
            aria-pressed={showSavedOnly}
            onClick={() => {
              setShowSavedOnly(true);
              setDiscoveryView('list');
            }}
            className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold transition ${
              showSavedOnly ? 'text-rose-300' : 'text-slate-400 hover:text-white'
            }`}
          >
            <span className="relative">
              <Heart size={18} aria-hidden="true" />
              <span className="absolute -right-2 -top-2 min-w-4 rounded-full bg-rose-500 px-1 text-center text-[9px] leading-4 text-white">
                {favorites.length}
              </span>
            </span>
            <span>{translate('Saved')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowClaimedVouchers(true)}
            className="flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] font-bold text-slate-400 transition hover:text-white"
          >
            <span className="relative">
              <Ticket size={18} aria-hidden="true" />
              <span className="absolute -right-2 -top-2 min-w-4 rounded-full bg-blue-500 px-1 text-center text-[9px] leading-4 text-white">
                {claimedVouchers.length}
              </span>
            </span>
            <span>{translate('My Vouchers')}</span>
          </button>
        </div>
      </nav>
      <AIAssistant
        coords={coords}
        deals={deals}
        language={language}
        onSelectDeal={(dealId) => {
          setDiscoveryView('list');
          setSelectedArea('All');
          setSelectedCategory('All');
          setSearchQuery('');
          setMaxRadius(null);
          setShowSavedOnly(false);
          setHighlightedDealId(dealId);
        }}
      />
    </main>
  );
}