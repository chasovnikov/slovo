import React from 'react';
import { TextInput, TextInputProps, StyleSheet, View } from 'react-native';
import { Colors, Typography, Spacing, Radius } from '../tokens';
import { Text } from './Text';

interface InputProps extends TextInputProps {
  label?: string;
  hint?: string;
  error?: string;
  scheme?: 'light' | 'dark';
}

export function Input({ label, hint, error, scheme = 'light', style, ...props }: InputProps) {
  const colors = Colors[scheme];

  return (
    <View style={styles.wrapper}>
      {label && (
        <Text variant="label" color={colors.textSecondary} style={styles.label}>
          {label}
        </Text>
      )}
      <TextInput
        style={[
          styles.input,
          {
            backgroundColor: colors.surface,
            color: colors.text,
            borderColor: error ? colors.destructive : colors.border,
            fontFamily: Typography.family.base,
            fontSize: Typography.size.base,
          },
          style,
        ]}
        placeholderTextColor={colors.textSecondary}
        {...props}
      />
      {(hint || error) && (
        <Text
          variant="caption"
          color={error ? colors.destructive : colors.textSecondary}
          style={styles.hint}
        >
          {error ?? hint}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: Spacing['1'],
  },
  label: {
    marginBottom: Spacing['1'],
  },
  input: {
    height: 52,
    borderRadius: Radius.sm,
    borderWidth: 1,
    paddingHorizontal: Spacing['4'],
  },
  hint: {
    marginTop: Spacing['1'],
  },
});
