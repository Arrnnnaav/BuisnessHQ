# Specification: India billing and recorded sales

**Status:** approved by owner on 27 November 2026

## Objective

Let a small Indian business create reusable bill templates, enter customer and line details quickly, issue a printable bill, and record the issued document as a sale in the immutable ledger and sales history.

## Boundaries and assumptions

- Templates are reusable drafts; issued bills are immutable numbered records.
- Modes are `gst_tax_invoice`, `bill_of_supply` and `non_gst_invoice`. The UI explains that selection is the owner’s responsibility.
- Supplier profile supports legal/trade name, address, GSTIN, state/code, phone/email, bank/payment instructions, logo and optional signature image.
- Customer supports name, billing/shipping address, GSTIN/UIN and place-of-supply state/code.
- Lines support goods/services, HSN/SAC, description, quantity/unit, unit price, discount, taxable value, GST rate and optional cess. Calculations use integer minor units with explicit rounding receipts.
- Intra-state GST splits into CGST/SGST; inter-state uses IGST. Reverse charge is an explicit flag, never inferred.
- E-invoice applicability, IRN and signed QR data are never fabricated. A real provider/import integration is later scope.
- Issuance creates one sale journal: debit cash/settlement or accounts receivable; credit revenue and configured GST-output liability accounts. Cash/external settlement can be recorded immediately; credit sales enter receivables.
- Printable output includes all applicable Rule 46 fields, totals in figures, amount in words, payment details and owner declaration without claiming tax filing.

## Acceptance

Template CRUD, GSTIN/state validation, exact tax calculations, financial-year numbering, draft preview, immutable issuance, balanced journal, sale history, duplicate prevention, print escaping, owner isolation, restart/recovery and export all pass focused and full gates.

