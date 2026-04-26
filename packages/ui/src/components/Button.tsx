import React from 'react';
import {
  Pressable,
  PressableProps,
  StyleSheet,
  ActivityIndicator,
  View,
} from 'react-native';
import { Colors, Typography, Spacing, Radius } from '../tokens';
import { Text } from './Text';

type Variant = 'primary' | 'secondary' | 'ghost' | 'destructive';

interface ButtonProps extends Omit<PressableProps, 'style'> {
  label: string;
  variant?: Variant;
  loading?: boolean;
  scheme?: 'light' | 'dark';
}

export function Button({
  label,
  variant = 'primary',
  loading = false,
  disabled,
  scheme = 'light',
  ...props
}: ButtonProps) {
  const colors = Colors[scheme];
  const isDisabled = disabled || loading;

  const containerStyle = {
    primary: { backgroundColor: colors.accent },
    secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
    ghost: { backgroundColor: 'transparent' },
    destructive: { backgroundColor: colors.destructive },
  }[variant];

  const labelColor = {
    primary: colors.white,
    secondary: colors.text,
    ghost: colors.accent,
    destructive: colors.white,
  }[variant];

  return (
    <Pressable
      style={({ pressed }) => [
        styles.base,
        containerStyle,
        isDisabled && styles.disabled,
        pressed && styles.pressed,
      ]}
      disabled={isDisabled}
      accessibilityRole="button"
      {...props}
    >
      {loading ? (
        <ActivityIndicator color={labelColor} size="small" />
      ) : (
        <Text variant="label" color={labelColor}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 52,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing['6'],
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.8,
  },
});
