"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "react-qr-code";

interface Deal {
  id: string;
  business: string;
  category: string;
  title: string;
  address: string;
  location: string;
  lat: number;
  lng: number;
  price: number;
  originalPrice: number;
  discount: string;
  vouchersCount: number;
  phone: string;
  rating: number;
  reviewsCount: number;
  openTime: string; // "09:00"
  closeTime: string; // "21:30"
}

const DEALS: Deal[] = [
  {
    id: "vrc-authoor",
    business: "VRC Electronics",
    category: "Home Appliances & Electronics",
    title: "Flat 25% Off All Inverters, Batteries & Smart Home Tech",
    address: "9/9, N Car St, Authoor, Tamil Nadu 628151",
    location: "Authoor",
    lat: 8.62325,
    lng: 78.06992,
    price: 999,
    originalPrice: 1499,
    discount: "25% OFF",
    vouchersCount: 12,
    phone: "919443123456",
    rating: 4.9,
    reviewsCount: 38,
    openTime: "09:00",
    closeTime: "21:30",
  },
  {
    id: "mj-traders",
    business: "MJ Traders",
    category: "Household Goods & Kitchenware",
    title: "Up to 30% Off Commercial Cookware & Brass Essentials",
    address: "24a/1, Thanthi Office Road, beside VOC Market, New Colony, Thoothukudi",
    location: "Old Market",
    lat: 8.80327,
    lng: 78.15135,
    price: 499,
    originalPrice: 799,
    discount: "30% OFF",
    vouchersCount: 9,
    phone: "919842123456",
    rating: 4.8,
    reviewsCount: 54,
    openTime: "08:30",
    closeTime: "22:00",
  },
];

const LOCATIONS = ["All Outlets", "Authoor", "Old Market", "Main Bazaar", "Anna Nagar", "Beach Road", "Millerpuram"];

const UI_TRANSLATIONS: Record<string, string> = {
  "Claim Voucher": "வவுச்சரைப் பெறுங்கள்",
  "Open Exact Turn-by-Turn Navigation": "நேரடி வழித்தடம் (GPS)",
  "Calculated Distance": "தொலைவு",
  "Estimated Transit": "பயண நேரம்",
  "Call Shop": "அழைக்கவும்",
  "Merchant Portal": "வியாபாரி பக்கம்",
  "Verified local retail discovery": "சரிபார்க்கப்பட்ட உள்ளூர் சலுகைகள்",
};

interface ClaimedVoucher {
  dealId: string;
  code: string;
  dealTitle: string;
  shopName: string;
  discount: string;
}

function isClaimedVoucher(value: unknown): value is ClaimedVoucher {
  if (typeof value !== "object" || value === null) return false;
  return (
    "dealId" in value &&
    typeof value.dealId === "string" &&
    "code" in value &&
    typeof value.code === "string" &&
    "dealTitle" in value &&
    typeof value.dealTitle === "string" &&
    "shopName" in value &&
    typeof value.shopName === "string" &&
    "discount" in value &&
    typeof value.discount === "string"
  );
}

function calculateHaversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function estimateTransit(distanceKm: number): { drive: string; walk: string } {
  if (distanceKm < 0.2) return { drive: "< 1 min", walk: "< 2 min" };
  const driveMinutes = Math.max(1, Math.round((distanceKm / 32) * 60));
  const walkMinutes = Math.max(2, Math.round((distanceKm / 4.8) * 60));

  const drive = driveMinutes < 60 ? `~${driveMinutes} min drive` : `~${Math.floor(driveMinutes / 60)}h ${driveMinutes % 60}m drive`;
  const walk = walkMinutes < 60 ? `~${walkMinutes} min walk` : `~${Math.floor(walkMinutes / 60)}h walk`;

  return { drive, walk };
}

