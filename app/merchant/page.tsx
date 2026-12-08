'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import { User } from '@supabase/supabase-js';
import Link from 'next/link';
import QRCode from 'react-qr-code';
import { Html5QrcodeScanner } from 'html5-qrcode';
import { Eye, MapPin, MessageCircle, X } from 'lucide-react';
import {
  Deal,
  isDealActive,
  normalizeDeal,
  MERCHANT_DEAL_COLUMNS,
  slugifyStoreName,
  VERIFIED_REAL_DEALS,
} from '@/lib/deals';
import FlashDealBroadcast from './FlashDealBroadcast';

const CUSTOM_DEALS_STORAGE_KEY = 'ldh_custom_deals';
const CATEGORIES = ['Fashion', 'Services', 'Venues', 'Food', 'Retail'];
const LOCATIONS = [
  { name: 'Main Bazaar', lat: 8.81, lng: 78.14 },
  { name: 'Anna Nagar', lat: 8.812, lng: 78.132 },
  { name: 'Beach Road', lat: 8.818, lng: 78.147 },
  { name: 'North Authoor', lat: 8.8053, lng: 78.145 },
  { name: 'Bryant Nagar', lat: 8.799, lng: 78.135 },
];

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

function withTimeout<T>(operation: PromiseLike<T>, milliseconds: number): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Supabase timeout')), milliseconds);
  });

  try {
    return Promise.race([Promise.resolve(operation), timeoutPromise]).finally(() => {
      if (timeoutId) clearTimeout(timeoutId);
    });
  } catch (error) {
    if (timeoutId) clearTimeout(timeoutId);
    return Promise.reject(error);
  }
}

function readStoredCustomDeals(): Deal[] {
  try {
    const stored = localStorage.getItem(CUSTOM_DEALS_STORAGE_KEY);
    if (!stored) return [];
    const records: unknown = JSON.parse(stored);
    if (!Array.isArray(records)) return [];
    return records
      .filter((record): record is Record<string, unknown> => Boolean(record) && typeof record === 'object')
      .map((record) => normalizeDeal(record));
  } catch (error) {
    console.error('Unable to read locally saved offers:', getErrorMessage(error));
    return [];
  }
}

function writeStoredCustomDeal(deal: Deal): void {
  const stored = readStoredCustomDeals();
  const nextDeals = [deal, ...stored.filter((existing) => String(existing.id) !== String(deal.id))];
  localStorage.setItem(CUSTOM_DEALS_STORAGE_KEY, JSON.stringify(nextDeals));
}

function removeStoredCustomDeal(id: Deal['id']): void {
  const nextDeals = readStoredCustomDeals().filter((deal) => String(deal.id) !== String(id));
  localStorage.setItem(CUSTOM_DEALS_STORAGE_KEY, JSON.stringify(nextDeals));
}

function generateCounterPin(): string {
  const randomValue = new Uint32Array(1);
  globalThis.crypto.getRandomValues(randomValue);
  return String(1000 + (randomValue[0] % 9000));
}

function mergeMerchantDeals(databaseDeals: Deal[], localDeals: Deal[]): Deal[] {
  const merged = new Map<string, Deal>();
  for (const deal of [...databaseDeals, ...localDeals]) {
    const duplicate = [...merged.values()].some(
      (existing) => existing.business === deal.business && existing.title === deal.title
    );
    if (!merged.has(String(deal.id)) && !duplicate) merged.set(String(deal.id), deal);
  }
  return [...merged.values()];
}

function parseCoordinates(value: string): { lat: number; lng: number } | null {
  const patterns = [
    /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/,
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&](?:q|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/,
    /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/,
  ];

  for (const pattern of patterns) {
    const match = value.trim().match(pattern);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng };
    }
  }

  return null;
}

interface ValidatedVoucher {
  code: string;
  business: string;
  dealTitle: string;
  discount: string;
}

interface CustomerReview {
  id: string;
  store_name: string;
  rating: number;
  sentiment: 'positive' | 'neutral' | 'negative';
  tags: string[];
  comment: string | null;
  created_at: string;
}

interface SiteFeedback {
  id: string;
  category: 'Bug' | 'Feature Request' | 'UI/Experience';
  rating: number;
  message: string;
  language: 'EN' | 'TA';
  created_at: string;
}

