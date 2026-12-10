import { router, Stack, useCanGoBack } from 'expo-router';
import { IconButton } from './icon-button';

// Read navigation state through the render-safe hook. Direct entries get one
// fixed fallback; normal stack entries retain iOS back and edge-swipe behavior.
export function NativeBackOptions() {
  const canGoBack = useCanGoBack();
  return (
    <Stack.Screen
      options={{
        headerLeft: canGoBack
          ? undefined
          : () => (
              <IconButton
                name="chevron-back"
                label="Back to Discover"
                onPress={() => router.replace('/discover')}
              />
            ),
      }}
    />
  );
}
