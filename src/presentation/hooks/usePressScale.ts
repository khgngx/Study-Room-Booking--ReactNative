import { useCallback } from 'react';
import { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

const SPRING_CONFIG = {
  damping: 18,
  stiffness: 320,
  mass: 0.6,
};

/**
 * UI-thread Reanimated spring press scale for interactive M3 buttons, chips and cards.
 */
export function usePressScale(pressedScale = 0.97) {
  const scale = useSharedValue(1);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  const onPressIn = useCallback(() => {
    scale.set(withSpring(pressedScale, SPRING_CONFIG));
  }, [pressedScale, scale]);

  const onPressOut = useCallback(() => {
    scale.set(withSpring(1, SPRING_CONFIG));
  }, [scale]);

  return { animatedStyle, onPressIn, onPressOut };
}
