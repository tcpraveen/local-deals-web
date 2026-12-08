'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import QRCode from 'react-qr-code';
import { Ticket, X } from 'lucide-react';
import { Deal } from '@/lib/deals';
import { supabase } from '@/lib/supabaseClient';
import CounterRedemption from './CounterRedemption';

const CLAIMED_VOUCHERS_STORAGE_KEY = 'ldh_claimed_vouchers';
const VOUCHERS_CHANGE_EVENT = 'ldh-vouchers-change';

interface ClaimedVoucher {
  dealId: string;
  code: string;
  dealTitle: string;
  shopName: string;
  discount: string;
}

interface DealVoucherActionsProps {
  deal: Deal;
  language: 'en' | 'ta';
  onClaimed?: (voucher: ClaimedVoucher) => void;
}

function isClaimedVoucher(value: unknown): value is ClaimedVoucher {
  return (
    typeof value === 'object' &&
    value !== null &&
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

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

function getSavedVoucherCode(dealId: string): string {
  try {
    const saved = localStorage.getItem(CLAIMED_VOUCHERS_STORAGE_KEY);
    if (!saved) return '';
    const entries: unknown = JSON.parse(saved);
    if (!Array.isArray(entries)) return '';
    const existing = entries.find(
      (entry): entry is ClaimedVoucher =>
        isClaimedVoucher(entry) &&
        entry.dealId === dealId &&
        /^LDH-[A-F0-9]{8}$/.test(entry.code)
    );
    return existing?.code || '';
  } catch (error: unknown) {
    console.error('Unable to restore the saved voucher for this offer:', getErrorMessage(error));
    return '';
  }
}

function subscribeToVoucherChanges(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(VOUCHERS_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(VOUCHERS_CHANGE_EVENT, onChange);
  };
}

export default function DealVoucherActions({
  deal,
  language,
  onClaimed,
}: DealVoucherActionsProps) {
  const savedVoucherCode = useSyncExternalStore(
    subscribeToVoucherChanges,
    () => getSavedVoucherCode(String(deal.id)),
    () => ''
  );
  const [issuedVoucherCode, setIssuedVoucherCode] = useState('');
  const voucherCode = issuedVoucherCode || savedVoucherCode;
  const [isClaiming, setIsClaiming] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [showRedemption, setShowRedemption] = useState(false);
  const claimingRef = useRef(false);
  const isTamil = language === 'ta';

  const claimVoucher = async () => {
    if (claimingRef.current) return;
    if (voucherCode) {
      setShowPass(true);
      return;
    }
    const dealId = String(deal.id);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(dealId)) {
      setErrorMessage(isTamil ? 'இந்தச் சலுகையை இப்போது பெற முடியாது.' : 'This offer cannot be claimed right now.');
      return;
    }

    claimingRef.current = true;
    setIsClaiming(true);
    setErrorMessage('');
    try {
      const { data, error } = await supabase.rpc('claim_voucher', {
        p_deal_id: dealId,
      });
      if (error) throw error;
      if (typeof data !== 'string' || !/^LDH-[A-F0-9]{8}$/.test(data)) {
        throw new Error('The voucher service returned an invalid code.');
      }

      const voucher: ClaimedVoucher = {
        dealId: String(deal.id),
        code: data,
        dealTitle: deal.title,
        shopName: deal.storeName || deal.business,
        discount: deal.discountBadge || deal.discount,
      };
      setIssuedVoucherCode(data);
      onClaimed?.(voucher);
      setShowPass(true);
      try {
        const existing = localStorage.getItem(CLAIMED_VOUCHERS_STORAGE_KEY);
        const stored: unknown = existing ? JSON.parse(existing) : [];
        const vouchers = Array.isArray(stored)
          ? stored.filter(isClaimedVoucher).filter((item) => item.dealId !== voucher.dealId)
          : [];
        localStorage.setItem(CLAIMED_VOUCHERS_STORAGE_KEY, JSON.stringify([...vouchers, voucher]));
        window.dispatchEvent(new Event(VOUCHERS_CHANGE_EVENT));
      } catch (storageError: unknown) {
        console.error('Voucher was issued but could not be saved to this device:', getErrorMessage(storageError));
        setErrorMessage(
          isTamil
            ? 'வவுச்சர் உருவாக்கப்பட்டது; ஆனால் இந்தச் சாதனத்தில் சேமிக்க முடியவில்லை. இந்த QR பாஸை இப்போது பயன்படுத்தவும்.'
            : 'Your voucher was issued but could not be saved on this device. Use this QR pass now.'
        );
      }
    } catch (error: unknown) {
      console.error('Unable to claim voucher:', getErrorMessage(error));
      setErrorMessage(
        isTamil
          ? 'வவுச்சரைப் பெற முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.'
          : `Unable to claim voucher: ${getErrorMessage(error)}`
      );
    } finally {
      claimingRef.current = false;
      setIsClaiming(false);
    }
  };

  return (
    <>
      <div className="mt-4 rounded-xl border border-blue-600/30 bg-blue-950/30 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 text-[10px] font-semibold text-blue-200">
            {isTamil ? 'வவுச்சர் குறியீடு' : 'Voucher code'}
          </span>
          <span
            aria-label={isTamil ? 'வவுச்சர் குறியீடு மறைக்கப்பட்டது' : 'Voucher code masked'}
            className="shrink-0 rounded-md bg-slate-950/80 px-2 py-1 font-mono text-xs font-bold tracking-widest text-slate-300 blur-[3px] select-none"
          >
            LDH-••••••••
          </span>
        </div>
        <button
          type="button"
          onClick={() => void claimVoucher()}
          disabled={isClaiming}
          className="mt-2 flex min-h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-600/20 px-2 py-2 text-center text-xs font-bold leading-snug text-indigo-200 transition hover:bg-indigo-600/30 disabled:cursor-wait disabled:opacity-60"
        >
          <Ticket size={15} aria-hidden="true" />
          {isClaiming
            ? (isTamil ? 'பெறுகிறது…' : 'Claiming…')
            : (voucherCode
                ? (isTamil ? 'QR பாஸைப் பார்க்கவும்' : 'View QR Pass')
                : (isTamil ? 'வவுச்சரைப் பெறுங்கள்' : 'Claim Voucher'))}
        </button>
        {errorMessage && (
          <p role="alert" className="mt-2 break-words text-[11px] leading-relaxed text-rose-300">
            {errorMessage}
          </p>
        )}
      </div>

      {showPass && voucherCode && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center overflow-y-auto bg-black/85 p-4 pb-24 backdrop-blur-sm md:pb-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={`voucher-dialog-${deal.id}`}
            className="relative my-auto w-full max-w-sm rounded-3xl bg-white p-5 text-center text-slate-950 shadow-2xl sm:p-6"
          >
            <button
              type="button"
              onClick={() => {
                setShowPass(false);
                setShowRedemption(false);
              }}
              aria-label={isTamil ? 'QR பாஸை மூடு' : 'Close QR pass'}
              className="absolute right-3 top-3 rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            >
              <X size={18} aria-hidden="true" />
            </button>
            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-700">
              {isTamil ? 'வவுச்சர் தயார்' : 'Voucher ready'}
            </p>
            <h2 id={`voucher-dialog-${deal.id}`} className="mt-2 break-words pr-6 text-lg font-black">
              {deal.storeName || deal.business}
            </h2>
            <p className="mt-1 break-words text-sm font-medium text-slate-600">{deal.title}</p>
            <span className="mt-3 inline-flex max-w-full rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-900">
              {deal.discountBadge || deal.discount}
            </span>
            <div className="mx-auto mt-4 inline-flex max-w-full rounded-2xl border border-slate-200 bg-white p-2">
              <QRCode
                value={voucherCode}
                size={220}
                bgColor="#ffffff"
                fgColor="#000000"
                level="H"
                className="h-auto w-full max-w-[220px]"
              />
            </div>
            <p className="mt-3 break-all rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 font-mono text-xl font-black tracking-[0.12em] text-slate-950">
              {voucherCode}
            </p>
            <p className="mt-3 text-xs font-semibold text-slate-600">
              {isTamil ? 'இதனை பில்லிங் கவுண்டரில் காட்டுங்கள்' : 'Show this at the billing counter'}
            </p>

            {!showRedemption ? (
              <button
                type="button"
                onClick={() => setShowRedemption(true)}
                className="mt-5 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-800"
              >
                {isTamil ? 'கவுண்டரில் மீட்டெடுக்கவும்' : 'Redeem at Billing Counter'}
              </button>
            ) : (
              <CounterRedemption
                deal={deal}
                voucherCode={voucherCode}
                language={language}
                onClose={() => {
                  setShowRedemption(false);
                  setShowPass(false);
                }}
              />
            )}
          </section>
        </div>
      )}
    </>
  );
}
