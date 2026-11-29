export async function getDevnetTransaction(signature: string) {
  const response = await fetch('https://api.devnet.solana.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'getTransaction',
      params: [signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }],
    }),
    signal: AbortSignal.timeout(6000),
  });

  if (!response.ok) throw new Error('Solana RPC request failed');
  const data = await response.json();
  if (data.error?.code === -32602) {
    return { status: 400, error: 'Invalid Solana transaction signature.' };
  }
  if (data.error) throw new Error('Solana RPC returned an error');
  if (data.result === null) {
    return { status: 404, error: 'No confirmed transaction found on devnet.' };
  }
  const metadata = data.result?.meta;
  if (!metadata || !('err' in metadata)) throw new Error('Missing transaction metadata');
  if (metadata.err !== null) {
    return { status: 422, error: 'This devnet transaction failed.' };
  }
  return {
    status: 200,
    explorerUrl: `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`,
  };
}
