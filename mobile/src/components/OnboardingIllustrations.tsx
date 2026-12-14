import React from 'react';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import type { ThemePalette } from '@/theme/tokens';

interface IllustrationProps {
  colors: ThemePalette;
  size?: number;
}

export function NihonSyncMark({ colors: c, size = 84 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 96 96">
      <Defs>
        <LinearGradient id="vermilionGrad" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={c.brand} stopOpacity="1" />
          <Stop offset="1" stopColor="#B82912" stopOpacity="1" />
        </LinearGradient>
      </Defs>
      <Rect x="6" y="6" width="84" height="84" rx="24" fill="url(#vermilionGrad)" />
      <Rect
        x="13"
        y="13"
        width="70"
        height="70"
        rx="18"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.5"
      />
      <SvgText
        x="48"
        y="61"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="40"
        fontWeight="700"
      >
        日
      </SvgText>
    </Svg>
  );
}

export function ExamStructureIllustration({ colors: c, size = 220 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 240 240">
      <Circle cx="120" cy="120" r="96" fill={c.brandSoft} />
      <Circle cx="120" cy="120" r="72" fill={c.surfaceSubtle} />
      <Rect
        x="58"
        y="46"
        width="124"
        height="148"
        rx="18"
        fill={c.surface}
        stroke={c.border}
        strokeWidth="2"
      />
      <Rect x="74" y="64" width="54" height="10" rx="5" fill={c.brand} />
      <Rect x="74" y="84" width="92" height="7" rx="3.5" fill={c.surfaceSubtle} />
      <Rect x="74" y="98" width="76" height="7" rx="3.5" fill={c.surfaceSubtle} />
      {[122, 144, 166].map((y, rowIdx) => (
        <G key={y}>
          <Circle
            cx="84"
            cy={y}
            r="6"
            fill={rowIdx === 0 ? c.brand : 'none'}
            stroke={rowIdx === 0 ? c.brand : c.border}
            strokeWidth="2"
          />
          <Circle
            cx="106"
            cy={y}
            r="6"
            fill={rowIdx === 1 ? c.brand : 'none'}
            stroke={rowIdx === 1 ? c.brand : c.border}
            strokeWidth="2"
          />
          <Circle
            cx="128"
            cy={y}
            r="6"
            fill={rowIdx === 2 ? c.brand : 'none'}
            stroke={rowIdx === 2 ? c.brand : c.border}
            strokeWidth="2"
          />
          <Rect x="144" y={y - 3.5} width="22" height="7" rx="3.5" fill={c.surfaceSubtle} />
        </G>
      ))}
      <Circle cx="178" cy="64" r="24" fill={c.brand} />
      <Circle cx="178" cy="64" r="14" fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
      <Line x1="178" y1="64" x2="178" y2="56" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
      <Line x1="178" y1="64" x2="184" y2="68" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

const WAVE_BARS: [number, number][] = [
  [108, 14],
  [120, 28],
  [132, 20],
  [144, 34],
  [156, 24],
  [168, 16],
  [180, 22],
];

export function ListeningFuriganaIllustration({ colors: c, size = 220 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 240 240">
      <Circle cx="120" cy="120" r="96" fill={c.brandSoft} />
      <Rect
        x="42"
        y="62"
        width="156"
        height="72"
        rx="20"
        fill={c.surface}
        stroke={c.border}
        strokeWidth="2"
      />
      <Circle cx="76" cy="98" r="18" fill={c.brand} />
      <Path d="M72 90 L85 98 L72 106 Z" fill="#FFFFFF" />
      {WAVE_BARS.map(([x, h], idx) => (
        <Rect
          key={x}
          x={x}
          y={98 - h / 2}
          width="6"
          height={h}
          rx="3"
          fill={idx < 4 ? c.brand : c.border}
        />
      ))}
      <Rect
        x="58"
        y="148"
        width="124"
        height="46"
        rx="14"
        fill={c.surface}
        stroke={c.border}
        strokeWidth="2"
      />
      <SvgText x="120" y="164" textAnchor="middle" fill={c.brand} fontSize="10" fontWeight="600">
        にほんご
      </SvgText>
      <SvgText x="120" y="183" textAnchor="middle" fill={c.inkPrimary} fontSize="18" fontWeight="600">
        日本語
      </SvgText>
    </Svg>
  );
}

export function MasteryScorecardIllustration({ colors: c, size = 220 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 240 240">
      <Circle cx="120" cy="120" r="96" fill={c.brandSoft} />
      <Rect
        x="48"
        y="50"
        width="144"
        height="140"
        rx="22"
        fill={c.surface}
        stroke={c.border}
        strokeWidth="2"
      />
      <Circle cx="120" cy="106" r="34" fill="none" stroke={c.surfaceSubtle} strokeWidth="9" />
      <Circle
        cx="120"
        cy="106"
        r="34"
        fill="none"
        stroke={c.brand}
        strokeWidth="9"
        strokeDasharray="170 214"
        strokeLinecap="round"
        rotation="-90"
        origin="120, 106"
      />
      <SvgText x="120" y="112" textAnchor="middle" fill={c.inkPrimary} fontSize="20" fontWeight="700">
        180
      </SvgText>
      <Rect x="64" y="156" width="32" height="14" rx="7" fill={c.brandSoft} />
      <Rect x="104" y="156" width="32" height="14" rx="7" fill={c.successSoft} />
      <Rect x="144" y="156" width="32" height="14" rx="7" fill={c.brandSoft} />
      <Circle cx="176" cy="64" r="20" fill={c.brand} />
      <SvgText x="176" y="70" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="700">
        合
      </SvgText>
    </Svg>
  );
}
