# FieldLance 2.43.1-I stabilization candidate

## I1 · Dated payable authorization

For each work date, the number of authorized units through that date must fit every applicable stored unit ceiling on that date. Count the proposed unit alongside existing authorizations under the reservation lock. Equal dates share a single count. A cap increase cannot expand earlier terms. A lower later ceiling still restricts new combinations. No approved unit is displaced and a reversal retains the existing authorization.

With ceilings 1 and 2 on consecutive dates, either approval order admits both days. A third day under ceiling 2 remains pending. The existing remaining-protection check is independent and still rejects unfunded realization. This rule does not reserve unclaimed slots or prioritize pending evidence over approved work when the total cap is exhausted.

No data backfill, new grants, public signature changes or automatic approvals. A finance reviewer must confirm this policy before activation.

## I2 · Concurrent reopening

Read the request key after locking the project and rechecking permission. Identical retries return current project status. Payload mismatches and unrelated stale versions still fail. One transition creates one audit event.

## I3–I6 · Workspace stabilization

Focus events wait for initial loading. Access changes invalidate cached directories and cancel publication from earlier requests. Staff directories read ordered ranges with exact counts and render 25 records per page. Related forms still require full lookup lists in memory. Concurrent changes with the same total can shift offsets between reads. Refresh after administrative bulk changes.

The workflow browser suite covers focus during initialization, loss of the last organization and access to the final directory records. The directory test exercises lower server limits, failure, invalidation and shared reads. Disposable PostgreSQL tests batch setup SQL to reduce container startup overhead while keeping independent session races.
