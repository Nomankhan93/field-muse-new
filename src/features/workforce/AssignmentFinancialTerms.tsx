import { compensationUnitLabel } from '../finance/financialPresentation';

type FinancialTerms = {
  work_mode: string;
  compensation_type: string;
  currency: string;
  max_payable_units: number | null;
  max_contract_amount: number | null;
  offer_expires_at: string | null;
};

export function AssignmentFinancialTerms({ assignment: a, className }: { assignment: FinancialTerms; className?: string }) {
  if (a.work_mode !== 'paid') return null;
  return <div className={className} aria-label="Financial authorization">
    <p><strong>Maximum {compensationUnitLabel(a.compensation_type)}:</strong> {a.max_payable_units ?? 'Review required'}
      {' · '}<strong>Maximum contract amount:</strong> {a.max_contract_amount === null ? 'Review required' : `${a.currency} ${Number(a.max_contract_amount).toLocaleString()}`}</p>
    <p><strong>Offer expires:</strong> {a.offer_expires_at ? new Date(a.offer_expires_at).toLocaleString() : 'Review required'}</p>
    <p>The operational survey target is separate from payment authorization. Work beyond the accepted payable-unit limit needs an agreed funded extension; existing submitted evidence and earned-payment claims remain reviewable.</p>
  </div>;
}
