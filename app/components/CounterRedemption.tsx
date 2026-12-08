'use client';

import { FormEvent, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { Deal } from '@/lib/deals';

interface CounterRedemptionProps {
  deal: Deal;
  voucherCode: string;
  language: 'en' | 'ta';
  onClose: () => void;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return String(error);
}

export default function CounterRedemption({
  deal,
  voucherCode,
  language,
  onClose,
}: CounterRedemptionProps) {
  const [pin, setPin] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [isVerified, setIsVerified] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState(() => new Date());
  const isTamil = language === 'ta';

  useEffect(() => {
    if (!isVerified) return;
    const intervalId = setInterval(() => setVerifiedAt(new Date()), 1000);
    return () => clearInterval(intervalId);
  }, [isVerified]);

  const redeemAtCounter = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{4}$/.test(pin)) {
      setErrorMessage(isTamil ? '4 இலக்க PIN-ஐ உள்ளிடவும்.' : 'Enter the 4-digit shop PIN.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    try {
      const { data, error } = await supabase.rpc('redeem_voucher_with_pin', {
        p_voucher_code: voucherCode,
        p_counter_pin: pin,
      });
      if (error) throw error;

      if (data === 'invalid_pin') {
        setErrorMessage(isTamil ? 'தவறான கடை PIN. மீண்டும் முயற்சிக்கவும்.' : 'Incorrect shop PIN. Please try again.');
        return;
      }
      if (data === 'pin_locked') {
        setErrorMessage(isTamil ? 'பல தவறான முயற்சிகள். 15 நிமிடங்களுக்குப் பிறகு முயற்சிக்கவும்.' : 'Too many incorrect attempts. Try again in 15 minutes.');
        return;
      }
      if (data === 'sold_out') {
        setErrorMessage(isTamil ? 'இந்தச் சலுகைக்கான வவுச்சர்கள் முடிந்துவிட்டன.' : 'No vouchers remain for this offer.');
        return;
      }
      if (data !== 'redeemed') {
        throw new Error(
          data === 'already_redeemed'
            ? 'This voucher has already been redeemed.'
            : 'The redemption service returned an unexpected status.'
        );
      }

      setVerifiedAt(new Date());
      setIsVerified(true);
    } catch (error: unknown) {
      console.error('Unable to verify voucher at counter:', getErrorMessage(error));
      setErrorMessage(
        isTamil
          ? 'சரிபார்க்க முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.'
          : `Unable to verify voucher: ${getErrorMessage(error)}`
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isVerified) {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-emerald-950 p-4">
        <section className="counter-verified-pulse my-auto w-full max-w-lg rounded-3xl border-4 border-emerald-300 bg-emerald-600 p-6 text-center text-white shadow-2xl sm:p-9">
          <div className="text-6xl" aria-hidden="true">✅</div>
          <p className="mt-4 text-2xl font-black tracking-wide sm:text-4xl">
            {isTamil ? 'கவுண்டரில் சரிபார்க்கப்பட்டது' : 'VERIFIED AT COUNTER'}
          </p>
          <p className="mt-4 text-sm font-bold uppercase tracking-wider text-emerald-100">
            {isTamil ? 'நேரடி சரிபார்ப்பு நேரம்' : 'Live verification time'}
          </p>
          <time
            className="mt-1 block font-mono text-3xl font-black tabular-nums sm:text-4xl"
            dateTime={verifiedAt.toISOString()}
          >
            {verifiedAt.toLocaleTimeString(isTamil ? 'ta-IN' : 'en-IN')}
          </time>
          <div className="mt-6 rounded-2xl border border-white/40 bg-emerald-950/30 p-4">
            <h2 className="break-words text-xl font-black sm:text-2xl">
              {deal.storeName || deal.business}
            </h2>
            <p className="mt-2 break-words text-sm font-semibold text-emerald-50">{deal.title}</p>
            <p className="mt-4 break-all font-mono text-lg font-black tracking-widest">{voucherCode}</p>
          </div>
          <p className="mt-4 text-xs font-semibold text-emerald-100">
            {isTamil ? 'வவுச்சர் பயன்படுத்தப்பட்டது. இந்தத் திரையை கடைக்காரரிடம் காட்டுங்கள்.' : 'Voucher redeemed. Show this live screen to the shopkeeper.'}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-6 w-full rounded-xl bg-white px-4 py-3 text-sm font-black text-emerald-900 transition hover:bg-emerald-50"
          >
            {isTamil ? 'முடிந்தது' : 'Done'}
          </button>
        </section>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void redeemAtCounter(event)} className="mt-5 space-y-3 border-t border-slate-200 pt-4 text-left">
      <label className="block text-xs font-bold text-slate-800">
        {isTamil ? '4 இலக்க கடை PIN-ஐ உள்ளிடவும்' : 'Enter 4-Digit Shop PIN'}
        <input
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="[0-9]{4}"
          maxLength={4}
          required
          value={pin}
          onChange={(event) => {
            setPin(event.target.value.replace(/\D/g, '').slice(0, 4));
            setErrorMessage('');
          }}
          aria-label={isTamil ? '4 இலக்க கடை PIN' : '4-digit shop PIN'}
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-center font-mono text-2xl font-black tracking-[0.5em] text-slate-950 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
        />
      </label>
      {errorMessage && <p role="alert" className="break-words text-xs font-semibold text-rose-700">{errorMessage}</p>}
      <button
        type="submit"
        disabled={isSubmitting || pin.length !== 4}
        className="w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-black text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isSubmitting
          ? (isTamil ? 'சரிபார்க்கிறது…' : 'Verifying…')
          : (isTamil ? 'கவுண்டரில் மீட்டெடுக்கவும்' : 'Redeem at Billing Counter')}
      </button>
    </form>
  );
}
