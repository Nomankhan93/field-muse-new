# Upgrade to FieldLance 2.43.1-I

Production remains on hold. Follow the existing [coordinated release procedure](UPGRADE-2.43.1-H.md) with candidate-specific evidence. The new head is 20261013000720. Preserve all historical migration bytes. Apply 00710 and 00720 in order after 00700. Never reuse H evidence. The existing populated clone gate requires a 00600 baseline. If the target is already at 00700, rehearse that populated state separately and extend the approval gate before activation.

On a sanitized clone, inventory affected pending cases before and after migration with this read-only review query. Results are candidates for human reconciliation, not approval instructions.

```sql
select u.assignment_id, u.id, u.work_date, u.terms_snapshot->>'max_payable_units' as dated_cap
from public.work_payable_units u
where u.status='pending' and exists (
  select 1 from public.work_payable_units later
  join public.work_payable_authorizations a on a.unit_id=later.id
  where later.assignment_id=u.assignment_id and later.work_date>u.work_date
)
order by u.assignment_id, u.work_date, u.id;
```

Check eligibility, accepted terms, paid amounts, protection, closure and pending exceptions before normal authorized review. Existing authorizations and journals must remain unchanged at migration. No automatic retries or manual ledger edits. If verification fails, stop promotion and use the approved recovery process. After new financial activity, reconcile before any restore.
