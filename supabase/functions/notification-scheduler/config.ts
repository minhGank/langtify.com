export type DeliveryMode = 'dev-test' | 'production';
// Use the platform-provided SUPABASE_URL, not a request header or caller override.
export function deliveryMode(
  url: string | undefined,
  mode: string | undefined,
): DeliveryMode | null {
  if (mode === 'dev-test' && url === 'https://ssuyyrfncvyqsgkirvpq.supabase.co') return mode;
  if (mode === 'production' && url === 'https://lfdgjewypbhukjrtwsef.supabase.co') return mode;
  return null;
}
