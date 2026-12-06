'use client';

import { FormEvent, useMemo, useRef, useState } from 'react';
import { Deal } from '@/lib/deals';
import { isStoreOpen } from '@/lib/storeHours';
import { isSupabaseConfigured, supabase } from '@/lib/supabaseClient';
import BrandLogo from './BrandLogo';

interface AIAssistantProps {
  coords: { lat: number; lng: number } | null;
  deals: Deal[];
  language: 'en' | 'ta';
  onSelectDeal: (dealId: string) => void;
}

interface ChatMessage {
  id: number;
  role: 'assistant' | 'user';
  text: string;
  recommendations?: Deal[];
}

type AssistantForm = 'review' | 'feedback' | null;
type FeedbackCategory = 'Bug' | 'Feature Request' | 'UI/Experience';

const REVIEW_TAGS = ['Great Price', 'Good Service', 'Stock Issue'];
const FEEDBACK_CATEGORIES: FeedbackCategory[] = ['Bug', 'Feature Request', 'UI/Experience'];
const CATEGORY_KEYWORDS: Record<string, string[]> = {
  electronics: ['electronics', 'electronic', 'appliance', 'inverter', 'மின்னணு', 'மின்சாதன'],
  food: ['food', 'dining', 'restaurant', 'cafe', 'உணவு', 'உணவகம்'],
  fashion: ['fashion', 'textile', 'clothing', 'apparel', 'ஆடை', 'ஜவுளி'],
  grocery: ['grocery', 'groceries', 'supermarket', 'provision', 'மளிகை'],
};

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

