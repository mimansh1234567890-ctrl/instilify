import * as LocalAuthentication from 'expo-local-authentication';
import { getItem, setItem } from './storage';

const BIOMETRIC_ENABLED_KEY = 'instilify.biometricEnabled';

export async function isBiometricAvailable(): Promise<boolean> {
  const compatible = await LocalAuthentication.hasHardwareAsync();
  if (!compatible) return false;
  const enrolled = await LocalAuthentication.isEnrolledAsync();
  return enrolled;
}

export async function getBiometricType(): Promise<'face' | 'fingerprint' | null> {
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
  if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return 'face';
  if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return 'fingerprint';
  return null;
}

export async function authenticateWithBiometric(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({
    promptMessage: 'Sign in to Instilify',
    fallbackLabel: 'Use Password',
    disableDeviceFallback: false,
    cancelLabel: 'Cancel',
  });
  return result.success;
}

export async function isBiometricEnabled(): Promise<boolean> {
  const val = await getItem(BIOMETRIC_ENABLED_KEY);
  return val === 'true';
}

export async function setBiometricEnabled(enabled: boolean): Promise<void> {
  await setItem(BIOMETRIC_ENABLED_KEY, enabled ? 'true' : 'false');
}
