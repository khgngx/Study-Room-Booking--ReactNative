import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable } from 'react-native';
import Animated from 'react-native-reanimated';

import { usePressScale } from '../hooks/usePressScale';
import { translate } from '../i18n';
import { themed } from '../theme/themed';
import { colors, radius, spacing } from '../theme/tokens';
import { AppText } from './AppText';

interface ChipProps {
  label: string;
  selected: boolean;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  disabled?: boolean;
  /** Fills tonal secondary when selected; for on/off toggles rather than a choice among options. */
  toggle?: boolean;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export const Chip = memo(function Chip({ label, selected, onPress, icon, disabled = false, toggle = false }: ChipProps) {
  const on = toggle && selected;
  const { animatedStyle, onPressIn, onPressOut } = usePressScale(0.96);
  const textColor = on ? 'onSecondaryContainer' : selected ? 'onPrimaryContainer' : 'onSurface';

  return (
    <AnimatedPressable
      accessibilityLabel={translate(label)}
      accessibilityState={toggle ? { checked: selected, disabled } : { selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      onPressIn={disabled ? undefined : onPressIn}
      onPressOut={disabled ? undefined : onPressOut}
      hitSlop={spacing.xs}
      accessibilityRole={toggle ? 'switch' : 'button'}
      style={[
        styles.chip,
        selected && (on ? styles.toggledOn : styles.selected),
        disabled && styles.disabled,
        animatedStyle,
      ]}
    >
      {icon ? <Ionicons name={icon} size={16} color={colors[textColor]} /> : null}
      <AppText variant="buttonSm" color={textColor}>
        {label}
      </AppText>
    </AnimatedPressable>
  );
});

const styles = themed(() => ({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + spacing.xxs,
    height: 40,
    paddingHorizontal: spacing.base,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerLow,
  },
  selected: { borderColor: colors.primaryContainer, backgroundColor: colors.primaryContainer },
  toggledOn: { borderColor: colors.secondaryContainer, backgroundColor: colors.secondaryContainer },
  disabled: { opacity: 0.38 },
}));
