/**
 * The sentences the agency screens print underneath their numbers.
 *
 * They live here because they are read by people, not by callers, and both of
 * them once ended with "Currency is paise." — a note about the shape of the
 * payload, sitting directly beneath figures the client renders as rupees. On
 * the billing screen it appeared two lines above "₹885". The amounts in the
 * response are still paise; that is a fact about this API, and it belongs in
 * this comment rather than in a caption.
 */
export const AGENCY_SCOPE = {
  /**
   * Said outright rather than left for the reader to assume.
   *
   * These are the agency's own campaigns. A creator this agency represents who
   * is booked directly by a brand is not counted here, because nothing in the
   * data ties that work to the agency.
   */
  dashboard: 'Campaigns run by this organisation.',

  billing:
    'Invoices raised or received by members of this organisation. ' +
    'Totals count only invoices this organisation raised.',
} as const;
