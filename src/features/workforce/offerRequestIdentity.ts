// Keep identity across an uncertain result while the offer workspace remains mounted.
// Store keys only in memory: financial terms must not be persisted in browser storage.
export function createOfferRequestTracker(makeKey: () => string = () => crypto.randomUUID()) {
  const requests = new Map<string, string>();
  return {
    keyFor(intent: object): string {
      const payload = JSON.stringify(intent);
      let key = requests.get(payload);
      if (!key) { key = makeKey(); requests.set(payload, key); }
      return key;
    },
    complete(intent: object) { requests.delete(JSON.stringify(intent)); },
  };
}
