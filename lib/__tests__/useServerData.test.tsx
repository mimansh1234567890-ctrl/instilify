import { render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { useServerData } from '../useServerData';

/**
 * A failed request must not look like an empty account.
 *
 * The creator dashboard rendered its fallback — zeros — for every failure
 * mode, so a creator whose session had lapsed read "₹0 held for you" off the
 * one screen that exists to tell them otherwise. ₹1,425 was funded and held
 * for them at the time, and every request on the page was answering 401 with
 * nothing on screen saying so.
 *
 * The hook cannot stop a caller rendering the fallback. It can make the
 * difference impossible to miss, which is what `loaded` is for.
 */

const authError = Object.assign(new Error('Unauthorized'), { isAuthFailure: true, status: 401 });
const networkError = Object.assign(new Error('Cannot reach the server'), { isAuthFailure: false, status: 0 });

const FALLBACK = { heldForYou: 0 };

/** Renders the hook's answer, so the assertions read the way a screen does. */
function Probe({ fetcher }: { fetcher: () => Promise<{ heldForYou: number }> }) {
  const { data, source, loaded } = useServerData(fetcher, FALLBACK);
  return <Text>{`${source}|${loaded}|${data.heldForYou}`}</Text>;
}

const readout = () => screen.getByText(/^(loading|server|offline|expired)\|/).props.children as string;

describe('useServerData', () => {
  it('reports server and marks the value loaded when the request succeeds', async () => {
    await render(<Probe fetcher={async () => ({ heldForYou: 142500 })} />);
    await waitFor(() => expect(readout()).toBe('server|true|142500'));
  });

  it('reports expired, not offline, when the server rejects the session', async () => {
    await render(<Probe fetcher={async () => { throw authError; }} />);
    await waitFor(() => expect(readout()).toBe('expired|false|0'));
  });

  it('reports offline when the server was never reached', async () => {
    await render(<Probe fetcher={async () => { throw networkError; }} />);
    await waitFor(() => expect(readout()).toBe('offline|false|0'));
  });

  it('is not loaded while the request is still in flight', async () => {
    await render(<Probe fetcher={() => new Promise(() => {})} />);
    expect(readout()).toBe('loading|false|0');
  });
});
