import React from 'react';
import { View, Image, StyleSheet } from 'react-native';
import { Colors, Typography, Radius } from '../tokens';
import { Text } from './Text';

type Size = 'sm' | 'md' | 'lg' | 'xl';

interface AvatarProps {
  uri?: string;
  name: string;
  size?: Size;
  scheme?: 'light' | 'dark';
}

const sizeMap: Record<Size, number> = {
  sm: 32,
  md: 40,
  lg: 48,
  xl: 80,
};

const fontSizeMap: Record<Size, number> = {
  sm: 13,
  md: 16,
  lg: 19,
  xl: 32,
};

function initials(name: string): string {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

export function Avatar({ uri, name, size = 'md', scheme = 'light' }: AvatarProps) {
  const dim = sizeMap[size];
  const colors = Colors[scheme];

  return (
    <View
      style={[
        styles.container,
        { width: dim, height: dim, borderRadius: Radius.full, backgroundColor: colors.accentLight },
      ]}
    >
      {uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFill} borderRadius={Radius.full} />
      ) : (
        <Text
          style={{
            fontFamily: Typography.family.base,
            fontSize: fontSizeMap[size],
            fontWeight: Typography.weight.semibold,
            color: colors.accent,
          }}
        >
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
