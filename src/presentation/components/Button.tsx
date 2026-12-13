import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { usePressScale } from '../hooks/usePressScale';
import { translate } from '../i18n';
import { themed } from '../theme/themed';
import { colors, MIN_TOUCH_TARGET, radius, spacing } from '../theme/tokens';
import { AppText } from './AppText';

type Variant = 'primary' | 'secondary' | 'tertiary' | 'pill';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: Variant;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({ label, onPress, variant = 'primary', disabled = false, style }: ButtonProps) {
  const filled = variant === 'primary' || variant === 'pill';
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.97);

  return (
    <Animated.View style={[animatedStyle, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={translate(label)}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        onPressIn={disabled ? undefined : onPressIn}
        onPressOut={disabled ? undefined : onPressOut}
        hitSlop={variant === 'tertiary' || variant === 'pill' ? spacing.xs : undefined}
        style={({ pressed }) => [
          styles.base,
          styles[variant],
          filled && pressed && styles.filledPressed,
          filled && disabled && styles.filledDisabled,
          !filled && pressed && styles.plainPressed,
          !filled && disabled && styles.plainDisabled,
        ]}
      >
        <AppText
          variant={variant === 'pill' ? 'buttonSm' : 'buttonMd'}
          color={filled ? 'onPrimary' : variant === 'tertiary' ? 'primary' : 'onSurface'}
        >
          {label}
        </AppText>
      </Pressable>
    </Animated.View>
  );
}

const styles = themed(() => ({
  base: { alignItems: 'center', justifyContent: 'center' },
  primary: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  secondary: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.lg - 1,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.outline,
    backgroundColor: colors.surfaceContainerLow,
  },
  tertiary: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.full,
  },
  pill: {
    minHeight: 40,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: radius.full,
    backgroundColor: colors.primary,
  },
  filledPressed: { backgroundColor: colors.primaryActive },
  filledDisabled: { backgroundColor: colors.primaryDisabled },
  plainPressed: { backgroundColor: colors.surfaceContainerHigh },
  plainDisabled: { opacity: 0.38 },
}));
