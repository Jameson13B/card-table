import { track } from '../analytics.ts';
import { forwardRef, useRef, useState } from 'react';
import type { Intent } from '../../shared/types.ts';
import { formatPrice } from '../../shared/types.ts';
import { conditionLabel, mailtoHref, maxQty, pileCount, pileTotal, sellMailtoHref, sendInquiry, subtitle } from '../lib.ts';
import type { PileLine } from '../lib.ts';
import { QtyStepper } from './QtyStepper.tsx';
import { useDialog } from './useDialog.ts';
import { imgFallback } from './ItemArt.tsx';

/** The little stack of picked-out cards sitting at the corner of the table. */
export const PileButton = forwardRef<HTMLButtonElement, { lines: PileLine[]; onOpen: () => void }>(function PileButton(
  { lines, onOpen },
  ref,
) {
  const top = lines.slice(-3).map((l) => l.item);
  const count = pileCount(lines);
  return (
    <button type="button" className={`pile-button${count ? '' : ' is-empty'}`} onClick={onOpen} ref={ref}>
      <span className="pile-stack" aria-hidden>
        {top.length === 0 && <span className="pile-ghost" />}
        {top.map((item, i) => (
          <img key={item.id} src={item.imageSmall} alt="" onError={imgFallback(item.sealed)} style={{ '--i': i - top.length + 1 } as React.CSSProperties} />
        ))}
      </span>
      <span className="pile-text">
        <strong>Your pile</strong>
        <span>{count ? `${count} item${count === 1 ? '' : 's'}` : 'empty'}</span>
      </span>
      {count > 0 && <span className="pile-badge">{count}</span>}
    </button>
  );
});

interface DrawerProps {
  lines: PileLine[];
  email: string;
  tableName: string;
  onSetQty: (id: string, qty: number) => void;
  onClear: () => void;
  onClose: () => void;
  /** Opened from the Buying sign: they're selling to you, so the pile stays out of it. */
  sell?: { message: string } | null;
}

