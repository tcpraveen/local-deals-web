import { notFound } from 'next/navigation';
import ShopfrontExperience from './ShopfrontExperience';
import { getPublicStoreDeals, getPublicStoreReviews } from '@/lib/publicDeals';
import { slugifyStoreName } from '@/lib/deals';

type ShopPageProps = {
  params: Promise<{ slug: string }>;
};

export default async function ShopPage({ params }: ShopPageProps) {
  const { slug } = await params;
  const deals = await getPublicStoreDeals();
  const storeDeals = deals.filter((deal) => slugifyStoreName(deal.storeName || deal.business) === slug);
  if (!storeDeals.length) notFound();

  const reviews = await getPublicStoreReviews(storeDeals[0].storeName || storeDeals[0].business);
  return <ShopfrontExperience deals={storeDeals} reviews={reviews} />;
}
