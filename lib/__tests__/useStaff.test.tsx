import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

let mockRole: string | undefined;
jest.mock('../auth', () => ({ useAuth: () => ({ user: mockRole ? { role: mockRole } : null }) }));

import { useStaff } from '../useStaff';

/**
 * The app offering a control the server will refuse is the failure this
 * prevents — the same reason `useRole` exists. It is not an authorisation
 * boundary; `server/src/operations/staff.guard.ts` is.
 */
function Probe() {
  const s = useStaff();
  return <Text>{`${s.level}|${s.isStaff}|${s.canRead}|${s.canOperate}|${s.canReplayWebhooks}`}</Text>;
}

const read = () => screen.getByText(/\|/).props.children as string;

describe('useStaff', () => {
  it.each([
    ['CREATOR', 'null|false|false|false|false'],
    ['BRAND', 'null|false|false|false|false'],
    ['AGENCY', 'null|false|false|false|false'],
    ['ADMIN', 'OPERATOR|true|true|true|false'],
    ['SUPER_ADMIN', 'SUPER_ADMIN|true|true|true|true'],
  ])('grades %s correctly', async (role, expected) => {
    mockRole = role;
    await render(<Probe />);
    expect(read()).toBe(expected);
  });

  it('treats a signed-out visitor as not staff', async () => {
    mockRole = undefined;
    await render(<Probe />);
    expect(read()).toBe('null|false|false|false|false');
  });

  it('does not let ADMIN replay a webhook, which the server reserves for SUPER_ADMIN', async () => {
    // Named on its own because it is the one place the two levels differ, and
    // an off-by-one in RANK would otherwise pass every other assertion here.
    mockRole = 'ADMIN';
    await render(<Probe />);
    expect(read()).toContain('|false');
    expect(read().endsWith('|false')).toBe(true);
  });
});
