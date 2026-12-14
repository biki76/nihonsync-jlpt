import React from 'react';
import Svg, { ClipPath, Defs, G, Path, Polygon } from 'react-native-svg';

interface NihonSyncMarkProps {
  size?: number;
  variant?: 'light' | 'dark' | 'mono-dark' | 'mono-light';
}

const LOOP_PATH =
  'M 140.35 174.00 L 72.48 174.00 A 54.00 54.00 0 1 1 72.48 66.00 L 80.33 66.00 A 28.08 28.08 0 0 1 100.19 74.22 L 144.44 118.47';

const CUT_POLYGON =
  '-15.00,-15.00 255.00,-15.00 255.00,144.30 84.73,144.30 168.43,228.00 -15.00,228.00';

export function NihonSyncMark({ size = 48, variant = 'light' }: NihonSyncMarkProps) {
  const leftColor =
    variant === 'dark'
      ? '#FAF8F4'
      : variant === 'mono-light'
      ? '#FFFFFF'
      : '#0F172A';

  const rightColor =
    variant === 'mono-dark'
      ? '#0F172A'
      : variant === 'mono-light'
      ? '#FFFFFF'
      : '#E04F33';

  return (
    <Svg width={size} height={size} viewBox="0 0 240 240" fill="none">
      <Defs>
        <ClipPath id="ns-cut-left">
          <Polygon points={CUT_POLYGON} />
        </ClipPath>
      </Defs>
      <G clipPath="url(#ns-cut-left)">
        <Path
          d={LOOP_PATH}
          stroke={leftColor}
          strokeWidth={25.92}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>
      <G rotation={180} origin="120, 120" clipPath="url(#ns-cut-left)">
        <Path
          d={LOOP_PATH}
          stroke={rightColor}
          strokeWidth={25.92}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>
    </Svg>
  );
}
