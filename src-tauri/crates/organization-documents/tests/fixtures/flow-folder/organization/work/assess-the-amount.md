---
type: work
title: Assess the amount
summary: The handler decides how much is paid.
claims:
  - says: done_by
    to: organization/roles/claims-handler
    basis: written
    when: 2025-03-01
    source: sources/2025-03-01-claims-manual.md
    quote: "The claims handler assesses the amount"
  - says: done_by
    to: organization/roles/claims-team-lead
    basis: written
    when: 2025-03-01
    source: sources/2025-03-01-claims-manual.md
    quote: "The claims team lead assesses every claim above 500 with the handler"
  - says: needs
    to: organization/decisions/approve-a-payout
    basis: written
    when: 2025-03-01
    source: sources/2025-03-01-claims-manual.md
    quote: "A payout above 500 is approved by the claims team lead"
  - says: takes
    value: "2 days"
    basis: said
    by: organization/roles/claims-handler
    when: 2026-11-24
    source: sources/2026-11-24-handler-meeting.md
    quote: "Assessing the amount takes about 2 days"
  - says: part_of
    to: organization/work/handle-a-damage-claim
    basis: written
    when: 2025-03-01
    source: sources/2025-03-01-claims-manual.md
    quote: "Assess the amount. The claims handler assesses the amount"
  - says: then
    to: organization/work/pay-the-claim
    basis: written
    when: 2025-03-01
    source: sources/2025-03-01-claims-manual.md
    quote: "assesses the amount and the claim goes to payment"
  - says: then
    to: organization/work/check-the-policy
    if: "when a document is missing"
    basis: written
    when: 2025-03-01
    source: sources/2025-03-01-claims-manual.md
    quote: "If a document is missing at assessment, the claim goes back to the policy check"
---

## Summary

## Open questions

## My reading
