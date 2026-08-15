import { parseMoney, toMinor } from './money';

/**
 * What the app refuses to send, and why.
 *
 * Pulled out of the screen so the rules can be tested rather than reasoned
 * about. It is a courtesy check, not a control — the server enforces every one
 * of these again, because a client-side refusal is only ever an explanation.
 *
 * The messages are the ones the brand reads, so they say what to do rather than
 * what is wrong.
 */

export type ProposalDraft = {
  campaignId: string | null;
  /** As typed, in rupees. */
  amount: string;
  message: string;
};

/** The server's own floor: a bare number is not a proposal anyone can judge. */
export const MIN_MESSAGE = 10;

export function validateProposal(draft: ProposalDraft): string | null {
  if (!draft.campaignId) return 'Pick the campaign this is for.';
  if (parseMoney(draft.amount) <= 0) return 'Enter what you are offering.';
  if (draft.message.trim().length < MIN_MESSAGE) return 'Say what you would like them to make.';
  return null;
}

/**
 * The draft as the server wants it.
 *
 * The one conversion in the flow: the field is rupees because that is what a
 * brand types, and every amount past this point is integer paise.
 */
export function proposalPayload(draft: ProposalDraft, creatorId: string) {
  return {
    creatorId,
    message: draft.message.trim(),
    amount: toMinor(parseMoney(draft.amount)),
  };
}