export function PileDrawer({ lines, email, tableName, onSetQty, onClear, onClose, sell }: DrawerProps) {
  const ref = useRef<HTMLDivElement>(null);
  useDialog(ref, onClose);

  if (sell) {
    return (
      <div className="overlay overlay-drawer" role="dialog" aria-modal="true" aria-labelledby="pile-title" ref={ref}>
        <div className="overlay-backdrop" onClick={onClose} />
        <aside className="drawer">
          <header className="drawer-head">
            <h2 id="pile-title">Sell or trade to me</h2>
            <button type="button" className="btn-close" onClick={onClose} aria-label="Close">
              ×
            </button>
          </header>
          <p className="hint">Tell me what you’ve got, its condition, and what you’d want for it (cash or something off my table).</p>
          <InquiryForm lines={[]} email={email} tableName={tableName} onSent={() => {}} sellMessage={sell.message} />
        </aside>
      </div>
    );
  }

  const total = pileTotal(lines);
  const hasOffers = lines.some((l) => l.item.price == null);

  return (
    <div className="overlay overlay-drawer" role="dialog" aria-modal="true" aria-labelledby="pile-title" ref={ref}>
      <div className="overlay-backdrop" onClick={onClose} />
      <aside className="drawer">
        <header className="drawer-head">
          <h2 id="pile-title">{lines.length ? 'Your pile' : 'Talk to the vendor'}</h2>
          <button type="button" className="btn-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        {lines.length > 0 ? (
          <>
            <ul className="pile-list">
              {lines.map(({ item, qty }) => (
                <li key={item.id}>
                  <img src={item.imageSmall} alt="" className={item.sealed ? 'is-sealed' : ''} onError={imgFallback(item.sealed)} />
                  <span className="pile-info">
                    <strong>{item.name}</strong>
                    <span>{[subtitle(item), conditionLabel(item)].filter(Boolean).join(' · ')}</span>
                    {item.status !== 'available' && <span className="warn">{item.status === 'sold' ? 'Sold' : 'On hold'}</span>}
                  </span>
                  <span className="pile-price">
                    {formatPrice(item.price == null ? null : item.price * qty)}
                    {qty > 1 && item.price != null && <small>{formatPrice(item.price)} ea</small>}
                  </span>
                  {maxQty(item) > 1 ? (
                    <QtyStepper
                      className="is-compact"
                      qty={qty}
                      max={maxQty(item)}
                      name={item.name}
                      onDec={() => onSetQty(item.id, qty - 1)}
                      onInc={() => onSetQty(item.id, Math.min(qty + 1, maxQty(item)))}
                    />
                  ) : (
                    <button type="button" className="pile-remove" onClick={() => onSetQty(item.id, 0)} aria-label={`Remove ${item.name}`}>
                      ×
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <div className="pile-total">
              <span>Total{hasOffers ? ' (plus offers)' : ''}</span>
              <strong>{formatPrice(total || null)}</strong>
            </div>
            <p className="hint">No checkout here: send me your pile and we’ll work out cash, trade or a bundle deal.</p>
          </>
        ) : (
          <p className="hint">Your pile is empty. Pick things up off the table to add them, or just send a question below.</p>
        )}

        <InquiryForm lines={lines} email={email} tableName={tableName} onSent={onClear} />
      </aside>
    </div>
  );
}

type FormState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'sent' } | { kind: 'error'; message: string };

interface FormProps {
  lines: PileLine[];
  email: string;
  tableName: string;
  onSent: () => void;
  /** Set when selling to you: the intent is fixed and the message starts with this. */
  sellMessage?: string;
}

function InquiryForm({ lines, email, tableName, onSent, sellMessage }: FormProps) {
  const selling = sellMessage != null;
  const [state, setState] = useState<FormState>({ kind: 'idle' });
  const [intent, setIntent] = useState<Intent>(selling ? 'sell' : 'either');
  const [message, setMessage] = useState(sellMessage ?? '');
  const fallbackHref = selling ? sellMailtoHref(email, tableName, message) : mailtoHref(email, lines, tableName);

  if (state.kind === 'sent') {
    return (
      <div className="form-done" role="status">
        <p className="big">Sent! 🙌</p>
        <p>Thanks. I’ll get back to you soon.</p>
      </div>
    );
  }

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState({ kind: 'sending' });
    const res = await sendInquiry({
      name: String(f.get('name') ?? ''),
      contact: String(f.get('contact') ?? ''),
      message,
      website: String(f.get('website') ?? ''),
      intent,
      items: lines.map((l) => ({ id: l.item.id, qty: l.qty })),
    });
    if (res.ok) {
      track('inquiry_sent', {
        intent,
        items: lines.reduce((n, l) => n + l.qty, 0),
        value: lines.reduce((n, l) => n + (l.item.price ?? 0) * l.qty, 0),
      });
      setState({ kind: 'sent' });
      onSent();
    } else {
      setState({ kind: 'error', message: res.error ?? 'Something went wrong.' });
    }
  };

  return (
    <form className="inquiry" onSubmit={onSubmit}>
      <h3>{selling ? 'What have you got?' : lines.length ? 'Send me your pile' : 'Send a message'}</h3>
      <label>
        Name
        <input name="name" required maxLength={80} autoComplete="name" />
      </label>
      <label>
        How do I reach you?
        <input name="contact" required maxLength={120} placeholder="Email, phone or @handle" autoComplete="email" />
      </label>
      {!selling && (
        <fieldset className="intent">
          <legend>Looking to</legend>
          {(['cash', 'trade', 'either'] as const).map((v) => (
            <label key={v} className={intent === v ? 'is-on' : ''}>
              <input type="radio" name="intent" value={v} checked={intent === v} onChange={() => setIntent(v)} />
              {v === 'cash' ? 'Buy' : v === 'trade' ? 'Trade' : 'Either'}
            </label>
          ))}
        </fieldset>
      )}
      <label>
        <span>
          Message {lines.length ? <span className="opt">(optional)</span> : null}
        </span>
        <textarea
          name="message"
          rows={selling ? 4 : 3}
          maxLength={2000}
          required={!lines.length}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={
            selling
              ? 'What you have, condition, and your asking price or trade ask…'
              : intent === 'cash'
                ? 'Offer, bundle ask, pickup or shipping…'
                : 'What you’re offering in trade…'
          }
        />
      </label>
      {/* Honeypot: hidden from people, irresistible to bots. */}
      <input className="hp" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />

      {state.kind === 'error' && (
        <p className="form-error" role="alert">
          {state.message}
          {email && (
            <>
              {' '}
              <a href={fallbackHref}>Email me instead.</a>
            </>
          )}
        </p>
      )}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={state.kind === 'sending'}>
          {state.kind === 'sending' ? 'Sending…' : 'Send'}
        </button>
        {email && lines.length > 0 && (
          <a className="btn btn-ghost" href={mailtoHref(email, lines, tableName)}>
            Or email the list
          </a>
        )}
      </div>
    </form>
  );
}