function getStoreStatus(openStr: string, closeStr: string): { status: "open" | "closed" | "closing_soon"; text: string } {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  const [oH, oM] = openStr.split(":").map(Number);
  const [cH, cM] = closeStr.split(":").map(Number);
  const openMinutes = oH * 60 + oM;
  const closeMinutes = cH * 60 + cM;

  if (currentMinutes >= openMinutes && currentMinutes <= closeMinutes) {
    if (closeMinutes - currentMinutes <= 30) {
      return { status: "closing_soon", text: "Closing Soon" };
    }
    return { status: "open", text: "Open Now" };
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

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export default function LocalDealsApp() {
  const [language, setLanguage] = useState<"en" | "ta">("en");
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
  const [showSavedOnly, setShowSavedOnly] = useState<boolean>(false);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);

  // Voucher modal state
  const [activeVoucher, setActiveVoucher] = useState<{ deal: Deal; code: string } | null>(null);
  const [claimedCodes, setClaimedCodes] = useState<Record<string, string>>({});
  const [claimedVouchers, setClaimedVouchers] = useState<ClaimedVoucher[]>([]);
  const [showClaimedVouchers, setShowClaimedVouchers] = useState<boolean>(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ldh_favs");
      if (saved) setFavorites(JSON.parse(saved));
    } catch (error) {
      console.error("Unable to load saved favorites.", error);
    }
  }, []);

  useEffect(() => {
    try {
      const savedLanguage = localStorage.getItem("ldh_lang");
      if (savedLanguage === "en" || savedLanguage === "ta") setLanguage(savedLanguage);

      const savedVouchers = localStorage.getItem("ldh_claimed_vouchers");
      if (savedVouchers) {
        const parsed: unknown = JSON.parse(savedVouchers);
        if (!Array.isArray(parsed)) throw new Error("Saved vouchers must be an array.");
        const vouchers = parsed.filter(isClaimedVoucher);
        setClaimedVouchers(vouchers);
        setClaimedCodes(Object.fromEntries(vouchers.map((voucher) => [voucher.dealId, voucher.code])));
      }
    } catch (error) {
      console.error("Unable to load saved language or vouchers.", error);
      setStorageError("Saved language or vouchers could not be loaded from this device.");
    }
  }, []);

  const translate = (text: string) => (language === "ta" ? UI_TRANSLATIONS[text] ?? text : text);

  const toggleLanguage = () => {
    const nextLanguage = language === "en" ? "ta" : "en";
    setLanguage(nextLanguage);
    try {
      localStorage.setItem("ldh_lang", nextLanguage);
    } catch (error) {
      console.error("Unable to save language preference.", error);
      setStorageError("Your language preference could not be saved on this device.");
    }
  };

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id];
      try {
        localStorage.setItem("ldh_favs", JSON.stringify(next));
      } catch (error) {
        console.error("Unable to save favorite.", error);
        setStorageError("Your saved favorites could not be updated on this device.");
      }
      return next;
    });
  };

  // Watch GPS Position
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

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const handleAppInstalled = () => setInstallPrompt(null);

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) {
      window.alert("To install this app, open your browser menu and choose “Install app” or “Add to Home Screen”.");
      return;
    }

    try {
      await installPrompt.prompt();
      await installPrompt.userChoice;
      setInstallPrompt(null);
    } catch (error) {
      console.error("Unable to open the app installation prompt.", error);
      window.alert("The app installation prompt could not be opened. Try installing it from your browser menu.");
    }
  };

  const handleClaim = (deal: Deal) => {
    const existingVoucher = claimedVouchers.find((voucher) => voucher.dealId === deal.id);
    const code = existingVoucher?.code ?? claimedCodes[deal.id] ?? `LDH-${Math.floor(1000 + Math.random() * 9000)}`;
    const voucher: ClaimedVoucher = {
      dealId: deal.id,
      code,
      dealTitle: deal.title,
      shopName: deal.business,
      discount: deal.discount,
    };
    const nextVouchers = existingVoucher
      ? claimedVouchers.map((item) => (item.dealId === deal.id ? voucher : item))
      : [...claimedVouchers, voucher];

    setClaimedCodes((prev) => ({ ...prev, [deal.id]: code }));
    setClaimedVouchers(nextVouchers);
    try {
      localStorage.setItem("ldh_claimed_vouchers", JSON.stringify(nextVouchers));
    } catch (error) {
      console.error("Unable to save claimed voucher.", error);
      setStorageError("Your voucher could not be saved on this device.");
    }
    setActiveVoucher({ deal, code });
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

  const submitReview = () => {
    setReviewSent(true);
    setMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: `Thank you! Your ${userRating}-star review has been recorded to help local shoppers in Thoothukudi & Authoor.`,
      },
    ]);
  };

  // Filter deals
  const filteredDeals = useMemo(() => {
    return DEALS.filter((d) => {
      const matchLoc = selectedLocation === "All Outlets" || d.location === selectedLocation;
      const normalizedSearch = searchQuery.trim().toLowerCase();
      const matchSearch =
        normalizedSearch === "" ||
        [d.title, d.business, d.category, d.location].some((value) => value.toLowerCase().includes(normalizedSearch));

      const dist = coords ? calculateHaversineDistanceKm(coords.lat, coords.lng, d.lat, d.lng) : null;
      const matchRadius = maxRadius === null || (dist !== null && dist <= maxRadius);
      const matchSaved = !showSavedOnly || favorites.includes(d.id);

      return matchLoc && matchSearch && matchRadius && matchSaved;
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
    <div className="min-h-screen bg-[#070b14] text-slate-100 font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-[#090e1c]/80 backdrop-blur-md sticky top-0 z-30 px-4 sm:px-8 py-3.5 transition">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center font-black text-white shadow-md shadow-blue-500/20">
              L
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-lg tracking-tight text-white">Local Deals Hub</span>
                <span className="text-[10px] font-bold uppercase tracking-wider bg-blue-500/10 text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded-full">
                  Live GPS
                </span>
                <button
                  type="button"
                  onClick={toggleLanguage}
                  aria-label={`Switch language to ${language === "en" ? "Tamil" : "English"}`}
                  className="whitespace-nowrap text-[10px] font-bold bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-white px-2 py-1 rounded-full transition"
                >
                  EN | தமிழ்
                </button>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {translate("Verified local retail discovery")} • Thoothukudi & Authoor
              </p>
            </div>
          </div>

          <div className="ml-auto flex items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={handleInstallApp}
              className="whitespace-nowrap text-[10px] sm:text-xs font-semibold px-2.5 sm:px-3 py-2 rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-300 hover:bg-blue-500/20 transition"
            >
              📲 Install App
            </button>
            <button
              type="button"
              onClick={() => setShowClaimedVouchers(true)}
              aria-label={`My Deals (${claimedVouchers.length})`}
              className="text-xs font-semibold px-2.5 sm:px-3 py-2 rounded-xl border border-slate-700/80 bg-slate-900 text-slate-300 hover:bg-slate-800 transition whitespace-nowrap"
            >
              <span className="sm:hidden">🎟️</span>
              <span className="hidden sm:inline">🎟️ My Deals</span>
            </button>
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
              {translate("Merchant Portal")}
            </Link>
          </div>
        </div>
      </header>

      {/* Main Body */}
      <main className="max-w-6xl mx-auto px-4 sm:px-8 py-6 space-y-6">
        {storageError && (
          <p role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            {storageError}
          </p>
        )}

        {/* GPS Live Telemetry Pill */}
        <div className="bg-[#0b1224] border border-blue-900/30 rounded-2xl p-3.5 sm:px-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs shadow-inner">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${gpsActive ? "bg-emerald-400" : "bg-amber-400"}`} />
              <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${gpsActive ? "bg-emerald-500" : "bg-amber-500"}`} />
            </span>
            <span className="text-slate-300 font-medium">
              {coords ? (
                <>
                  <span className="text-emerald-400 font-semibold">GPS Active:</span> {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                </>
              ) : (
                "Locating device position..."
              )}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono">
            {coords ? "Live distance dynamically updates as you travel" : "Allow browser location for live transit ETA"}
          </div>
        </div>

        {/* Search & Radius Filter */}
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between mb-6">
          <div className="flex-1 relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 text-sm">🔍</span>
            <input
              type="text"
              placeholder="Search deals, products, or stores..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={translate('Search deals, products, or stores...')}
              className="w-full rounded-2xl border border-slate-800 bg-[#0d162a] py-3 pl-10 pr-4 text-xs text-white placeholder:text-slate-500 outline-none transition focus:border-blue-500"
            />
          </div>

          <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto bg-[#0d162a] border border-slate-800 p-1.5 rounded-2xl">
            <span className="text-[11px] text-slate-400 font-bold px-2.5">Radius:</span>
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
                <div className="p-5">
                  {/* Top Badge Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20">
                        {deal.location}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-1 rounded-md flex items-center gap-1 border ${
                          storeStatus.status === "open"
                            ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                            : storeStatus.status === "closing_soon"
                            ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                            : "bg-rose-500/10 text-rose-300 border-rose-500/30"
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            storeStatus.status === "open"
                              ? "bg-emerald-400 animate-pulse"
                              : storeStatus.status === "closing_soon"
                              ? "bg-amber-400"
                              : "bg-rose-400"
                          }`}
                        />
                        {storeStatus.text}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => toggleFavorite(deal.id)}
                        className="w-8 h-8 rounded-full bg-slate-900 flex items-center justify-center text-sm border border-slate-700 hover:scale-110 transition"
                        aria-label="Save store to favorites"
                      >
                        {isFav ? "❤️" : "🤍"}
                      </button>
                      <span className="text-xs font-black px-2.5 py-1 rounded-lg bg-rose-600 text-white shadow-lg shadow-rose-600/30">
                        {deal.discount}
                      </span>
                    </div>
                  </div>

                  {/* Store Title & Ratings */}
                  <div className="flex items-start justify-between gap-2 pt-3">
                    <div className="min-w-0 flex items-start gap-1.5">
                      <h2 className="text-lg sm:text-xl font-black leading-tight text-white group-hover:text-blue-400 transition break-words">
                        {deal.business}
                      </h2>
                      <span className="shrink-0 text-blue-400 text-xs pt-1" title="Verified Store">
                        ✓
                      </span>
                    </div>
                    <div className="shrink-0 flex items-center gap-1 bg-amber-400/10 border border-amber-400/20 px-2 py-0.5 rounded-md text-amber-300 text-xs font-bold">
                      <span>★</span>
                      <span>{deal.rating}</span>
                      <span className="text-slate-500 text-[10px]">({deal.reviewsCount})</span>
                    </div>
                  </div>

                  <p className="text-xs font-semibold text-blue-400 mt-1">{deal.category}</p>
                  <p className="text-sm font-bold text-slate-200 mt-2">{deal.title}</p>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">{deal.address}</p>

                  <div className="mt-2 text-[10px] font-semibold text-slate-500">
                    {translate("Calculated Distance")}:{" "}
                    {distance !== null ? `${distance.toFixed(2)} km away` : "Calculating..."}
                  </div>
                </div>

                {/* Content */}
                <div className="px-5 pb-5 flex-1 flex flex-col justify-between">
                  <div>
                    {/* Drive & Walk Time Pill */}
                    <div className="p-3 bg-[#080d1a] border border-slate-800 rounded-2xl flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">
                          {translate("Estimated Transit")}
                        </span>
                        <span className="font-bold text-blue-400">{transit?.drive || "Acquiring GPS..."}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase font-bold tracking-wider text-slate-500 block">Foot Walk</span>
                        <span className="font-semibold text-slate-300">{transit?.walk || "--"}</span>
                      </div>
                    </div>

                    {/* Pricing */}
                    <div className="mt-4 flex items-baseline gap-2">
                      <span className="text-2xl font-black text-white">₹{deal.price}</span>
                      <span className="text-xs text-slate-500 line-through">₹{deal.originalPrice}</span>
                      <span className="text-[11px] font-bold text-amber-400 ml-auto">{deal.vouchersCount} vouchers left</span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-col gap-2">
                    <div className="flex gap-2">
                      <a
                        href={`https://wa.me/${deal.phone}?text=${encodeURIComponent(
                          `Vanakkam! I want to claim the ${deal.discount} offer for${deal.business} on Local Deals Hub.`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 text-center py-2.5 px-3 rounded-xl border border-emerald-500/40 bg-emerald-950/40 hover:bg-emerald-900/60 text-emerald-300 text-xs font-bold transition flex items-center justify-center gap-1.5"
                      >
                        <span>💬</span> WhatsApp
                      </a>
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
                        {isClaimed ? "✓ Code Ready" : translate("Claim Voucher")}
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
                      <span>{translate("Open Exact Turn-by-Turn Navigation")}</span>
                      <span>→</span>
                    </a>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {filteredDeals.length === 0 && (
          <div className="rounded-2xl border border-slate-800 bg-[#0b1224] px-4 py-8 text-center text-sm font-semibold text-slate-400">
            No matching deals found in this area
          </div>
        )}
      </main>

      {/* Interactive Voucher Pop-up Modal */}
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

            <div className="flex items-center justify-center rounded-2xl bg-white p-3">
              <QRCode value={activeVoucher.code} size={144} />
            </div>

            <div className="flex gap-2">
              <a
                href={`https://wa.me/${activeVoucher.deal.phone}?text=${encodeURIComponent(
                  `Vanakkam! I claimed voucher ${activeVoucher.code} for ${activeVoucher.deal.discount} at${activeVoucher.deal.business}.`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition"
              >
                Send to WhatsApp
              </a>
              <a
                href={`tel:${activeVoucher.deal.phone}`}
                className="flex-1 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition"
              >
                {translate("Call Shop")}
              </a>
              <button
                onClick={() => setActiveVoucher(null)}
                className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition"
              >
                Done
              </button>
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="claimed-vouchers-title"
            className="bg-[#0e1628] border border-blue-500/30 rounded-3xl p-5 sm:p-6 max-w-lg w-full max-h-[85vh] overflow-y-auto shadow-2xl relative"
          >
            <button
              type="button"
              onClick={() => setShowClaimedVouchers(false)}
              aria-label="Close my deals"
              className="absolute top-4 right-4 text-slate-400 hover:text-white text-lg font-bold"
            >
              ✕
            </button>
            <h3 id="claimed-vouchers-title" className="text-lg font-black text-white pr-8">
              🎟️ My Deals
            </h3>
            <p className="text-xs text-slate-400 mt-1 mb-4">Your claimed vouchers are saved on this device.</p>
            {claimedVouchers.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-[#070b14] p-5 text-center text-sm text-slate-400">
                You have no claimed vouchers yet. Claim a deal to save it here.
              </div>
            ) : (
              <div className="space-y-3">
                {claimedVouchers.map((voucher) => (
                  <div
                    key={voucher.dealId}
                    className="rounded-2xl border border-slate-800 bg-[#090e1c] p-4 flex flex-col sm:flex-row items-center gap-4"
                  >
                    <div className="shrink-0 rounded-xl bg-white p-2">
                      <QRCode value={voucher.code} size={104} />
                    </div>
                    <div className="min-w-0 flex-1 text-center sm:text-left">
                      <p className="text-sm font-bold text-white">{voucher.shopName}</p>
                      <p className="text-xs text-slate-400 mt-1">{voucher.dealTitle}</p>
                      <p className="text-xs font-bold text-amber-400 mt-2">{voucher.discount}</p>
                      <p className="text-sm font-mono font-black tracking-widest text-emerald-400 mt-1">
                        {voucher.code}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating AI Assistant & Review Hub */}
      <div className="fixed bottom-6 right-6 z-40">
        {!isAiOpen && (
          <button
            onClick={() => setIsAiOpen(true)}
            className="flex items-center gap-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs px-5 py-3.5 rounded-full shadow-2xl shadow-blue-600/40 hover:scale-105 active:scale-95 transition"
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