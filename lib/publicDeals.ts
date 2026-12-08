import { createClient } from '@supabase/supabase-js';
import { cache } from 'react';
import { Deal, isVerifiedActiveDeal, normalizeDeal, PUBLIC_DEAL_COLUMNS } from '@/lib/deals';

export type PublicStoreReview = {
  id: number | string;
  rating: number;
  sentiment: string | null;
  tags: string[] | null;
  comment: string | null;
  created_at: string | null;
};

const publicSupabase = (() => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey
    ? createClient(url, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : null;
})();

export const getPublicDeal = cache(async (id: string): Promise<Deal | null> => {
  if (!publicSupabase) return null;

  const { data, error } = await publicSupabase
    .from('deals')
    .select(PUBLIC_DEAL_COLUMNS)
    .eq('id', id)
    .eq('is_verified_merchant', true)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const deal = normalizeDeal(data as Record<string, unknown>);
  return isVerifiedActiveDeal(deal) ? deal : null;
});

export async function getPublicStoreDeals(): Promise<Deal[]> {
  if (!publicSupabase) return [];

  const { data, error } = await publicSupabase
    .from('deals')
    .select(PUBLIC_DEAL_COLUMNS)
    .eq('is_verified_merchant', true)
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (error) throw error;
  return (data ?? [])
    .map((record) => normalizeDeal(record as Record<string, unknown>))
    .filter(isVerifiedActiveDeal);
}

export async function getPublicStoreReviews(storeName: string): Promise<PublicStoreReview[]> {
  if (!publicSupabase) return [];

  const { data, error } = await publicSupabase
    .from('reviews')
    .select('id,store_name,rating,sentiment,tags,comment,created_at')
    .eq('store_name', storeName)
    .order('created_at', { ascending: false })
    .limit(20);

  if (error) throw error;
  return data ?? [];
}
