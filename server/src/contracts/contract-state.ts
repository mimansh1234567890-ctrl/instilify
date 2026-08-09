import { ContractStatus } from '@prisma/client';

/**
 * What may follow what.
 *
 * Written down in one place rather than scattered as `if (status === …)`
 * checks, because a state machine spread across a service is one someone will
 * eventually route around — and the route around it is usually "just set the
 * status directly".
 */
export const CONTRACT_TRANSITIONS: Record<ContractStatus, ContractStatus[]> = {
  [ContractStatus.DRAFT]: [ContractStatus.PENDING_SIGNATURE, ContractStatus.TERMINATED],
  // Acceptance moves it to SIGNED, but only once both parties have accepted;
  // that rule lives in the service because it depends on the row, not the edge.
  [ContractStatus.PENDING_SIGNATURE]: [
    ContractStatus.SIGNED,
    ContractStatus.DRAFT,
    ContractStatus.TERMINATED,
  ],
  [ContractStatus.SIGNED]: [ContractStatus.ACTIVE, ContractStatus.TERMINATED, ContractStatus.DISPUTED],
  [ContractStatus.ACTIVE]: [ContractStatus.COMPLETED, ContractStatus.TERMINATED, ContractStatus.DISPUTED],
  // A dispute can end either way, so it returns to the state it interrupted.
  [ContractStatus.DISPUTED]: [ContractStatus.ACTIVE, ContractStatus.COMPLETED, ContractStatus.TERMINATED],
  // Terminal. Nothing follows these — a finished contract is amended by
  // creating a new version, never by editing the old one.
  [ContractStatus.COMPLETED]: [],
  [ContractStatus.TERMINATED]: [],
};

export function canTransition(from: ContractStatus, to: ContractStatus): boolean {
  return CONTRACT_TRANSITIONS[from].includes(to);
}
