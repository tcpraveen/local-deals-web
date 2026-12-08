import { ImageResponse } from 'next/og';
import { getPublicDeal } from '@/lib/publicDeals';

export const alt = 'Local Deals Hub offer';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

type OpenGraphImageProps = {
  params: Promise<{ id: string }>;
};

export default async function OpenGraphImage({ params }: OpenGraphImageProps) {
  const { id } = await params;
  const deal = await getPublicDeal(id);
  const shopName = deal?.storeName || deal?.business || 'Local Deals Hub';
  const headline = deal?.title || 'Discover local deals';
  const discount = deal?.discountBadge || deal?.discount || 'Local offer';
  const price = deal?.deal_price ?? deal?.discountPrice;

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: '64px 76px',
          color: '#f8fafc',
          background: 'linear-gradient(135deg, #07111f 0%, #102b46 58%, #123a35 100%)',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', fontSize: 24, fontWeight: 700, color: '#93c5fd' }}>
          LOCAL DEALS HUB
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', fontSize: 26, fontWeight: 700, color: '#a7f3d0' }}>{shopName}</div>
          <div style={{ display: 'flex', maxWidth: 1020, fontSize: 58, lineHeight: 1.12, fontWeight: 800 }}>
            {headline}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 22, marginTop: 10 }}>
            <div style={{ display: 'flex', borderRadius: 16, padding: '12px 22px', background: '#34d399', color: '#052e24', fontSize: 28, fontWeight: 800 }}>
              {discount}
            </div>
            {price !== undefined && price !== null && (
              <div style={{ display: 'flex', fontSize: 34, fontWeight: 800 }}>₹{price}</div>
            )}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 22, color: '#cbd5e1' }}>
          Local Deals Hub • Thoothukudi &amp; Authoor
        </div>
      </div>
    ),
    size
  );
}