export default function MerchantPortal() {
  const [user, setUser] = useState<User | null>(null);
  const [myDeals, setMyDeals] = useState<Deal[]>([]);
  const [counterPins, setCounterPins] = useState<Record<string, string>>({});
  const [customerReviews, setCustomerReviews] = useState<CustomerReview[]>([]);
  const [siteFeedback, setSiteFeedback] = useState<SiteFeedback[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  // Auth Form State
  const [isSignUp, setIsSignUp] = useState(false);
  const [isResetView, setIsResetView] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authMessage, setAuthMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modals & Scanner States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [editingDealId, setEditingDealId] = useState<number | string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isDetectingLocation, setIsDetectingLocation] = useState(false);
  const [locationCoordinatesLocked, setLocationCoordinatesLocked] = useState(false);
  const [locationMode, setLocationMode] = useState<'link' | 'fine_tune' | 'device_gps'>('link');
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [locationError, setLocationError] = useState('');
  const [qrDeal, setQrDeal] = useState<Deal | null>(null);
  const [posterDeal, setPosterDeal] = useState<Deal | null>(null);

  // Scanner State
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [redeemSuccess, setRedeemSuccess] = useState(false);
  const [scannerSession, setScannerSession] = useState(0);
  const [voucherCode, setVoucherCode] = useState('');
  const [redemptionError, setRedemptionError] = useState('');
  const [validatedVoucher, setValidatedVoucher] = useState<ValidatedVoucher | null>(null);
  const [isValidatingVoucher, setIsValidatingVoucher] = useState(false);
  const [isRedeemingVoucher, setIsRedeemingVoucher] = useState(false);
  const [redemptionCount, setRedemptionCount] = useState(0);
  const [voucherClaimCount, setVoucherClaimCount] = useState(0);
  const [voucherClaimsError, setVoucherClaimsError] = useState<string | null>(null);
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);
  const scanInProgressRef = useRef(false);

  const [formData, setFormData] = useState<Partial<Deal>>({
    title: '',
    business: '',
    logo_url: '',
    image_url: '',
    discount: '',
    original_price: '',
    deal_price: '',
    category: 'Retail',
    location: 'Main Bazaar',
    phone: '',
    expires_at: '',
    opening_time: '09:00',
    closing_time: '21:30',
    image: '',
    description: '',
    is_featured: false,
    is_demo: false,
    store_address: '',
    google_maps_url: '',
    landmark: '',
    terms: '',
    counter_pin: '',
  });

  useEffect(() => {
    void withTimeout(supabase.auth.getSession(), 3000)
      .then(({ data: { session } }) => {
        setUser(session?.user ?? null);
        if (session?.user) void fetchMyDeals(session.user.id);
        else setLoading(false);
      })
      .catch((error: unknown) => {
        console.error('Unable to restore merchant session:', getErrorMessage(error));
        setLoading(false);
      });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      if (session?.user) fetchMyDeals(session.user.id);
      else {
        setMyDeals([]);
        setCounterPins({});
        setCustomerReviews([]);
        setSiteFeedback([]);
        setVoucherClaimCount(0);
        setVoucherClaimsError(null);
        setInsightsLoading(false);
        setInsightsError(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleVoucherCodeRedeem = useCallback(async (code: string): Promise<boolean> => {
    const normalizedCode = code.trim().toUpperCase();
    setRedeemSuccess(false);
    setRedemptionError('');
    setValidatedVoucher(null);
    if (!/^LDH-[A-F0-9]{8}$/.test(normalizedCode) || !user) {
      setRedemptionError('Enter a valid voucher code such as LDH-A1B2C3D4.');
      return false;
    }

    setIsValidatingVoucher(true);
    try {
      const { data, error } = await withTimeout(
        supabase.rpc('validate_voucher', { p_voucher_code: normalizedCode }),
        4000
      );
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : null;
      if (!result || typeof result !== 'object') {
        throw new Error('The voucher service returned an invalid response.');
      }
      if (result.status === 'already_redeemed') {
        setRedemptionError('This voucher has already been redeemed.');
        return false;
      }
      if (result.status !== 'valid') {
        setRedemptionError('Voucher not found for an active offer owned by this merchant.');
        return false;
      }
      if (
        typeof result.voucher_code !== 'string' ||
        typeof result.business !== 'string' ||
        typeof result.deal_title !== 'string' ||
        typeof result.discount !== 'string'
      ) {
        throw new Error('The voucher service returned incomplete offer details.');
      }

      setVoucherCode(normalizedCode);
      setValidatedVoucher({
        code: result.voucher_code,
        business: result.business,
        dealTitle: result.deal_title,
        discount: result.discount,
      });
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        try {
          await scanner.clear();
        } catch (clearError) {
          console.error('Unable to stop the voucher scanner after validation:', getErrorMessage(clearError));
        }
      }
      return true;
    } catch (error: unknown) {
      console.error('Unable to validate voucher:', getErrorMessage(error));
      setRedemptionError(`Unable to verify voucher online: ${getErrorMessage(error)}`);
      return false;
    } finally {
      setIsValidatingVoucher(false);
    }
  }, [user]);

  const handleRedeemValidatedVoucher = useCallback(async () => {
    if (!user || !validatedVoucher || isRedeemingVoucher) return;

    setIsRedeemingVoucher(true);
    setRedemptionError('');
    try {
      const { data: redeemed, error } = await withTimeout(
        supabase.rpc('redeem_voucher', { p_voucher_code: validatedVoucher.code }),
        4000
      );
      if (error) throw error;
      if (redeemed !== true) {
        setRedemptionError('This voucher has already been redeemed.');
        setValidatedVoucher(null);
        return;
      }
      setRedeemSuccess(true);
      setRedemptionCount((count) => count + 1);
    } catch (error: unknown) {
      console.error('Unable to redeem voucher:', getErrorMessage(error));
      setRedemptionError(`Unable to redeem voucher: ${getErrorMessage(error)}`);
    } finally {
      setIsRedeemingVoucher(false);
    }
  }, [isRedeemingVoucher, user, validatedVoucher]);

  // Camera QR Scanner Lifecycle
  useEffect(() => {
    if (isScannerOpen) {
      const scanner = new Html5QrcodeScanner(
        'reader',
        { fps: 10, qrbox: { width: 250, height: 250 } },
        false
      );
      scannerRef.current = scanner;
      scanner.render(
        (decodedText) => {
          if (scanInProgressRef.current) return;
          scanInProgressRef.current = true;
          void handleVoucherCodeRedeem(decodedText).then((isValid) => {
            if (!isValid) scanInProgressRef.current = false;
          });
        },
        () => {}
      );

      return () => {
        if (scannerRef.current === scanner) {
          scannerRef.current = null;
          void scanner.clear().catch((error: unknown) => {
            console.error('Unable to clear the voucher scanner:', getErrorMessage(error));
          });
        }
      };
    }
  }, [isScannerOpen, scannerSession, handleVoucherCodeRedeem]);

  async function fetchMyDeals(userId: string) {
    const localDeals = readStoredCustomDeals().filter(isDealActive);
    setMyDeals(localDeals);
    setRedemptionCount(0);
    setVoucherClaimCount(0);
    setVoucherClaimsError(null);
    setLoading(true);
    try {
      const { data, error } = await withTimeout(
        supabase
          .from('deals')
          .select(MERCHANT_DEAL_COLUMNS)
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        3000
      );

      if (error) throw error;
      const databaseDeals = (data || []).map((record: Record<string, unknown>) =>
        normalizeDeal(record)
      ).filter((deal: Deal) =>
        deal.is_verified_merchant === true &&
        isDealActive(deal) &&
        Boolean(deal.business?.trim()) &&
        Boolean(deal.title?.trim())
      );
      const activeDeals = databaseDeals.length > 0 ? databaseDeals : VERIFIED_REAL_DEALS;
      setMyDeals(mergeMerchantDeals(activeDeals, localDeals));
      try {
        const { data: pinData, error: pinError } = await withTimeout(
          supabase.rpc('get_merchant_counter_pins'),
          4000
        );
        if (pinError) throw pinError;
        if (!Array.isArray(pinData)) {
          throw new Error('The counter PIN service returned an invalid response.');
        }
        const nextPins: Record<string, string> = {};
        pinData.forEach((entry: unknown) => {
          if (
            typeof entry === 'object' &&
            entry !== null &&
            'deal_id' in entry &&
            typeof entry.deal_id === 'string' &&
            'counter_pin' in entry &&
            typeof entry.counter_pin === 'string' &&
            /^\d{4}$/.test(entry.counter_pin)
          ) {
            nextPins[String(entry.deal_id)] = entry.counter_pin;
          }
        });
        setCounterPins(nextPins);
      } catch (error: unknown) {
        console.error('Unable to fetch merchant counter PINs:', getErrorMessage(error));
        setSaveNotice(`Unable to load counter PINs: ${getErrorMessage(error)}`);
        setCounterPins({});
      }
      try {
        const { data: claimCount, error: claimCountError } = await withTimeout(
          supabase.rpc('get_merchant_claim_count'),
          4000
        );
        if (claimCountError) throw claimCountError;
        const parsedClaimCount = typeof claimCount === 'string' ? Number(claimCount) : claimCount;
        if (typeof parsedClaimCount !== 'number' || !Number.isSafeInteger(parsedClaimCount) || parsedClaimCount < 0) {
          throw new Error('The claim analytics service returned an invalid count.');
        }
        setVoucherClaimCount(parsedClaimCount);
      } catch (error: unknown) {
        console.error('Unable to fetch merchant voucher claim count:', getErrorMessage(error));
        setVoucherClaimsError(`Unable to load voucher claims: ${getErrorMessage(error)}`);
      }
    } catch (err: unknown) {
      console.error('Error fetching merchant deals:', getErrorMessage(err));
      setMyDeals(localDeals);
      setCounterPins({});
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    if (!user) return () => { active = false; };

    const loadCustomerInsights = async () => {
      setInsightsLoading(true);
      setInsightsError(null);
      try {
        const storeNames = [...new Set(
          myDeals.map((deal) => deal.business.trim()).filter(Boolean)
        )];
        let reviews: CustomerReview[] = [];

        if (storeNames.length > 0) {
          const { data, error } = await withTimeout(
            supabase
              .from('reviews')
              .select('id, store_name, rating, sentiment, tags, comment, created_at')
              .in('store_name', storeNames)
              .order('created_at', { ascending: false }),
            5000
          );
          if (error) throw error;
          reviews = (data ?? []).flatMap((record) => {
            const sentiment = record.sentiment;
            if (
              typeof record.id !== 'string' ||
              typeof record.store_name !== 'string' ||
              typeof record.rating !== 'number' ||
              (sentiment !== 'positive' && sentiment !== 'neutral' && sentiment !== 'negative') ||
              typeof record.created_at !== 'string'
            ) {
              return [];
            }
            return [{
              id: record.id,
              store_name: record.store_name,
              rating: record.rating,
              sentiment,
              tags: Array.isArray(record.tags)
                ? record.tags.filter((tag: unknown): tag is string => typeof tag === 'string')
                : [],
              comment: typeof record.comment === 'string' ? record.comment : null,
              created_at: record.created_at,
            }];
          });
        }

        const { data: feedbackData, error: feedbackError } = await withTimeout(
          supabase
            .from('feedback')
            .select('id, category, rating, message, language, created_at')
            .order('created_at', { ascending: false })
            .limit(100),
          5000
        );
        if (feedbackError) throw feedbackError;
        const feedback = (feedbackData ?? []).flatMap((record) => {
          const category = record.category;
          const language = record.language;
          if (
            typeof record.id !== 'string' ||
            (category !== 'Bug' && category !== 'Feature Request' && category !== 'UI/Experience') ||
            typeof record.rating !== 'number' ||
            typeof record.message !== 'string' ||
            (language !== 'EN' && language !== 'TA') ||
            typeof record.created_at !== 'string'
          ) {
            return [];
          }
          return [{
            id: record.id,
            category,
            rating: record.rating,
            message: record.message,
            language,
            created_at: record.created_at,
          }];
        });

        if (active) {
          setCustomerReviews(reviews);
          setSiteFeedback(feedback);
        }
      } catch (error: unknown) {
        console.error('Unable to load customer reviews and website feedback:', getErrorMessage(error));
        if (active) setInsightsError(`Unable to load review and feedback insights: ${getErrorMessage(error)}`);
      } finally {
        if (active) setInsightsLoading(false);
      }
    };

    void loadCustomerInsights();
    return () => {
      active = false;
    };
  }, [myDeals, user]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthMessage(null);
    try {
      if (isSignUp) {
        const { error } = await withTimeout(supabase.auth.signUp({ email, password }), 4000);
        if (error) throw error;
        setAuthMessage({ type: 'success', text: 'Registration complete! Please sign in with your credentials.' });
        setIsSignUp(false);
      } else {
        const { error } = await withTimeout(supabase.auth.signInWithPassword({ email, password }), 4000);
        if (error) throw error;
      }
    } catch (err: unknown) {
      const message = getErrorMessage(err);
      const isNetworkFailure = /load failed|failed to fetch|network|timed out/i.test(message);
      setAuthMessage({
        type: 'error',
        text: isNetworkFailure
          ? 'Unable to reach the sign-in service right now. Please check your connection and try again.'
          : `Sign-in failed: ${message}`,
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async (event: React.FormEvent) => {
    event.preventDefault();
    setAuthLoading(true);
    setAuthMessage(null);
    try {
      const redirectTo = `${typeof window !== 'undefined' ? window.location.origin : ''}/merchant`;
      const { error } = await withTimeout(
        supabase.auth.resetPasswordForEmail(email, { redirectTo }),
        4000
      );
      if (error) throw error;
      setAuthMessage({ type: 'success', text: 'Password reset link sent to your email.' });
    } catch (error: unknown) {
      setAuthMessage({
        type: 'error',
        text: `Unable to send reset link: ${getErrorMessage(error)}`,
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  const copyStorefrontLink = async (deal: Deal) => {
    const url = `${window.location.origin}/shop/${slugifyStoreName(deal.business)}`;
    try {
      await navigator.clipboard.writeText(url);
      setSaveNotice(`Storefront link copied for ${deal.business}.`);
    } catch (error: unknown) {
      console.error('Unable to copy the merchant storefront link:', getErrorMessage(error));
      setSaveNotice(`Unable to copy storefront link: ${getErrorMessage(error)}`);
    }
  };

  const handlePhoneBlur = () => {
    let clean = (formData.phone || '').replace(/[^0-9]/g, '');
    if (clean.startsWith('91') && clean.length === 12) clean = clean.substring(2);
    if (clean.startsWith('0') && clean.length === 11) clean = clean.substring(1);
    setFormData((prev) => ({ ...prev, phone: clean }));
  };

  const handleImageUpload = async (file: File, type: 'deal' | 'logo') => {
    if (file.size > 2 * 1024 * 1024) {
      alert('File size exceeds 2MB limit.');
      return;
    }

    try {
      if (type === 'deal') setUploading(true);
      else setLogoUploading(true);

      const fileExt = file.name.split('.').pop();
      const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}.${fileExt}`;
      const filePath = `uploads/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('deal-images')
        .upload(filePath, file, { cacheControl: '3600', upsert: false });

      if (uploadError) throw uploadError;

      const { data } = supabase.storage
        .from('deal-images')
        .getPublicUrl(filePath);

      if (type === 'deal') {
        setFormData((prev) => ({
          ...prev,
          image: data.publicUrl,
          image_url: data.publicUrl,
        }));
      } else {
        setFormData((prev) => ({ ...prev, logo_url: data.publicUrl }));
      }
    } catch (err: unknown) {
      alert(`Upload error: ${getErrorMessage(err)}`);
    } finally {
      if (type === 'deal') setUploading(false);
      else setLogoUploading(false);
    }
  };

  const handlePriceChange = (field: 'original_price' | 'deal_price', value: string) => {
    const updatedForm = { ...formData, [field]: value };
    const orig = parseFloat(String(field === 'original_price' ? value : formData.original_price));
    const deal = parseFloat(String(field === 'deal_price' ? value : formData.deal_price));

    if (orig > 0 && deal > 0 && orig > deal) {
      const discountPercent = Math.round(((orig - deal) / orig) * 100);
      updatedForm.discount = `${discountPercent}% OFF`;
    }

    setFormData(updatedForm);
  };

  const handleLocationChange = (locName: string) => {
    setLocationCoordinatesLocked(false);
    setFormData((prev) => ({
      ...prev,
      location: locName,
    }));
  };

  const handleMapsLocationChange = (value: string) => {
    const coordinates = parseCoordinates(value);
    setLocationError('');
    setLocationCoordinatesLocked(Boolean(coordinates));
    setFormData((prev) => ({
      ...prev,
      google_maps_url: value,
      lat: coordinates?.lat,
      lng: coordinates?.lng,
    }));
  };

  const handleMapsLocationBlur = async () => {
    const mapsUrl = formData.google_maps_url?.trim();
    if (!mapsUrl || parseCoordinates(mapsUrl)) return;
    setLocationError('');
    try {
      const response = await fetch('/api/expand-maps-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: mapsUrl }),
      });
      const result: unknown = await response.json();
      if (
        !response.ok ||
        typeof result !== 'object' ||
        result === null ||
        !('lat' in result) ||
        typeof result.lat !== 'number' ||
        !('lng' in result) ||
        typeof result.lng !== 'number'
      ) {
        const message =
          typeof result === 'object' &&
          result !== null &&
          'error' in result &&
          typeof result.error === 'string'
            ? result.error
            : 'Could not find shop coordinates in that Maps link.';
        setLocationError(message);
        return;
      }
      const latitude = result.lat;
      const longitude = result.lng;
      const expandedUrl =
        'expandedUrl' in result && typeof result.expandedUrl === 'string'
          ? result.expandedUrl
          : mapsUrl;
      setFormData((previous) => ({
        ...previous,
        lat: latitude,
        lng: longitude,
        google_maps_url: expandedUrl,
      }));
      setLocationCoordinatesLocked(true);
      setLocationError('');
    } catch (error: unknown) {
      console.error('Unable to expand Google Maps URL:', getErrorMessage(error));
      setLocationError('Could not expand this Maps link. You can fine-tune the pin manually.');
    }
  };

  const adjustShopPin = (axis: 'lat' | 'lng', amount: number) => {
    setFormData((previous) => {
      const value = previous[axis];
      if (typeof value !== 'number') return previous;
      const adjusted = Number((value + amount).toFixed(6));
      const lat = axis === 'lat' ? adjusted : previous.lat;
      const lng = axis === 'lng' ? adjusted : previous.lng;
      return {
        ...previous,
        [axis]: adjusted,
        google_maps_url:
          typeof lat === 'number' && typeof lng === 'number'
            ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
            : previous.google_maps_url,
      };
    });
    setLocationCoordinatesLocked(true);
  };

  const handleDetectShopLocation = () => {
    if (!navigator.geolocation) {
      setLocationError('Location detection is not supported by this browser.');
      return;
    }

    setIsDetectingLocation(true);
    setGpsAccuracy(null);
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setFormData((prev) => ({
          ...prev,
          lat: coords.latitude,
          lng: coords.longitude,
          google_maps_url: `https://www.google.com/maps/search/?api=1&query=${coords.latitude},${coords.longitude}`,
        }));
        setGpsAccuracy(coords.accuracy);
        setLocationCoordinatesLocked(true);
        setIsDetectingLocation(false);
      },
      (error) => {
        setLocationError(
          error.code === error.PERMISSION_DENIED
            ? 'Location permission was denied. Enable it in your browser or paste a Maps link.'
            : error.code === error.TIMEOUT
              ? 'Could not detect your location in time. Please try again.'
              : 'Could not detect your location. Please try again or paste a Maps link.'
        );
        setIsDetectingLocation(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleSaveDeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!formData.title || !formData.business) {
      alert('Title and Business name are required.');
      return;
    }
    if (typeof formData.lat !== 'number' || typeof formData.lng !== 'number') {
      alert('Paste a Google Maps link containing coordinates or detect your shop location before saving.');
      return;
    }
    const matchingStorePin = myDeals.find(
      (deal) => deal.business.trim().toLocaleLowerCase() === formData.business?.trim().toLocaleLowerCase()
    );
    const counterPin =
      formData.counter_pin ||
      counterPins[String(editingDealId)] ||
      (matchingStorePin ? counterPins[String(matchingStorePin.id)] : undefined) ||
      generateCounterPin();
    if (!/^\d{4}$/.test(counterPin)) {
      alert('Counter PIN must contain exactly four digits.');
      return;
    }

    setSubmitting(true);
    const cleanPhone = (formData.phone || '').replace(/[^0-9]/g, '');

    const payload = {
      title: formData.title,
      business: formData.business,
      logo_url: formData.logo_url || null,
      discount: formData.discount || '',
      original_price: formData.original_price ? Number(formData.original_price) : null,
      deal_price: formData.deal_price ? Number(formData.deal_price) : null,
      category: formData.category,
      location: formData.location || 'Main Bazaar',
      phone: cleanPhone,
      expires_at: formData.expires_at || null,
      opening_time: formData.opening_time || '09:00',
      closing_time: formData.closing_time || '21:30',
      is_featured: Boolean(formData.is_featured),
      is_demo: Boolean(formData.is_demo),
      store_address: formData.store_address || '',
      google_maps_url: formData.google_maps_url || '',
      landmark: formData.landmark || '',
      terms: formData.terms?.trim() || null,
      counter_pin: counterPin,
      lat: formData.lat,
      lng: formData.lng,
      image: formData.image || null,
      image_url: formData.image_url?.trim() || formData.image || null,
      description: formData.description || '',
      user_id: user.id,
    };

    if (typeof editingDealId === 'number') {
      try {
        const { error } = await withTimeout(
          supabase.from('deals').update(payload).eq('id', editingDealId),
          3000
        );
        if (error) throw error;
        setIsModalOpen(false);
        setEditingDealId(null);
        await fetchMyDeals(user.id);
      } catch (error: unknown) {
        alert(`Error saving offer: ${getErrorMessage(error)}`);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const optimisticId = typeof editingDealId === 'string' ? editingDealId : `local-${Date.now()}`;
    const optimisticDeal = normalizeDeal({
      ...payload,
      counter_pin: undefined,
      id: optimisticId,
      is_active: true,
      is_verified_merchant: true,
      vouchers_left: formData.vouchers_left ?? formData.vouchersCount ?? 0,
    });
    let localSaveError: unknown;
    try {
      writeStoredCustomDeal(optimisticDeal);
    } catch (error: unknown) {
      localSaveError = error;
      console.error('Unable to persist the new offer locally:', getErrorMessage(error));
    }

    setMyDeals((current) =>
      mergeMerchantDeals(
        current.filter((deal) => String(deal.id) !== String(optimisticId)),
        [optimisticDeal]
      )
    );
    setIsModalOpen(false);
    setEditingDealId(null);
    setSubmitting(false);
    setSaveNotice(
      localSaveError
        ? 'Offer is visible in this dashboard, but browser storage is unavailable.'
        : 'Offer published locally. Syncing it to your account…'
    );

    void withTimeout(
      supabase.from('deals').insert([payload]).select(MERCHANT_DEAL_COLUMNS).single(),
      3000
    )
      .then(({ data, error }) => {
        if (error) throw error;
        if (!data) throw new Error('Supabase did not return the saved offer.');
        const syncedDeal: Deal = { ...optimisticDeal, id: data.id };
        setMyDeals((current) =>
          mergeMerchantDeals(
            current.filter((deal) => String(deal.id) !== String(optimisticId)),
            [syncedDeal]
          )
        );
        void fetchMyDeals(user.id);
        try {
          if (String(optimisticId) !== String(syncedDeal.id)) {
            removeStoredCustomDeal(optimisticId);
          }
          writeStoredCustomDeal(syncedDeal);
          setSaveNotice('Offer saved to your account.');
        } catch (error: unknown) {
          console.error('Offer saved remotely, but local cache update failed:', getErrorMessage(error));
          setSaveNotice('Offer saved to your account, but browser storage could not be updated.');
        }
      })
      .catch((error: unknown) => {
        console.error('Unable to sync the locally published offer:', getErrorMessage(error));
        setSaveNotice(
          'Offer remains in this browser, but could not be synced to your account. Check your connection and try again.'
        );
      });
  };

  const handleDeleteDeal = async (id: Deal['id']) => {
    if (!confirm('Are you sure you want to remove this active deal?')) return;
    try {
      if (typeof id === 'string') {
        removeStoredCustomDeal(id);
        setMyDeals((current) => current.filter((deal) => String(deal.id) !== id));
        return;
      }
      const { error } = await withTimeout(supabase.from('deals').delete().eq('id', id), 3000);
      if (error) throw error;
      if (user) await fetchMyDeals(user.id);
    } catch (err: unknown) {
      alert(`Deletion error: ${getErrorMessage(err)}`);
    }
  };

  const openEdit = (deal: Deal) => {
    setEditingDealId(deal.id);
    setFormData({ ...deal, counter_pin: counterPins[String(deal.id)] || '' });
    setLocationCoordinatesLocked(
      typeof deal.lat === 'number' && typeof deal.lng === 'number'
    );
    setLocationMode(deal.google_maps_url ? 'link' : 'fine_tune');
    setGpsAccuracy(null);
    setLocationError('');
    setIsModalOpen(true);
  };

  const totalViews = myDeals.reduce((sum, deal) => sum + (deal.views_count || 0), 0);
  const totalInquiries = myDeals.reduce(
    (sum, deal) => sum + (deal.whatsapp_clicks ?? deal.inquiries_count ?? 0),
    0
  );
  const totalDirectionRequests = myDeals.reduce(
    (sum, deal) => sum + (deal.map_clicks ?? deal.views_count ?? 0),
    0
  );
  const averageShopRating = customerReviews.length
    ? customerReviews.reduce((sum, review) => sum + review.rating, 0) / customerReviews.length
    : null;
  const sentimentCounts = customerReviews.reduce(
    (counts, review) => {
      counts[review.sentiment] += 1;
      return counts;
    },
    { positive: 0, neutral: 0, negative: 0 }
  );
  const commonReviewTags = useMemo(() => {
    const tagCounts = new Map<string, number>();
    customerReviews.forEach((review) => {
      review.tags.forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1));
    });
    return [...tagCounts.entries()].sort((first, second) => second[1] - first[1]).slice(0, 5);
  }, [customerReviews]);
  const recentReviewComments = customerReviews
    .filter((review) => review.comment?.trim())
    .slice(0, 5);
  const printStore = myDeals[0]?.business || '';
  const printStoreUrl = typeof window === 'undefined'
    ? '/'
    : `${window.location.origin}/shop/${myDeals[0] ? slugifyStoreName(myDeals[0].business) : ''}`;

  if (!user) {
    return (
      <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col justify-between">
        <header className="border-b border-slate-800 bg-[#0a101d]/80 px-4 sm:px-6 py-4 flex items-center justify-between">
          <Link href="/" className="text-xs sm:text-sm font-semibold text-slate-400 hover:text-white flex items-center gap-1.5">
            ← Storefront
          </Link>
          <span className="text-xs bg-blue-500/10 text-blue-400 border border-blue-500/20 px-3 py-1 rounded-full font-bold">
            Merchant Center
          </span>
        </header>

        <div className="max-w-md w-full mx-auto p-4 sm:p-6 my-auto">
          <div className="bg-[#0e1626] border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="text-center space-y-2">
              <span className="text-3xl">🏬</span>
              <h1 className="text-xl sm:text-2xl font-bold text-white">
                {isResetView ? 'Reset Merchant Password' : 'Merchant Partner Sign In'}
              </h1>
              <p className="text-xs text-slate-400">
                Publish promotions, scan customer voucher codes, and track in-store analytics.
              </p>
            </div>

            {authMessage && (
              <div
                role="status"
                className={`rounded-xl border px-3 py-2.5 text-xs ${
                  authMessage.type === 'success'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                }`}
              >
                {authMessage.text}
              </div>
            )}

            {isResetView ? (
              <form onSubmit={handlePasswordReset} className="space-y-4 text-xs sm:text-sm">
                <div>
                  <label className="block text-slate-400 mb-1">Business Email</label>
                  <input
                    type="email"
                    required
                    placeholder="store@domain.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="w-full bg-[#080d16] border border-slate-800 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-3 bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold rounded-xl transition shadow-lg shadow-blue-500/25"
                >
                  {authLoading ? 'Sending...' : 'Send Reset Link'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsResetView(false);
                    setAuthMessage(null);
                  }}
                  className="w-full text-xs text-slate-400 hover:text-white"
                >
                  Back to sign in
                </button>
              </form>
            ) : <form onSubmit={handleAuth} className="space-y-4 text-xs sm:text-sm">
              <div>
                <label className="block text-slate-400 mb-1">Business Email</label>
                <input
                  type="email"
                  required
                  placeholder="store@domain.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-[#080d16] border border-slate-800 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-[#080d16] border border-slate-800 rounded-xl p-3 text-white focus:outline-none focus:border-blue-500"
                />
                {!isSignUp && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsResetView(true);
                      setAuthMessage(null);
                    }}
                    className="mt-2 text-xs text-blue-400 hover:text-blue-300 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white font-semibold rounded-xl transition shadow-lg shadow-blue-500/25"
              >
                {authLoading ? 'Verifying...' : isSignUp ? 'Register Business Account' : 'Access Merchant Workspace'}
              </button>
            </form>}

            {!isResetView && <div className="text-center">
              <button
                type="button"
                onClick={() => {
                  setIsSignUp(!isSignUp);
                  setAuthMessage(null);
                }}
                className="text-xs text-blue-400 hover:underline"
              >
                {isSignUp ? 'Already registered? Sign In' : 'New store owner? Create merchant account'}
              </button>
            </div>}

          </div>
        </div>

        <footer className="text-center py-6 text-xs text-slate-600 border-t border-slate-900">
          Local Deals Hub Partner Infrastructure
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 font-sans antialiased">
      <header className="border-b border-slate-800 bg-[#0a101d] sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-0 sm:h-16 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between">
            <span className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            🏬 Merchant Central
            </span>
            <Link
              href="/"
              className="sm:hidden text-[11px] text-slate-400 hover:text-white bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700"
            >
              ← Storefront
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/"
              className="hidden sm:inline-block text-xs text-slate-400 hover:text-white bg-slate-800/60 px-3 py-1.5 rounded-lg border border-slate-700 transition"
            >
              ← View Live Storefront
            </Link>

            {/* In-Store Scanner Trigger */}
            <button
              onClick={() => {
                setRedeemSuccess(false);
                setRedemptionError('');
                setValidatedVoucher(null);
                scanInProgressRef.current = false;
                setScannerSession((session) => session + 1);
                setIsScannerOpen(true);
              }}
              className="bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs sm:text-sm px-3 sm:px-3.5 py-2 rounded-xl transition shadow-lg shadow-emerald-600/20 flex items-center gap-1.5"
            >
              <span>📷</span>
              <span>Open In-Store Voucher Scanner</span>
            </button>

            <div className="flex min-w-0 items-center gap-2">
              <button
                onClick={() => window.print()}
                className="min-w-0 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-800 sm:px-3.5 sm:text-sm rounded-xl border border-zinc-800"
              >
                🖨️ Download/Print Counter QR Card
              </button>
              {myDeals[0] && (
                <div className="shrink-0 rounded-xl border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1.5 text-center">
                  <span className="block text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                    {printStore} PIN
                  </span>
                  <span className="font-mono text-lg font-black tracking-[0.25em] text-emerald-300">
                    {counterPins[String(myDeals[0].id)] || '----'}
                  </span>
                </div>
              )}
            </div>

            <button
              onClick={() => {
                setEditingDealId(null);
                setLocationCoordinatesLocked(false);
                setLocationMode('link');
                setGpsAccuracy(null);
                setLocationError('');
                setFormData({
                  title: '',
                  business: '',
                  logo_url: '',
                  image_url: '',
                  discount: '',
                  original_price: '',
                  deal_price: '',
                  category: 'Retail',
                  location: 'Main Bazaar',
                  phone: '',
                  expires_at: '',
                  opening_time: '09:00',
                  closing_time: '21:30',
                  image: '',
                  description: '',
                  is_featured: false,
                  is_demo: false,
                  store_address: '',
                  google_maps_url: '',
                  landmark: '',
                  terms: '',
                  counter_pin: generateCounterPin(),
                });
                setIsModalOpen(true);
              }}
              className="flex-1 sm:flex-none text-center bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs sm:text-sm px-3.5 py-2 rounded-xl transition shadow-lg shadow-blue-500/20"
            >
              + Create Promotion
            </button>
            <button
              onClick={handleSignOut}
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs px-3 py-2 rounded-xl transition"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6 sm:space-y-8">
        {saveNotice && (
          <p
            role="status"
            className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-3 text-sm text-blue-200"
          >
            {saveNotice}
          </p>
        )}

        <FlashDealBroadcast deals={myDeals} />

        {/* KPI Performance Metrics */}
        <section className="bg-zinc-900 border border-zinc-800 rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-white">Quick Voucher Verification</h2>
            <p className="text-xs text-slate-400 mt-1">Scan or enter a customer&apos;s voucher code to verify the offer before applying its discount.</p>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleVoucherCodeRedeem(voucherCode);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              value={voucherCode}
              onChange={(event) => {
                setVoucherCode(event.target.value.toUpperCase());
                setValidatedVoucher(null);
                setRedeemSuccess(false);
                setRedemptionError('');
              }}
              placeholder="LDH-A1B2C3D4"
              pattern="LDH-[A-Fa-f0-9]{8}"
              maxLength={12}
              aria-label="Voucher code"
              className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm text-zinc-100 font-mono focus:outline-none focus:border-emerald-500"
            />
            <button type="submit" disabled={isValidatingVoucher} className="bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white px-4 py-2.5 rounded-xl text-xs font-bold">
              {isValidatingVoucher ? 'Checking...' : 'Verify Voucher'}
            </button>
          </form>
          {redemptionError && <p role="alert" className="text-xs text-rose-400">{redemptionError}</p>}
          {validatedVoucher && (
            <div className={`rounded-xl border p-4 text-left ${redeemSuccess ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-blue-500/30 bg-blue-500/10'}`}>
              <p role="status" className={`text-xs font-bold uppercase ${redeemSuccess ? 'text-emerald-300' : 'text-blue-200'}`}>
                {redeemSuccess ? '✓ Voucher redeemed' : '✓ Voucher valid'}
              </p>
              <p className="mt-2 text-sm font-bold text-white">{validatedVoucher.business}</p>
              <p className="text-xs text-slate-300">{validatedVoucher.dealTitle}</p>
              <p className="mt-2 text-sm font-black text-emerald-300">{validatedVoucher.discount}</p>
              {!redeemSuccess && (
                <button
                  type="button"
                  disabled={isRedeemingVoucher}
                  onClick={() => void handleRedeemValidatedVoucher()}
                  className="mt-3 w-full rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-60"
                >
                  {isRedeemingVoucher ? 'Redeeming...' : 'Mark as Redeemed'}
                </button>
              )}
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <div className="bg-[#0e1626] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-1">
            <span className="text-xs text-slate-400 font-medium">Active Promotions</span>
            <div className="text-2xl font-bold text-white">{myDeals.length}</div>
          </div>

          <div className="bg-[#0e1626] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-1">
            <span className="text-xs text-slate-400 font-medium">Total Inquiries</span>
            <div className="text-2xl font-bold text-emerald-400">{totalInquiries}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1 rounded-2xl border border-slate-800 bg-[#0e1628] p-4">
            <span className="text-xs font-medium text-slate-400">🧭 Total Direction Requests</span>
            <span className="text-2xl font-black text-blue-300">{totalDirectionRequests}</span>
          </div>
          <div className="flex flex-col gap-1 rounded-2xl border border-slate-800 bg-[#0e1628] p-4">
            <span className="text-xs font-medium text-slate-400">💬 WhatsApp Leads Generated</span>
            <span className="text-2xl font-black text-emerald-400">{totalInquiries}</span>
          </div>
          <div className="flex flex-col gap-1 rounded-2xl border border-slate-800 bg-[#0e1628] p-4">
            <span className="text-xs font-medium text-slate-400">🎟 Voucher Claims</span>
            <span className="text-2xl font-black text-indigo-300">{voucherClaimCount}</span>
            {voucherClaimsError && (
              <span role="alert" className="break-words text-[10px] text-rose-300">
                {voucherClaimsError}
              </span>
            )}
          </div>
          <div className="flex flex-col gap-1 rounded-2xl border border-slate-800 bg-[#0e1628] p-4">
            <span className="text-xs font-medium text-slate-400">✓ Vouchers Redeemed</span>
            <span className="text-2xl font-black text-indigo-300">{redemptionCount}</span>
          </div>
        </div>

        <section
          aria-labelledby="customer-insights-title"
          className="space-y-4 rounded-2xl border border-slate-800 bg-[#0e1626] p-4 shadow-xl sm:p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 id="customer-insights-title" className="text-sm font-bold text-white sm:text-base">
                Customer Reviews &amp; Site Feedback
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Customer sentiment for your shops and recent feedback about the website.
              </p>
            </div>
            {insightsLoading && <span className="text-[11px] text-slate-400">Refreshing insights…</span>}
          </div>

          {insightsError && (
            <p role="alert" className="break-words rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {insightsError}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <span className="block text-[10px] text-slate-400 sm:text-xs">Average Shop Rating</span>
              <span className="mt-1 block text-xl font-black text-amber-300">
                {averageShopRating === null ? '—' : `★ ${averageShopRating.toFixed(1)}`}
              </span>
            </div>
            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <span className="block text-[10px] text-slate-400 sm:text-xs">Total Reviews</span>
              <span className="mt-1 block text-xl font-black text-white">{customerReviews.length}</span>
            </div>
            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <span className="block text-[10px] text-slate-400 sm:text-xs">Positive / Neutral</span>
              <span className="mt-1 block text-xl font-black text-emerald-300">
                {sentimentCounts.positive} / {sentimentCounts.neutral}
              </span>
            </div>
            <div className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <span className="block text-[10px] text-slate-400 sm:text-xs">Negative Reviews</span>
              <span className="mt-1 block text-xl font-black text-rose-300">{sentimentCounts.negative}</span>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="min-w-0 space-y-4">
              <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 sm:p-4">
                <h3 className="text-xs font-bold text-white">Most Common Review Tags</h3>
                {commonReviewTags.length ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {commonReviewTags.map(([tag, count]) => (
                      <span key={tag} className="rounded-full border border-blue-500/20 bg-blue-500/10 px-2.5 py-1 text-[11px] text-blue-200">
                        {tag} <span className="font-bold">· {count}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">No review tags collected yet.</p>
                )}
              </section>

              <section className="rounded-xl border border-slate-800 bg-slate-950/50 p-3 sm:p-4">
                <h3 className="text-xs font-bold text-white">Recent Customer Comments</h3>
                <div className="mt-2 space-y-2">
                  {recentReviewComments.map((review) => (
                    <article key={review.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-semibold text-slate-200">{review.store_name}</span>
                        <span className="shrink-0 text-[10px] text-amber-300">★ {review.rating}</span>
                      </div>
                      <p className="mt-1 break-words text-xs leading-relaxed text-slate-300">{review.comment}</p>
                      <time className="mt-1 block text-[10px] text-slate-500" dateTime={review.created_at}>
                        {new Date(review.created_at).toLocaleDateString()}
                      </time>
                    </article>
                  ))}
                  {!recentReviewComments.length && (
                    <p className="text-xs text-slate-500">No customer comments yet.</p>
                  )}
                </div>
              </section>
            </div>

            <section className="min-w-0 rounded-xl border border-slate-800 bg-slate-950/50 p-3 sm:p-4">
              <h3 className="text-xs font-bold text-white">Recent Website Feedback by Category</h3>
              <div className="mt-2 space-y-3">
                {(['Bug', 'Feature Request', 'UI/Experience'] as const).map((category) => {
                  const items = siteFeedback.filter((item) => item.category === category).slice(0, 3);
                  return (
                    <div key={category} className="min-w-0">
                      <h4 className="text-[11px] font-semibold text-blue-200">{category}</h4>
                      {items.length ? (
                        <div className="mt-1.5 space-y-1.5">
                          {items.map((item) => (
                            <article key={item.id} className="min-w-0 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
                              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                                <span className="shrink-0">★ {item.rating} · {item.language}</span>
                                <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString()}</time>
                              </div>
                              <p className="mt-1 break-words text-xs leading-relaxed text-slate-300">{item.message}</p>
                            </article>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-[11px] text-slate-500">No recent items.</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </section>

        {/* Live Deals Section */}
        <div className="bg-[#0e1626] border border-slate-800 rounded-2xl p-4 sm:p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 className="text-sm sm:text-base font-bold text-white">Your Store Deals</h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowAnalytics(true)}
                className="rounded-lg border border-blue-500/30 bg-blue-500/10 px-3 py-1.5 text-xs font-bold text-blue-200 transition hover:bg-blue-500/20"
              >
                Marketing Analytics
              </button>
              <span className="text-xs text-slate-400">{myDeals.length} Listings</span>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-slate-500 text-xs sm:text-sm">Loading listings...</div>
          ) : myDeals.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <span className="text-3xl" aria-hidden="true">🏬</span>
              <h3 className="text-sm font-bold text-white">No active store promotions</h3>
              <p className="text-slate-400 text-xs sm:text-sm">
                Click &apos;+ Create Promotion&apos; to publish a verified neighborhood offer.
              </p>
              <button
                onClick={() => setIsModalOpen(true)}
                className="bg-blue-600 hover:bg-blue-500 text-white text-xs px-4 py-2 rounded-xl transition"
              >
                + Create Promotion
              </button>
            </div>
          ) : (
            <>
              {/* Mobile View */}
              <div className="block md:hidden space-y-3">
                {myDeals.map((deal) => (
                  <div key={deal.id} className="p-3.5 bg-[#080d16] border border-slate-800/80 rounded-xl space-y-3">
                    <div className="flex items-start gap-3">
                      {deal.logo_url && (
                        <img
                          src={deal.logo_url}
                          alt={deal.business}
                          className="w-10 h-10 rounded-full object-cover border border-slate-700 flex-shrink-0"
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <h4 className="text-xs font-bold text-white leading-tight truncate">{deal.title}</h4>
                        <p className="text-[11px] text-slate-400 truncate">
                          {deal.business} • {deal.location}
                        </p>
                        <div className="flex items-center gap-2 pt-1">
                          <span className="text-xs font-bold text-emerald-400">
                            {deal.deal_price ? `₹${deal.deal_price}` : deal.discount}
                          </span>
                          <span className="text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.5 rounded">
                            {deal.category}
                          </span>
                          <span className="text-[10px] text-slate-300">
                            💬 {deal.inquiries_count || 0} leads
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2">
                      <span className="min-w-0 text-[10px] font-semibold text-emerald-200">
                        Counter PIN <span className="ml-1 font-mono text-base font-black tracking-[0.2em]">{counterPins[String(deal.id)] || '----'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyStorefrontLink(deal)}
                        className="shrink-0 rounded-lg border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5 text-[10px] font-bold text-blue-200 transition hover:bg-blue-500/20"
                      >
                        Copy Storefront Link
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-800/60">
                      <button
                        onClick={() => setQrDeal(deal)}
                        className="py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium transition"
                      >
                        📱 QR Stand
                      </button>
                      <button
                        onClick={() => setPosterDeal(deal)}
                        className="py-1.5 bg-fuchsia-600/20 hover:bg-fuchsia-600/30 text-fuchsia-200 rounded-lg text-xs font-medium transition"
                      >
                        Story Poster
                      </button>
                      <button
                        onClick={() => openEdit(deal)}
                        className="py-1.5 bg-blue-600/20 hover:bg-blue-600 text-blue-400 hover:text-white rounded-lg text-xs font-medium transition"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDeleteDeal(deal.id)}
                        className="px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg text-xs font-medium transition"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-3">Brand & Title</th>
                      <th className="py-3">Category</th>
                      <th className="py-3">Deal Price</th>
                      <th className="py-3">Operating Hours</th>
                      <th className="py-3">Inquiries</th>
                      <th className="py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {myDeals.map((deal) => (
                      <tr key={deal.id} className="hover:bg-slate-800/30">
                        <td className="py-3 flex items-center gap-3">
                          {deal.logo_url && (
                            <img
                              src={deal.logo_url}
                              alt={deal.business}
                              className="w-8 h-8 rounded-full object-cover border border-slate-700 flex-shrink-0"
                            />
                          )}
                          <div>
                            <div className="font-bold text-white truncate max-w-xs">{deal.title}</div>
                            <div className="text-[11px] text-slate-400">{deal.business}</div>
                            <div className="mt-1 font-mono text-[10px] font-bold tracking-wider text-emerald-300">
                              Counter PIN: {counterPins[String(deal.id)] || '----'}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 text-slate-300">{deal.category}</td>
                        <td className="py-3 font-bold text-emerald-400">
                          {deal.deal_price ? `₹${deal.deal_price}` : deal.discount}
                        </td>
                        <td className="py-3 text-slate-400">
                          {deal.opening_time || '09:00'} - {deal.closing_time || '21:30'}
                        </td>
                        <td className="py-3 text-slate-300">💬 {deal.inquiries_count || 0}</td>
                        <td className="py-3 text-right space-x-2">
                          <button
                            type="button"
                            onClick={() => void copyStorefrontLink(deal)}
                            className="px-2.5 py-1 bg-blue-500/10 hover:bg-blue-500/20 text-blue-200 rounded-lg text-xs transition"
                          >
                            Copy Storefront Link
                          </button>
                          <button
                            onClick={() => setQrDeal(deal)}
                            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs transition"
                          >
                            📱 QR Stand
                          </button>
                          <button
                            onClick={() => setPosterDeal(deal)}
                            className="px-2.5 py-1 bg-fuchsia-600/20 hover:bg-fuchsia-600/30 text-fuchsia-200 rounded-lg text-xs transition"
                          >
                            Story Poster
                          </button>
                          <button
                            onClick={() => openEdit(deal)}
                            className="px-2.5 py-1 bg-blue-600/20 hover:bg-blue-600 text-blue-400 hover:text-white rounded-lg text-xs transition"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleDeleteDeal(deal.id)}
                            className="px-2.5 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 rounded-lg text-xs transition"
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </main>

      {showAnalytics && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setShowAnalytics(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="merchant-analytics-title"
            className="w-full max-w-2xl rounded-3xl border border-slate-700 bg-[#0e1628] p-5 shadow-2xl sm:p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h2 id="merchant-analytics-title" className="text-lg font-black text-white">
                  Store Marketing Analytics
                </h2>
                <p className="mt-1 text-xs text-slate-400">Performance across your active and past offers</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAnalytics(false)}
                aria-label="Close marketing analytics"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                <Eye size={18} className="text-blue-300" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-400">Total Views</span>
                <span className="text-2xl font-black text-white">{totalViews}</span>
              </div>
              <div className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                <MessageCircle size={18} className="text-emerald-300" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-400">WhatsApp Leads Generated</span>
                <span className="text-2xl font-black text-emerald-300">{totalInquiries}</span>
              </div>
              <div className="flex flex-col gap-2 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                <MapPin size={18} className="text-indigo-300" aria-hidden="true" />
                <span className="text-xs font-medium text-slate-400">Google Maps Direction Clicks</span>
                <span className="text-2xl font-black text-indigo-300">{totalDirectionRequests}</span>
              </div>
            </div>

            <div className="mt-5 max-h-[35vh] space-y-2 overflow-y-auto">
              {myDeals.map((deal) => (
                <div
                  key={deal.id}
                  className="flex items-center justify-between gap-4 rounded-xl border border-slate-800 bg-slate-900/70 p-3"
                >
                  <span className="min-w-0 truncate text-xs font-semibold text-white">{deal.title}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {deal.views_count || 0} views · {deal.whatsapp_clicks ?? deal.inquiries_count ?? 0} leads · {deal.map_clicks ?? deal.views_count ?? 0} directions
                  </span>
                </div>
              ))}
              {myDeals.length === 0 && (
                <p className="py-8 text-center text-sm text-slate-400">
                  Publish a promotion to start viewing its performance.
                </p>
              )}
            </div>
          </section>
        </div>
      )}

      {posterDeal && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center gap-4 overflow-y-auto bg-black/85 p-4 backdrop-blur-md"
          onClick={() => setPosterDeal(null)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="story-poster-title"
            className="flex max-h-[94vh] w-full max-w-sm flex-col items-center gap-3"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              className="story-poster relative flex aspect-[9/16] w-full flex-col items-center overflow-hidden rounded-[2rem] border border-white/25 bg-gradient-to-br from-fuchsia-600 via-rose-600 to-amber-400 px-6 py-8 text-center text-white shadow-2xl"
            >
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(255,255,255,0.35),transparent_38%)]" />
              <div className="relative flex h-full w-full flex-col items-center">
                <p className="text-[10px] font-black uppercase tracking-[0.25em] text-white/80">
                  LOCAL DEALS HUB
                </p>
                <p className="mt-5 rounded-full border border-white/40 bg-black/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider">
                  {posterDeal.location?.toLowerCase().includes('authoor') ? 'Authoor' : 'Thoothukudi'}
                </p>
                <h2 className="mt-3 text-2xl font-black leading-tight drop-shadow-lg">
                  {posterDeal.business}
                </h2>
                <p className="mt-5 text-[11px] font-bold uppercase tracking-[0.18em] text-white/85">
                  EXCLUSIVE LOCAL OFFER
                </p>
                <p className="mt-1 text-6xl font-black leading-none tracking-tight drop-shadow-lg">
                  {posterDeal.discount}
                </p>
                <p id="story-poster-title" className="mt-4 text-base font-bold leading-snug">
                  {posterDeal.title}
                </p>
                <div className="mt-auto rounded-2xl bg-white p-2.5 shadow-xl">
                  <QRCode
                    value={`${typeof window === 'undefined' ? '' : window.location.origin}/shop/${slugifyStoreName(posterDeal.business)}`}
                    size={132}
                  />
                </div>
                <p className="mt-3 text-[10px] font-semibold text-white/90">
                  Scan to discover the deal
                </p>
              </div>
            </div>
            <div className="story-poster-controls flex w-full items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-slate-900 transition hover:bg-slate-100"
              >
                Print / Save Poster
              </button>
              <button
                type="button"
                onClick={() => setPosterDeal(null)}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-300 transition hover:bg-slate-800"
              >
                Close
              </button>
            </div>
          </section>
        </div>
      )}

      <section
        className={`print-card hidden${posterDeal ? ' poster-print-hidden' : ''}`}
        aria-label="Printable table-top QR card"
      >
        <div className="print-card-inner">
          {[0, 1].map((face) => (
            <div className={`print-card-face print-card-face-${face}`} key={face}>
              <div>
                <p className="print-card-kicker">LOCAL DEALS HUB</p>
                <h1>{printStore}</h1>
                <p>Scan to claim today&apos;s exclusive in-store walk-in offers - Powered by Local Deals Hub</p>
              </div>
              <QRCode value={printStoreUrl} size={150} />
            </div>
          ))}
        </div>
      </section>

      {/* Camera QR Scanner Dialog */}
      {isScannerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
          <div className="bg-[#0e1626] border border-slate-800 rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 text-center">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                📷 Scan Customer Voucher
              </span>
              <button
                type="button"
                onClick={() => {
                  const scanner = scannerRef.current;
                  scannerRef.current = null;
                  if (scanner) {
                    void scanner.clear().catch((error: unknown) => {
                      console.error('Unable to close the voucher scanner:', getErrorMessage(error));
                    });
                  }
                  setIsScannerOpen(false);
                }}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div id="reader" className="w-full rounded-2xl overflow-hidden bg-black" />

            {redemptionError && (
              <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-left text-xs text-rose-300">
                {redemptionError}
              </p>
            )}

            {validatedVoucher && (
              <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 rounded-2xl space-y-1">
                <span className="text-xs font-bold uppercase text-emerald-400">
                  {redeemSuccess ? '✓ VOUCHER REDEEMED' : '✓ VOUCHER VALID'}
                </span>
                <p className="mt-2 text-sm font-bold text-white">{validatedVoucher.business}</p>
                <p className="text-xs text-slate-300">{validatedVoucher.dealTitle}</p>
                <p className="text-sm font-black text-emerald-300">{validatedVoucher.discount}</p>
                <p className="text-[11px] text-slate-300 font-mono">Code: {validatedVoucher.code}</p>
                {!redeemSuccess && (
                  <button
                    type="button"
                    disabled={isRedeemingVoucher}
                    onClick={() => void handleRedeemValidatedVoucher()}
                    className="mt-3 w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-60"
                  >
                    {isRedeemingVoucher ? 'Redeeming...' : 'Mark as Redeemed'}
                  </button>
                )}
              </div>
            )}

            {redeemSuccess && (
              <button
                type="button"
                onClick={() => {
                  scanInProgressRef.current = false;
                  setValidatedVoucher(null);
                  setRedeemSuccess(false);
                  setRedemptionError('');
                  setVoucherCode('');
                  setScannerSession((session) => session + 1);
                }}
                className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500"
              >
                Scan Next Voucher
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const scanner = scannerRef.current;
                scannerRef.current = null;
                if (scanner) {
                  void scanner.clear().catch((error: unknown) => {
                    console.error('Unable to close the voucher scanner:', getErrorMessage(error));
                  });
                }
                setIsScannerOpen(false);
              }}
              className="w-full py-2.5 bg-slate-800 text-slate-300 hover:text-white rounded-xl text-xs font-medium"
            >
              Close Camera
            </button>
          </div>
        </div>
      )}

      {/* Post / Edit Deal Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="bg-[#0e1626] border border-slate-800 rounded-2xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-800 p-5 sm:p-6 bg-[#0e1626]">
              <h2 className="text-sm sm:text-base font-bold text-white">
                {editingDealId ? 'Update Promotion' : 'Publish New Store Promotion'}
              </h2>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-white text-xl leading-none"
              >
                ✕
              </button>
            </div>

            {/* Form with Scrollable Body and Sticky Footer */}
            <form onSubmit={handleSaveDeal} className="flex flex-col flex-1 overflow-hidden">
              <div className="overflow-y-auto p-5 sm:p-6 space-y-3 sm:space-y-4 text-xs flex-1">
                <div>
                  <label className="block text-slate-400 mb-1">Deal Headline *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Flat 30% Off Men Cotton Shirts"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Store / Brand Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Classic Men Trends"
                      value={formData.business}
                      onChange={(e) => setFormData({ ...formData, business: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Discount Tag (Auto/Custom)</label>
                    <input
                      type="text"
                      placeholder="e.g. 30% OFF"
                      value={formData.discount}
                      onChange={(e) => setFormData({ ...formData, discount: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                {/* Operating Hours */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Opening Time (24h)</label>
                    <input
                      type="time"
                      value={formData.opening_time}
                      onChange={(e) => setFormData({ ...formData, opening_time: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Closing Time (24h)</label>
                    <input
                      type="time"
                      value={formData.closing_time}
                      onChange={(e) => setFormData({ ...formData, closing_time: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Store Brand Logo (Optional, Max 2MB)</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleImageUpload(file, 'logo');
                    }}
                    className="w-full text-xs text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-700 file:text-white hover:file:bg-slate-600 cursor-pointer bg-[#080d16] border border-slate-800 rounded-lg p-1.5"
                  />
                  {logoUploading && <p className="text-xs text-blue-400 mt-1">Uploading logo...</p>}
                  {formData.logo_url && !logoUploading && <p className="text-xs text-emerald-400 mt-1">✓ Logo linked</p>}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Original Price (₹)</label>
                    <input
                      type="number"
                      placeholder="e.g. 1999"
                      value={formData.original_price}
                      onChange={(e) => handlePriceChange('original_price', e.target.value)}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Offer Price (₹)</label>
                    <input
                      type="number"
                      placeholder="e.g. 1399"
                      value={formData.deal_price}
                      onChange={(e) => handlePriceChange('deal_price', e.target.value)}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Category</label>
                    <select
                      value={formData.category}
                      onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    >
                      {CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Area / Location</label>
                    <select
                      value={formData.location}
                      onChange={(e) => handleLocationChange(e.target.value)}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    >
                      {LOCATIONS.map((loc) => (
                        <option key={loc.name} value={loc.name}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-400 mb-2">Shop Location Selector *</label>
                  <div role="group" aria-label="Choose how to set shop location" className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-slate-800 bg-[#080d16] p-1">
                    {([
                      ['link', 'Paste Maps Link'],
                      ['fine_tune', 'Fine-tune Pin'],
                      ['device_gps', 'Device GPS'],
                    ] as const).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={locationMode === mode}
                        onClick={() => setLocationMode(mode)}
                        className={`rounded-lg px-2 py-2 text-[10px] font-bold transition sm:text-xs ${
                          locationMode === mode
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {locationMode === 'link' && (
                    <div>
                      <label htmlFor="shop-maps-link" className="mb-1 block text-xs text-slate-400">
                        Paste Google Maps link (recommended)
                      </label>
                      <input
                        id="shop-maps-link"
                        type="url"
                        placeholder="https://maps.app.goo.gl/... or Google Maps share link"
                        value={formData.google_maps_url || ''}
                        onChange={(event) => handleMapsLocationChange(event.target.value)}
                        onBlur={() => void handleMapsLocationBlur()}
                        className="w-full rounded-lg border border-slate-800 bg-[#080d16] p-2.5 text-white focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  )}

                  {locationMode === 'fine_tune' && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        {(['lat', 'lng'] as const).map((axis) => (
                          <label key={axis} className="text-[10px] font-semibold uppercase text-slate-500">
                            {axis === 'lat' ? 'Latitude' : 'Longitude'}
                            <div className="mt-1 flex items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Decrease ${axis}`}
                                disabled={typeof formData[axis] !== 'number'}
                                onClick={() => adjustShopPin(axis, -0.00001)}
                                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                step="0.000001"
                                placeholder={axis === 'lat' ? '8.8...' : '78.1...'}
                                value={formData[axis] ?? ''}
                                onChange={(event) => {
                                  const rawValue = event.target.value;
                                  const value = rawValue.trim() === '' ? undefined : Number(rawValue);
                                  if (value === undefined || Number.isFinite(value)) {
                                    setFormData((previous) => {
                                      const lat = axis === 'lat' ? value : previous.lat;
                                      const lng = axis === 'lng' ? value : previous.lng;
                                      return {
                                        ...previous,
                                        [axis]: value,
                                        google_maps_url:
                                          typeof lat === 'number' && typeof lng === 'number'
                                            ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
                                            : '',
                                      };
                                    });
                                    setLocationCoordinatesLocked(value !== undefined);
                                  }
                                }}
                                className="min-w-0 w-full rounded-lg border border-slate-800 bg-[#080d16] px-2 py-2 text-xs text-white"
                              />
                              <button
                                type="button"
                                aria-label={`Increase ${axis}`}
                                disabled={typeof formData[axis] !== 'number'}
                                onClick={() => adjustShopPin(axis, 0.00001)}
                                className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-slate-300 hover:bg-slate-800 disabled:opacity-40"
                              >
                                +
                              </button>
                            </div>
                          </label>
                        ))}
                      </div>
                      {typeof formData.lat === 'number' && typeof formData.lng === 'number' ? (
                        <>
                          <iframe
                            title="Fine-tune shop location map"
                            src={`https://www.google.com/maps?q=${formData.lat},${formData.lng}&z=19&output=embed`}
                            loading="lazy"
                            referrerPolicy="no-referrer-when-downgrade"
                            className="h-52 w-full rounded-xl border border-slate-700 bg-slate-900"
                          />
                          <p className="text-[10px] text-slate-400">
                            Use ± buttons for 1.1 m adjustments; confirm the marker is on your shop.
                          </p>
                        </>
                      ) : (
                        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                          Enter both coordinates or paste a Maps link to preview the pin on the map.
                        </p>
                      )}
                    </div>
                  )}

                  {locationMode === 'device_gps' && (
                    <div className="space-y-2">
                      <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200">
                        ⚠️ Only click this if you are currently standing inside your shop.
                      </p>
                      <button
                        type="button"
                        onClick={handleDetectShopLocation}
                        disabled={isDetectingLocation}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-600/20 px-3 py-2.5 text-xs font-bold text-blue-300 transition hover:bg-blue-600/30 disabled:cursor-wait disabled:opacity-60"
                      >
                        {isDetectingLocation ? '📍 Detecting shop location...' : '📍 Use Current Device GPS'}
                      </button>
                      {gpsAccuracy !== null && (
                        <p className="inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
                          GPS accuracy radius: ±{Math.round(gpsAccuracy)} m
                        </p>
                      )}
                      {typeof formData.lat === 'number' && typeof formData.lng === 'number' && (
                        <iframe
                          title="Current shop GPS location preview"
                          src={`https://www.google.com/maps?q=${formData.lat},${formData.lng}&z=19&output=embed`}
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                          className="h-52 w-full rounded-xl border border-slate-700 bg-slate-900"
                        />
                      )}
                    </div>
                  )}

                  {locationCoordinatesLocked &&
                    typeof formData.lat === 'number' &&
                    typeof formData.lng === 'number' && (
                      <p className="mt-2 inline-flex rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-400">
                        ✓ Shop pin: {formData.lat.toFixed(6)}, {formData.lng.toFixed(6)}
                      </p>
                    )}
                  {locationError && (
                    <p role="alert" className="mt-1.5 text-xs text-rose-400">{locationError}</p>
                  )}
                </div>

                <div>
                  <label htmlFor="store-landmark" className="mb-1 block text-slate-400">
                    Nearby Landmark (optional)
                  </label>
                  <input
                    id="store-landmark"
                    type="text"
                    maxLength={160}
                    placeholder="e.g. Opposite Bus Stand, 1st Floor"
                    value={formData.landmark || ''}
                    onChange={(event) =>
                      setFormData((previous) => ({ ...previous, landmark: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-800 bg-[#080d16] p-2.5 text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="deal-terms" className="mb-1 block text-slate-400">
                    Offer Terms (optional)
                  </label>
                  <input
                    id="deal-terms"
                    type="text"
                    maxLength={200}
                    placeholder="e.g. Valid on in-store purchases"
                    value={formData.terms || ''}
                    onChange={(event) =>
                      setFormData((previous) => ({ ...previous, terms: event.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-800 bg-[#080d16] p-2.5 text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="deal-counter-pin" className="mb-1 block text-slate-400">
                    4-Digit Counter PIN
                  </label>
                  <input
                    id="deal-counter-pin"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    required
                    value={formData.counter_pin || ''}
                    onChange={(event) =>
                      setFormData((previous) => ({
                        ...previous,
                        counter_pin: event.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    className="w-full rounded-lg border border-emerald-500/40 bg-[#080d16] p-2.5 font-mono text-lg font-black tracking-[0.3em] text-emerald-300 focus:border-emerald-400 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Enter this PIN at the billing counter to verify voucher redemptions.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">WhatsApp Contact (10 Digits)</label>
                    <input
                      type="tel"
                      placeholder="e.g. 9876543210"
                      value={formData.phone}
                      onBlur={handlePhoneBlur}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-400 mb-1">Offer Expiry Date</label>
                    <input
                      type="date"
                      value={formData.expires_at}
                      onChange={(e) => setFormData({ ...formData, expires_at: e.target.value })}
                      className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>

                <label className="flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/5 p-3">
                  <input
                    type="checkbox"
                    checked={Boolean(formData.is_demo)}
                    onChange={(event) =>
                      setFormData({ ...formData, is_demo: event.target.checked })
                    }
                    className="mt-0.5 h-4 w-4 accent-amber-500"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-amber-100">
                      Always Active (Demo Mode)
                    </span>
                    <span className="mt-0.5 block text-xs text-slate-400">
                      Keeps this promotion active after its expiry date and rolls the countdown every 24 hours.
                    </span>
                  </span>
                </label>

                <div>
                  <label className="block text-slate-400 mb-1">Physical Store Street Address</label>
                  <input
                    type="text"
                    placeholder="e.g. 42, Main Bazaar Road"
                    value={formData.store_address}
                    onChange={(e) => setFormData({ ...formData, store_address: e.target.value })}
                    className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Image URL</label>
                  <input
                    type="url"
                    inputMode="url"
                    placeholder="https://example.com/promotion-image.jpg"
                    value={formData.image_url || ''}
                    onChange={(event) =>
                      setFormData({ ...formData, image_url: event.target.value })
                    }
                    className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Deal Image (Max 2MB)</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleImageUpload(file, 'deal');
                    }}
                    className="w-full text-xs text-slate-400 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-600 file:text-white hover:file:bg-blue-700 cursor-pointer bg-[#080d16] border border-slate-800 rounded-lg p-1.5"
                  />
                  {uploading && <p className="text-xs text-blue-400 mt-1">Uploading deal photo...</p>}
                  {formData.image && !uploading && <p className="text-xs text-emerald-400 mt-1">✓ Deal photo ready</p>}
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Offer Description & Conditions</label>
                  <textarea
                    rows={2}
                    placeholder="Terms, sizing, validity details..."
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    className="w-full bg-[#080d16] border border-slate-800 rounded-lg p-2.5 text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Fixed Sticky Action Footer */}
              <div className="border-t border-slate-800 bg-[#0a101d] px-5 sm:px-6 py-3.5 flex items-center justify-end gap-2.5 flex-shrink-0">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 bg-slate-800 text-slate-300 rounded-lg hover:bg-slate-700 text-xs font-medium transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || logoUploading || submitting}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold rounded-lg shadow-lg shadow-blue-500/20 text-xs transition"
                >
                  {submitting ? 'Saving...' : editingDealId ? 'Update Promotion' : 'Publish Offer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Official Counter Stand Print Modal */}
      {qrDeal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
          <div className="bg-[#0e1626] border border-slate-800 rounded-2xl max-w-sm w-full p-5 sm:p-6 shadow-2xl text-center space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-[11px] sm:text-xs font-semibold text-blue-400 uppercase tracking-wider">
                Official Counter Stand
              </span>
              <button onClick={() => setQrDeal(null)} className="text-slate-400 hover:text-white text-lg">
                ✕
              </button>
            </div>

            <div className="bg-white p-5 sm:p-6 rounded-2xl text-slate-900 space-y-3 shadow-inner">
              <div className="flex flex-col items-center gap-2">
                {qrDeal.logo_url && (
                  <img
                    src={qrDeal.logo_url}
                    alt={qrDeal.business}
                    className="w-12 sm:w-14 h-12 sm:h-14 rounded-full object-cover border-2 border-slate-200 shadow-sm"
                  />
                )}
                <div className="text-xs font-black uppercase tracking-wider text-blue-700">
                  {qrDeal.business}
                </div>
              </div>

              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug">
                {qrDeal.title}
              </h3>

              <div className="inline-block bg-rose-50 text-rose-600 border border-rose-200 font-black text-xs sm:text-sm px-3.5 py-1 rounded-full">
                {qrDeal.discount}
              </div>

              <div className="p-3 bg-slate-50 border-2 border-dashed border-slate-300 rounded-xl inline-block mt-1">
                <QRCode
                  value={`https://wa.me/${qrDeal.phone?.replace(/[^0-9]/g, '') || ''}?text=${encodeURIComponent(
                    `Hi! I scanned the QR counter stand at ${qrDeal.business} for "${qrDeal.title}".`
                  )}`}
                  size={140}
                />
              </div>

              <p className="text-[10px] sm:text-[11px] font-medium text-slate-500">
                Point camera to chat & claim directly on WhatsApp
              </p>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2 bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs rounded-xl shadow-lg transition"
              >
                🖨️ Print Stand
              </button>
              <button
                onClick={() => setQrDeal(null)}
                className="px-4 py-2 bg-slate-800 text-slate-300 hover:bg-slate-700 text-xs rounded-xl transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}