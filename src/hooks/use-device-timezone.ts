import { useCallback, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { detectedTimezone } from '@/features/onboarding/validation';

// Detection only: never writes account preferences or moves historical dates.
export function useDeviceTimezone() {
  const [timezone, setTimezone] = useState(detectedTimezone);
  useFocusEffect(
    useCallback(() => {
      setTimezone(detectedTimezone());
      const subscription = AppState.addEventListener('change', (state) => {
        if (state === 'active') setTimezone(detectedTimezone());
      });
      return () => subscription.remove();
    }, []),
  );
  return timezone;
}
