export type FundingPresentation = {
  label: string;
  title: string;
  guidance: string;
  ready: boolean;
};

const fundingCopy: Record<string, FundingPresentation> = {
  funded: {
    label: 'Funded',
    title: 'Paid recruitment funded',
    guidance: 'The current paid recruitment envelope is protected. Formal offers still receive their own server-verified contract reservation.',
    ready: true,
  },
  awaiting_cap: {
    label: 'Liability cap required',
    title: 'Maximum liability cap required',
    guidance: 'Set a finite maximum payable-unit authorization before paid recruitment can be funded or published.',
    ready: false,
  },
  awaiting_funding: {
    label: 'Funding required',
    title: 'Funding required before paid recruitment',
    guidance: 'Reserve enough project funding for the server-calculated recruitment envelope, or reduce future paid capacity.',
    ready: false,
  },
  legacy_review_required: {
    label: 'Legacy review required',
    title: 'Legacy funding review required',
    guidance: 'Historical paid exposure is not treated as zero. Review and classify it before creating new paid liability.',
    ready: false,
  },
  not_required: {
    label: 'Not required',
    title: 'Paid funding not required',
    guidance: 'This recruitment state does not currently require a paid-work funding envelope.',
    ready: true,
  },
};

export function fundingPresentation(state: string | null | undefined): FundingPresentation {
  const key = String(state || '').trim().toLowerCase();
  return fundingCopy[key] || {
    label: key ? key.replaceAll('_', ' ') : 'Status unavailable',
    title: 'Funding status needs review',
    guidance: 'Refresh the authoritative funding status before creating or changing paid liability.',
    ready: false,
  };
}

export function compensationUnitLabel(type: string | null | undefined, plural = true): string {
  if (type === 'daily_rate') return plural ? 'payable days' : 'payable day';
  if (type === 'per_verified_survey') return plural ? 'approved survey units' : 'approved survey unit';
  if (type === 'fixed_assignment') return plural ? 'fixed entitlements' : 'fixed entitlement';
  return plural ? 'payable units' : 'payable unit';
}

const blockerCopy: Record<string, { title: string; guidance: string }> = {
  unbridged_payable_events: { title: 'Payable events need finance reconciliation', guidance: 'Reconcile the missing payable-to-finance bridge entries before financial closure.' },
  finance_reconciliation_mismatch: { title: 'Payable and finance totals do not match', guidance: 'Review the project/currency reconciliation and correct the underlying accounting difference.' },
  legacy_pending_funding_commitments: { title: 'Legacy funding commitments remain open', guidance: 'Release only eligible expired commitments or review the associated recruitment record.' },
  recruitment_hold_remaining: { title: 'Recruitment funding is still protected', guidance: 'Finish recruitment or release an eligible expired recruitment envelope before financial closure.' },
  contract_protection_remaining: { title: 'Contract protection remains', guidance: 'Resolve the contract evidence, payable balance, and settlement state before releasing protection.' },
  amendment_hold_remaining: { title: 'An amendment funding hold remains', guidance: 'Accept, decline, cancel, or expire the amendment under the current contract rules.' },
  pending_or_disputed_payables: { title: 'Payables still need review', guidance: 'Resolve pending or disputed payable units without discarding worker evidence.' },
  overpaid_balance_requires_correction: { title: 'Recorded payment exceeds entitlement', guidance: 'Use the payable correction/reversal workflow so the immutable journal remains intact.' },
  contract_finance_review_required: { title: 'Contract finance review required', guidance: 'Review the flagged contract before settlement or project financial closure.' },
  payable_finance_exception: { title: 'Payable finance exception', guidance: 'Resolve the exception at its source; do not bypass it with a manual project balance change.' },
  worker_evidence_acknowledgment_required: { title: 'Worker evidence acknowledgment required', guidance: 'The worker must review the final evidence state before unused protection can be settled.' },
  unclaimed_fixed_entitlement: { title: 'Fixed entitlement has not been claimed', guidance: 'Preserve and review the fixed-assignment entitlement before closure.' },
  unresolved_attendance: { title: 'Attendance evidence is unresolved', guidance: 'Resolve open, submitted, correction-required, or unlinked approved attendance first.' },
  pending_contract_amendment: { title: 'Contract amendment is still pending', guidance: 'Resolve the outstanding amendment before financial reconciliation.' },
  unresolved_survey_evidence: { title: 'Survey evidence is unresolved', guidance: 'Review submitted/correction-required evidence and reconcile approved survey payables.' },
  incomplete_financial_request: { title: 'A financial request is incomplete', guidance: 'Retry or recover the original idempotent request; do not create a replacement mutation.' },
  funding_shortfall: { title: 'Funding shortfall', guidance: 'Add authorized project funding or resolve the liability that exceeds protected funds.' },
  funded_unpaid_liability: { title: 'Approved liability is still unpaid', guidance: 'Record settlement evidence in Workforce payables before fully closing the project.' },
  residual_free_reserve: { title: 'Residual project reserve remains', guidance: 'Release only the server-calculated free reserve before full closure.' },
  legacy_funding_review: { title: 'Legacy paid exposure needs review', guidance: 'Classify historical paid contracts before treating project funding as reconciled.' },
  pre_f_closure_review_required: { title: 'Earlier closure needs all-currency review', guidance: 'Use the audited reopen/correction route, resolve blockers, then re-run closure.' },
};

export function financialBlockerPresentation(code: string): { title: string; guidance: string } {
  return blockerCopy[code] || {
    title: code.replaceAll('_', ' '),
    guidance: 'Review the authoritative server record that raised this financial blocker before continuing.',
  };
}

export function financialActionError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  if (raw.includes('STALE_CLOSURE_VERSION')) return 'Closure changed while you were reviewing it. Refresh the project closure status and submit the current version.';
  if (raw.includes('FINANCIAL_CONCURRENCY_RETRY')) return 'Project funding changed concurrently. Refresh the verified finance context before retrying.';
  if (raw.includes('INSUFFICIENT_CONTRACT_COVERAGE') || raw.includes('INSUFFICIENT_PAID_PUBLICATION_FUNDING') || raw.includes('INSUFFICIENT_FUNDING')) return 'The current protected funding is insufficient for this paid liability. Refresh funding, add authorized reserve, or reduce future exposure.';
  if (raw.includes('FINITE_PAYABLE_CAP_REQUIRED')) return 'A finite maximum payable-unit authorization is required before creating this paid liability.';
  if (raw.includes('FUNDING_REVIEW_REQUIRED')) return 'Funding protection requires review before this paid-work action can continue.';
  if (raw.includes('IDEMPOTENCY_PAYLOAD_MISMATCH')) return 'This request identity was already used with different financial terms. Refresh before retrying.';
  if (raw.includes('CLIENT_UPDATE_REQUIRED')) return 'This financial action requires the current FieldLance client. Refresh the application and retry.';
  return raw || 'The financial action could not be completed. Refresh the authoritative record and try again.';
}
