import { useState } from 'react';
import { API_BASE } from '../config/api';

export function SolanaTransactionAttachment({ onAttach }: { onAttach: (url: string) => void }) {
  const [signature, setSignature] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function verifyAndAttach() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(`${API_BASE}/api/solana/verify-transaction`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signature }),
      });
      const data = await response.json();
      if (!response.ok || typeof data.explorerUrl !== 'string') {
        setMessage(data.error || 'Could not verify the transaction.');
        return;
      }
      onAttach(data.explorerUrl);
      setSignature('');
      setMessage('Transaction verified. Click Save Changes to keep the link.');
    } catch {
      setMessage('Could not verify the transaction. Try again shortly.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-xs text-zinc-300">
      <label className="block">
        Solana devnet transaction (optional)
        <input
          className="mt-2 w-full rounded-xl border border-white/10 bg-black/50 p-2 text-white"
          placeholder="Paste a transaction signature"
          value={signature}
          maxLength={100}
          disabled={busy}
          onChange={event => { setSignature(event.target.value); setMessage(''); }}
        />
      </label>
      <button
        type="button"
        className="rounded-lg border border-white/10 px-3 py-1.5 disabled:opacity-50"
        disabled={busy || !signature.trim()}
        onClick={verifyAndAttach}
      >
        {busy ? 'Verifying…' : 'Verify and attach'}
      </button>
      <p aria-live="polite">{message}</p>
    </div>
  );
}