function parsePrice(value: Deal['deal_price']): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const parsed = Number(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function discountPercent(deal: Deal): number {
  const badgePercent = `${deal.discountBadge || deal.discount}`.match(/(\d+(?:\.\d+)?)\s*%/);
  if (badgePercent) return Number(badgePercent[1]);
  const originalPrice = Number(deal.original_price ?? deal.originalPrice);
  const price = parsePrice(deal.deal_price ?? deal.discountPrice ?? deal.price);
  return Number.isFinite(originalPrice) && originalPrice > 0 && price !== null
    ? ((originalPrice - price) / originalPrice) * 100
    : 0;
}

function distanceKm(
  first: { lat: number; lng: number },
  second: { lat: number; lng: number }
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(second.lat - first.lat);
  const longitudeDelta = radians(second.lng - first.lng);
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.lat)) *
      Math.cos(radians(second.lat)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function rankDeals(deals: Deal[]): Deal[] {
  return [...deals].sort(
    (first, second) =>
      (second.rating ?? 0) - (first.rating ?? 0) ||
      discountPercent(second) - discountPercent(first)
  );
}

function describeDeal(deal: Deal): string {
  const location = deal.area || deal.location;
  const price = parsePrice(deal.deal_price ?? deal.discountPrice ?? deal.price);
  const priceText = price !== null ? ` · ₹${price}` : '';
  const ratingText = typeof deal.rating === 'number' ? ` · ★ ${deal.rating.toFixed(1)}` : '';
  return `${deal.storeName || deal.business}${location ? `, ${location}` : ''} — ${deal.title} · ${deal.discountBadge || deal.discount}${priceText}${ratingText}`;
}

function buildDealReply(
  question: string,
  deals: Deal[],
  coords: AIAssistantProps['coords']
): { text: string; recommendations: Deal[] } {
  const normalizedQuestion = question.toLocaleLowerCase();
  const isTamil = /[\u0B80-\u0BFF]/.test(question);
  const asksOpen = /open|hours|right now|இப்போது|திறந்திரு|திறந்த|திறக்க/.test(normalizedQuestion);
  const asksNearby = /near|nearby|closest|distance|அருகில்|அருகாமை/.test(normalizedQuestion);
  const asksBudget = /under|below|less than|within|கீழ்|க்குள்|வரை/.test(normalizedQuestion);
  const amountMatch =
    normalizedQuestion.match(/(?:₹|rs\.?\s*)([\d,]+)/) ||
    normalizedQuestion.match(/([\d,]+)\s*(?:rupees|ரூபாய்)/);
  const maxPrice = amountMatch && asksBudget ? Number(amountMatch[1].replace(/,/g, '')) : null;

  const areaNames = new Map<string, string>();
  deals.forEach((deal) => {
    const area = deal.area || deal.location;
    if (area) areaNames.set(area.toLocaleLowerCase(), area);
  });
  const matchedArea = [...areaNames.entries()].find(([area]) => normalizedQuestion.includes(area));
  const asksAuthoor = /authoor|ஆத்தூர்/.test(normalizedQuestion);
  const asksThoothukudi = /thoothukudi|தூத்துக்குடி/.test(normalizedQuestion);

  const requestedCategory = Object.entries(CATEGORY_KEYWORDS).find(([, keywords]) =>
    keywords.some((keyword) => normalizedQuestion.includes(keyword))
  );
  const bestDeals = /best|top|today|deal|சிறந்த|சலுகை|பிரபல/.test(normalizedQuestion);
  const openStores = deals.filter((deal) =>
    typeof deal.isOpen === 'boolean'
      ? deal.isOpen
      : typeof deal.opening_time === 'string' &&
          typeof deal.closing_time === 'string' &&
          isStoreOpen(deal.opening_time, deal.closing_time)
  );

  let matches = deals.filter((deal) => {
    const searchable = [deal.category, deal.title, deal.business]
      .filter(Boolean)
      .join(' ')
      .toLocaleLowerCase();
    const area = (deal.area || deal.location || '').toLocaleLowerCase();
    const matchesArea =
      (!matchedArea || area === matchedArea[0]) &&
      (!asksAuthoor || /authoor|ஆத்தூர்/.test(area)) &&
      (!asksThoothukudi || /thoothukudi|தூத்துக்குடி/.test(area));
    const matchesCategory =
      !requestedCategory ||
      requestedCategory[1].some((keyword) => searchable.includes(keyword));
    const price = parsePrice(deal.deal_price ?? deal.discountPrice ?? deal.price);
    const matchesBudget = maxPrice === null || (price !== null && price <= maxPrice);
    return matchesArea && matchesCategory && matchesBudget;
  });

  if (asksOpen) {
    const openNames = new Set(openStores.map((deal) => deal.business));
    matches = matches.filter((deal) => openNames.has(deal.business));
  }

  const rankedMatches =
    asksNearby && coords
      ? [...matches].sort((first, second) => {
          const firstDistance =
            typeof first.lat === 'number' && typeof first.lng === 'number'
              ? distanceKm(coords, { lat: first.lat, lng: first.lng })
              : Number.POSITIVE_INFINITY;
          const secondDistance =
            typeof second.lat === 'number' && typeof second.lng === 'number'
              ? distanceKm(coords, { lat: second.lat, lng: second.lng })
              : Number.POSITIVE_INFINITY;
          return firstDistance - secondDistance;
        })
      : rankDeals(matches);
  const recommendations = rankedMatches.slice(0, bestDeals || asksOpen ? 3 : 5);
  if (asksNearby && !coords && recommendations.length > 0) {
    return {
      text: isTamil
        ? 'அருகிலுள்ள சலுகைகளை வரிசைப்படுத்த உங்கள் இருப்பிடத்தை இயக்கவும். இதற்கிடையில், செயலில் உள்ள சலுகைகள்:'
        : 'Allow location access to sort nearby deals by distance. Meanwhile, here are active offers:',
      recommendations,
    };
  }
  if (recommendations.length === 0) {
    return {
      text: isTamil
        ? 'இந்தத் தேடலுக்கு தற்போது செயலில் உள்ள சலுகைகள் எதுவும் இல்லை. வேறு பகுதி அல்லது விலை வரம்பை முயற்சிக்கவும்.'
        : 'I couldn’t find an active deal matching that. Try another area, category, or price limit.',
      recommendations: [],
    };
  }

  let intro: string;
  if (asksOpen) {
    intro = isTamil ? 'இப்போது திறந்திருக்கும் கடைகள்:' : 'These shops are open right now:';
  } else if (maxPrice !== null) {
    intro = isTamil
      ? `₹${maxPrice} அல்லது அதற்குக் குறைவான சலுகைகள்:`
      : `Deals under ₹${maxPrice}:`;
  } else if (asksNearby) {
    intro = isTamil ? 'உங்களுக்கு அருகிலுள்ள சலுகைகள்:' : 'Closest active deals to you:';
  } else if (requestedCategory || matchedArea || asksAuthoor || asksThoothukudi) {
    intro = isTamil ? 'உங்கள் தேடலுக்குப் பொருந்தும் சலுகைகள்:' : 'Deals matching your search:';
  } else if (bestDeals) {
    intro = isTamil ? 'இன்றைய சிறந்த சலுகைகள்:' : 'Top active deals today:';
  } else {
    intro = isTamil
      ? 'கடை, பகுதி, வகை அல்லது விலை வரம்பைக் கேளுங்கள். இதோ சிறந்த செயலில் உள்ள சலுகைகள்:'
      : 'Ask about a shop, area, category, or budget. Here are the top active deals:';
  }

  return { text: `${intro}\n${recommendations.map(describeDeal).join('\n')}`, recommendations };
}

export default function AIAssistant({
  coords,
  deals,
  language,
  onSelectDeal,
}: AIAssistantProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 0,
      role: 'assistant',
      text: 'Vanakkam! Ask about live deals in English or தமிழ், store hours, or how to claim a voucher.',
    },
  ]);
  const [activeForm, setActiveForm] = useState<AssistantForm>(null);
  const [selectedStore, setSelectedStore] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewTags, setReviewTags] = useState<string[]>([]);
  const [reviewComment, setReviewComment] = useState('');
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackCategory>('UI/Experience');
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');
  const nextMessageId = useRef(1);

  const stores = useMemo(() => {
    const uniqueStores = new Map<string, string>();
    deals.forEach((deal) => {
      const name = deal.storeName || deal.business;
      if (name) uniqueStores.set(name.trim().toLocaleLowerCase(), name.trim());
    });
    return [...uniqueStores.values()];
  }, [deals]);

  const addAssistantMessage = (text: string, recommendations?: Deal[]) => {
    setMessages((previous) => [
      ...previous,
      {
        id: nextMessageId.current++,
        role: 'assistant',
        text,
        recommendations,
      },
    ]);
  };

  const askQuestion = (question: string) => {
    const normalized = question.toLocaleLowerCase();
    const isReviewRequest = /review|rating|rate a shop|rate|மதிப்பீடு|விமர்சனம்/.test(normalized);
    const isFeedbackRequest = /website feedback|site feedback|feedback|bug|பின்னூட்டம்|கருத்து/.test(normalized);
    const userMessage: ChatMessage = {
      id: nextMessageId.current++,
      role: 'user',
      text: question,
    };
    setMessages((previous) => [...previous, userMessage]);
    setInput('');
    setFormError('');
    setFormNotice('');

    if (isReviewRequest) {
      setActiveForm('review');
      addAssistantMessage('Choose a shop and share a quick review.');
      return;
    }
    if (isFeedbackRequest) {
      setActiveForm('feedback');
      addAssistantMessage('Tell us how the website is working for you.');
      return;
    }
    if (/claim|voucher|redeem|வவுச்சர்/.test(normalized)) {
      addAssistantMessage(
        'Tap Claim Voucher on an offer card to generate your LDH code. You can show it in-store or message the merchant on WhatsApp.'
      );
      return;
    }

    const reply = buildDealReply(question, deals, coords);
    addAssistantMessage(reply.text, reply.recommendations);
  };

  const sendMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const question = input.trim();
    if (question) askQuestion(question);
  };

  const startReview = () => {
    setActiveForm('review');
    setFormError('');
    setFormNotice('');
    addAssistantMessage('Choose a shop and share a quick review.');
  };

  const startFeedback = () => {
    setActiveForm('feedback');
    setFormError('');
    setFormNotice('');
    addAssistantMessage('Tell us how the website is working for you.');
  };

  const submitReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedStore && stores.length === 0) {
      setFormError('There are no active shops to review right now.');
      return;
    }
    if (!isSupabaseConfigured) {
      setFormError('Reviews cannot be saved because the feedback service is not configured.');
      return;
    }

    const storeName = selectedStore || stores[0];
    setSaving(true);
    setFormError('');
    setFormNotice('');
    try {
      const { error } = await supabase.from('reviews').insert({
        store_name: storeName,
        rating: reviewRating,
        tags: reviewTags,
        comment: reviewComment.trim() || null,
        sentiment: reviewRating >= 4 ? 'positive' : reviewRating === 3 ? 'neutral' : 'negative',
      });
      if (error) throw error;

      setFormNotice('Thank you! Your review has been saved.');
      setReviewComment('');
      setReviewTags([]);
      addAssistantMessage(`Thank you for reviewing ${storeName}. Your ${reviewRating}-star review is saved.`);
      setActiveForm(null);
    } catch (error: unknown) {
      console.error('Unable to save customer review:', getErrorMessage(error));
      setFormError(`Unable to save your review: ${getErrorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const submitFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!feedbackMessage.trim()) {
      setFormError('Please add a message before submitting feedback.');
      return;
    }
    if (!isSupabaseConfigured) {
      setFormError('Feedback cannot be saved because the feedback service is not configured.');
      return;
    }

    setSaving(true);
    setFormError('');
    setFormNotice('');
    try {
      const { error } = await supabase.from('feedback').insert({
        category: feedbackCategory,
        rating: feedbackRating,
        message: feedbackMessage.trim(),
        language: language === 'ta' ? 'TA' : 'EN',
      });
      if (error) throw error;

      setFormNotice('Thank you! Your website feedback has been saved.');
      setFeedbackMessage('');
      addAssistantMessage('Thank you for helping us improve Local Deals Hub.');
      setActiveForm(null);
    } catch (error: unknown) {
      console.error('Unable to save website feedback:', getErrorMessage(error));
      setFormError(`Unable to save your feedback: ${getErrorMessage(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const selectRecommendation = (deal: Deal) => {
    setIsOpen(false);
    onSelectDeal(String(deal.id));
  };

  const renderStars = (
    value: number,
    selectedValue: number,
    onSelect: (rating: number) => void,
    label: string
  ) => (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onSelect(star)}
          aria-label={`${star} star${star === 1 ? '' : 's'}`}
          aria-pressed={selectedValue === star}
          className={`min-h-9 min-w-9 text-xl ${star <= value ? 'text-amber-300' : 'text-slate-600'}`}
        >
          ★
        </button>
      ))}
    </div>
  );

  return (
    <>
      {isOpen && (
        <section
          aria-label="Local Deals AI Assistant"
          className="fixed inset-x-3 bottom-20 top-16 z-50 flex min-w-0 flex-col overflow-hidden rounded-3xl border border-blue-500/40 bg-[#0d162a]/[0.98] shadow-2xl backdrop-blur-xl sm:inset-auto sm:bottom-24 sm:right-6 sm:h-[min(680px,calc(100dvh-8rem))] sm:w-[min(24rem,calc(100vw-2rem))]"
        >
          <header className="flex shrink-0 items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-3">
              <BrandLogo size={36} />
              <div>
                <h2 className="text-sm font-bold text-white">AI Assistant</h2>
                <p className="text-[11px] text-slate-400">Live Local Deals · EN / தமிழ்</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close AI Assistant"
              className="rounded-lg px-2.5 py-1.5 text-lg leading-none text-slate-400 transition hover:bg-slate-800 hover:text-white"
            >
              ✕
            </button>
          </header>

          <div aria-live="polite" className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-4">
            <div className="flex flex-wrap gap-1.5" aria-label="Assistant starters">
              <button
                type="button"
                onClick={() => askQuestion('🔥 Best Deals Today')}
                className="rounded-full border border-blue-500/30 bg-blue-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-blue-200 hover:bg-blue-500/20 sm:text-[11px]"
              >
                🔥 Best Deals Today
              </button>
              <button
                type="button"
                onClick={startReview}
                className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20 sm:text-[11px]"
              >
                ⭐ Rate a Shop
              </button>
              <button
                type="button"
                onClick={startFeedback}
                className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20 sm:text-[11px]"
              >
                💬 Website Feedback
              </button>
            </div>

            {messages.map((message) => (
              <div
                key={message.id}
                className={`max-w-[96%] whitespace-pre-line rounded-2xl px-3 py-2.5 text-xs leading-relaxed ${
                  message.role === 'user'
                    ? 'ml-auto bg-blue-600 text-white'
                    : 'mr-auto border border-slate-700 bg-slate-800/80 text-slate-200'
                }`}
              >
                <p>{message.text}</p>
                {message.recommendations && message.recommendations.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {message.recommendations.map((deal) => (
                      <button
                        key={deal.id}
                        type="button"
                        onClick={() => selectRecommendation(deal)}
                        className="block w-full rounded-xl border border-blue-400/30 bg-slate-950/70 px-2.5 py-2 text-left text-[11px] leading-snug text-blue-100 transition hover:border-blue-300 hover:bg-blue-950/60"
                      >
                        <span className="block font-bold">{deal.storeName || deal.business}</span>
                        <span className="mt-0.5 block text-slate-300">{deal.title}</span>
                        <span className="mt-1 block text-emerald-300">
                          {deal.discountBadge || deal.discount}
                          {parsePrice(deal.deal_price ?? deal.discountPrice ?? deal.price) !== null
                            ? ` · ₹${parsePrice(deal.deal_price ?? deal.discountPrice ?? deal.price)}`
                            : ''}
                          {deal.area || deal.location ? ` · ${deal.area || deal.location}` : ''}
                          {typeof deal.rating === 'number' ? ` · ★ ${deal.rating.toFixed(1)}` : ''}
                        </span>
                        <span className="mt-1 block text-[10px] font-bold text-blue-300">View deal →</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {activeForm === 'review' && (
              <form
                onSubmit={(event) => void submitReview(event)}
                className="space-y-3 rounded-2xl border border-amber-500/30 bg-slate-900/90 p-3"
              >
                <h3 className="text-xs font-bold text-white">Review a shop</h3>
                <label className="block text-[11px] text-slate-300">
                  Select Store
                  <select
                    value={selectedStore || stores[0] || ''}
                    onChange={(event) => setSelectedStore(event.target.value)}
                    required
                    disabled={stores.length === 0}
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    {stores.length === 0 && <option value="">No active shops</option>}
                    {stores.map((store) => <option key={store} value={store}>{store}</option>)}
                  </select>
                </label>
                <div>
                  <span className="block text-[11px] text-slate-300">Rating</span>
                  {renderStars(reviewRating, reviewRating, setReviewRating, 'Shop rating')}
                </div>
                <fieldset>
                  <legend className="text-[11px] text-slate-300">Quick tags</legend>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {REVIEW_TAGS.map((tag) => {
                      const selected = reviewTags.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setReviewTags((current) =>
                            selected ? current.filter((value) => value !== tag) : [...current, tag]
                          )}
                          className={`rounded-full border px-2.5 py-1 text-[10px] ${
                            selected
                              ? 'border-amber-400/50 bg-amber-400/15 text-amber-200'
                              : 'border-slate-700 text-slate-300'
                          }`}
                        >
                          {tag}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
                <label className="block text-[11px] text-slate-300">
                  Optional comment
                  <textarea
                    value={reviewComment}
                    onChange={(event) => setReviewComment(event.target.value)}
                    maxLength={1000}
                    rows={2}
                    className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  />
                </label>
                {formError && <p role="alert" className="break-words text-[11px] text-rose-300">{formError}</p>}
                <button
                  type="submit"
                  disabled={saving || stores.length === 0}
                  className="w-full rounded-lg bg-amber-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                >
                  {saving ? 'Saving review…' : 'Submit Review'}
                </button>
              </form>
            )}

            {activeForm === 'feedback' && (
              <form
                onSubmit={(event) => void submitFeedback(event)}
                className="space-y-3 rounded-2xl border border-emerald-500/30 bg-slate-900/90 p-3"
              >
                <h3 className="text-xs font-bold text-white">Website feedback</h3>
                <label className="block text-[11px] text-slate-300">
                  Category
                  <select
                    value={feedbackCategory}
                    onChange={(event) => setFeedbackCategory(event.target.value as FeedbackCategory)}
                    className="mt-1 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  >
                    {FEEDBACK_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <div>
                  <span className="block text-[11px] text-slate-300">Rating</span>
                  {renderStars(feedbackRating, feedbackRating, setFeedbackRating, 'Website rating')}
                </div>
                <label className="block text-[11px] text-slate-300">
                  Message
                  <textarea
                    value={feedbackMessage}
                    onChange={(event) => setFeedbackMessage(event.target.value)}
                    required
                    maxLength={2000}
                    rows={3}
                    className="mt-1 w-full resize-y rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                  />
                </label>
                {formError && <p role="alert" className="break-words text-[11px] text-rose-300">{formError}</p>}
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 disabled:opacity-50"
                >
                  {saving ? 'Saving feedback…' : 'Submit Feedback'}
                </button>
              </form>
            )}
            {formNotice && <p role="status" className="text-[11px] text-emerald-300">{formNotice}</p>}
          </div>

          <form onSubmit={sendMessage} className="flex shrink-0 gap-2 border-t border-slate-800 p-3">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              aria-label="Ask the Local Deals AI Assistant"
              placeholder="Ask in English or தமிழ்…"
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950/80 px-3 py-2.5 text-xs text-white outline-none placeholder:text-slate-500 focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={!input.trim()}
              className="shrink-0 rounded-xl bg-blue-600 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          </form>
        </section>
      )}
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-label={isOpen ? 'Close AI Assistant' : 'Open AI Assistant'}
        aria-expanded={isOpen}
        className="fixed bottom-24 right-4 z-50 flex items-center gap-2 rounded-full border border-blue-300/30 bg-blue-600 px-4 py-3 text-xs font-bold text-white shadow-2xl shadow-blue-950/70 transition hover:bg-blue-500 active:scale-95 sm:bottom-6 sm:right-6"
      >
        <BrandLogo size={22} />
        <span>{isOpen ? 'Close Assistant' : 'AI Assistant'}</span>
      </button>
    </>
  );
}
