import React from 'react';
import { Text as RNText, TextProps as RNTextProps, StyleSheet } from 'react-native';
import { Typography } from '../tokens';

type Variant = 'body' | 'bodySmall' | 'caption' | 'heading' | 'subheading' | 'label';

interface TextProps extends RNTextProps {
  variant?: Variant;
  color?: string;
}

const styles = StyleSheet.create({
  body: {
    fontFamily: Typography.family.base,
    fontSize: Typography.size.base,
    fontWeight: Typography.weight.regular,
    lineHeight: Typography.size.base * Typography.lineHeight.normal,
  },
  bodySmall: {
    fontFamily: Typography.family.base,
    fontSize: Typography.size.sm,
    fontWeight: Typography.weight.regular,
    lineHeight: Typography.size.sm * Typography.lineHeight.normal,
  },
  caption: {
    fontFamily: Typography.family.base,
    fontSize: Typography.size.xs,
    fontWeight: Typography.weight.regular,
    lineHeight: Typography.size.xs * Typography.lineHeight.normal,
  },
  heading: {
    fontFamily: Typography.family.base,
    fontSize: Typography.size.xl,
    fontWeight: Typography.weight.bold,
    lineHeight: Typography.size.xl * Typography.lineHeight.tight,
  },
  subheading: {
    fontFamily: Typography.family.base,
    fontSize: Typography.size.md,
    fontWeight: Typography.weight.semibold,
    lineHeight: Typography.size.md * Typography.lineHeight.tight,
  },
  label: {
    fontFamily: Typography.family.base,
    fontSize: Typography.size.sm,
    fontWeight: Typography.weight.medium,
    lineHeight: Typography.size.sm * Typography.lineHeight.tight,
  },
});

export function Text({ variant = 'body', color, style, ...props }: TextProps) {
  return (
    <RNText
      style={[styles[variant], color ? { color } : undefined, style]}
      {...props}
    />
  );
}
