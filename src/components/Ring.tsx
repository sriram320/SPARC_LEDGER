import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, G } from 'react-native-svg';
import { formatINR } from '../lib/money';
import { C } from '../theme';

export interface RingSegment {
  value: number;
  color: string;
}

/**
 * Donut ring with coloured segments (like the "Consumed / Expenditure /
 * Remaining" rings in the reference design). Segments are drawn as stroked
 * circle arcs; an optional `fraction` fills a single-colour progress ring.
 */
export function Ring({
  size = 104,
  stroke = 13,
  segments,
  total,
  centerTop,
  centerBottom,
  label,
  labelColor = C.ink,
}: {
  size?: number;
  stroke?: number;
  segments: RingSegment[];
  /** Full-circle value; defaults to the sum of the segments. */
  total?: number;
  centerTop: string;
  centerBottom?: string;
  label: string;
  labelColor?: string;
}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const sum = segments.reduce((a, s) => a + Math.max(0, s.value), 0);
  const full = Math.max(total ?? sum, 1);
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 3 : 0;

  const visible = segments.filter((s) => s.value > 0);
  const spans = visible.map((s) => (Math.min(s.value, full) / full) * circ);
  const arcs = visible.map((s, i) => {
      const len = Math.max(0, spans[i] - gap);
      const start = spans.slice(0, i).reduce((a, b) => a + b, 0);
      return (
        <Circle
          key={i}
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={s.color}
          strokeWidth={stroke}
          strokeLinecap="butt"
          fill="none"
          strokeDasharray={`${len} ${circ - len}`}
          strokeDashoffset={-start}
        />
      );
    });

  return (
    <View style={{ alignItems: 'center', width: size + 8 }}>
      <View style={{ width: size, height: size }}>
        <Svg width={size} height={size}>
          <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.track} strokeWidth={stroke} fill="none" />
            {arcs}
          </G>
        </Svg>
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontSize: centerTop.length > 7 ? 14 : 17, fontWeight: '800', color: C.ink }} numberOfLines={1}>
            {centerTop}
          </Text>
          {centerBottom ? <Text style={{ fontSize: 11, color: C.sub, marginTop: 1 }}>{centerBottom}</Text> : null}
        </View>
      </View>
      <Text style={{ marginTop: 6, fontSize: 13, fontWeight: '700', color: labelColor }}>{label}</Text>
    </View>
  );
}

/** Compact rupee label for ring centres: ₹950, ₹12.4k, ₹1.2L. */
export function compactINR(paise: number): string {
  const r = Math.round(paise / 100);
  const a = Math.abs(r);
  const sign = r < 0 ? '−' : '';
  if (a >= 10_000_000) return `${sign}₹${(a / 10_000_000).toFixed(1)}Cr`;
  if (a >= 100_000) return `${sign}₹${(a / 100_000).toFixed(1)}L`;
  if (a >= 10_000) return `${sign}₹${(a / 1000).toFixed(1)}k`;
  return `${sign}${formatINR(a * 100)}`;
}
