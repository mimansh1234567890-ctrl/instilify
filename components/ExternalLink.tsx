import { Link } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import type { ComponentProps } from 'react';
import { Platform } from 'react-native';

/** Only absolute http(s) URLs — a bare `string` does not satisfy typed routes. */
type ExternalUrl = `http://${string}` | `https://${string}`;

export function ExternalLink(props: Omit<ComponentProps<typeof Link>, 'href'> & { href: ExternalUrl }) {
  return (
    <Link
      target="_blank"
      {...props}
      href={props.href}
      onPress={(e) => {
        if (Platform.OS !== 'web') {
          // Prevent the default behavior of linking to the default browser on native.
          e.preventDefault();
          // Open the link in an in-app browser.
          WebBrowser.openBrowserAsync(props.href);
        }
      }}
    />
  );
}
