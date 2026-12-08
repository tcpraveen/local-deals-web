import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import DealDetailExperience from './DealDetailExperience';
import { getPublicDeal } from '@/lib/publicDeals';

type DealPageProps = {
  params: Promise<{ id: string }>;
};

export async function generateMetadata({ params }: DealPageProps): Promise<Metadata> {
  const { id } = await params;
  const deal = await getPublicDeal(id);
  if (!deal) return { title: 'Deal not found | Local Deals Hub' };

  const storeName = deal.storeName || deal.business;
  const image = `/deal/${encodeURIComponent(id)}/opengraph-image`;
  return {
    title: `${deal.title} at ${storeName} | Local Deals Hub`,
    description: `${deal.discountBadge || deal.discount} at ${storeName}, ${deal.area || deal.location || 'Thoothukudi'}. Explore local offers on Local Deals Hub.`,
    openGraph: {
      title: `${deal.title} at ${storeName}`,
      description: `${deal.discountBadge || deal.discount} • ₹${deal.deal_price ?? deal.discountPrice ?? ''}`,
      type: 'website',
      images: [{ url: image, width: 1200, height: 630, alt: `${storeName} deal` }],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${deal.title} at ${storeName}`,
      description: `${deal.discountBadge || deal.discount} on Local Deals Hub`,
      images: [image],
    },
  };
}

export default async function DealPage({ params }: DealPageProps) {
  const { id } = await params;
  const deal = await getPublicDeal(id);
  if (!deal) notFound();

  return <DealDetailExperience deal={deal} />;
}
