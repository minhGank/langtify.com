export const jobFields = [
  'attempted',
  'ticketAccepted',
  'rejected',
  'uncertain',
  'preparationFailures',
  'recordFailures',
  'receiptsChecked',
  'receiptFailures',
  'receiptRejected',
  'receiptMissing',
  'providerCredentialFailures',
] as const;
export const healthFields = [
  'dueLearning',
  'dueSocial',
  'oldestDueSeconds',
  'staleAttempts',
  'overdueReceipts',
  'recentSendFailures',
  'recentReceiptFailures',
  'credentialFailures',
  'backlogGrowing',
] as const;
export const reportFields = [...jobFields, ...healthFields] as const;
export function projectCounts<K extends string>(
  value: unknown,
  fields: readonly K[],
): Record<K, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid counts');
  const entries = fields.map((field) => {
    const count: unknown = Reflect.get(value, field);
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0)
      throw new Error('Invalid counts');
    return [field, count] as const;
  });
  return Object.fromEntries(entries) as Record<K, number>;
}
export function reportFailed(value: Record<(typeof reportFields)[number], number>): boolean {
  return (
    [
      value.rejected,
      value.uncertain,
      value.preparationFailures,
      value.recordFailures,
      value.receiptFailures,
      value.receiptRejected,
      value.providerCredentialFailures,
      value.staleAttempts,
      value.overdueReceipts,
      value.recentSendFailures,
      value.recentReceiptFailures,
      value.credentialFailures,
      value.backlogGrowing,
    ].some((count) => count > 0) || value.oldestDueSeconds > 300
  );
}
