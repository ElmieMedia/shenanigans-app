export const LEGAL_REVIEW_FLAGS = [
  "Cancellation notice and any early-termination consequences",
  "Portfolio usage rights and ownership of the content created",
  "Handling of personal information of customers and staff who appear in footage (POPIA)",
  "Limitation of liability and indemnity wording",
  "Late-payment interest and debt-recovery wording",
];

export function defaultTerms(o: { months: number; price: number; currency: string; noticeDays: number; startDate: string; agency?: string }) {
  return `SOCIAL MEDIA CONTENT SERVICES AGREEMENT (DRAFT)
${o.agency ? `Between ${o.agency} (the Agency) and the Client.\n` : ""}
1. Term: ${o.months} months from ${o.startDate}.
2. Services each month: 12 short-form Reels, website management, and up to one hour of filming access at the client's premises.
3. Fee: ${o.currency} ${o.price} per month, due on the 1st of each month.
4. Cancellation: either party may cancel with ${o.noticeDays} days' written notice, after the minimum term.
5. Approval: no content is published without the client's approval.
6. Portfolio: the agency may show the finished content in its portfolio, subject to the client's agreement.

This is a starting template, not legal advice. Have it reviewed by a South African attorney before use.`;
}
