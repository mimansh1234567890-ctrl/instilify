/**
 * MiniChart — lightweight sparkline chart using pure RN views.
 * No external chart library needed. Renders bars or line sparklines.
 */
import React from 'react';
import { View, Text, StyleSheet, Dimensions } from 'react-native';
import { palette, alpha, radius, spacing } from '@/constants/theme';

type BarChartProps = {
  data: number[];
  color?: string;
  height?: number;
  labels?: string[];
  showValues?: boolean;
};

export function BarChart({ data, color = palette.primary, height = 120, labels, showValues }: BarChartProps) {
  const max = Math.max(...data, 1);
  const barCount = data.length;

  return (
    <View style={[s.barContainer, { height }]}>
      {data.map((val, i) => {
        const barH = (val / max) * (height - 24);
        const isMax = val === max;
        return (
          <View key={i} style={s.barCol}>
            {showValues ? (
              <Text style={[s.barValue, isMax && { color }]}>{val > 999 ? `${(val / 1000).toFixed(1)}K` : val}</Text>
            ) : null}
            <View style={[s.bar, { height: barH, backgroundColor: alpha(color, isMax ? 0.9 : 0.3), borderRadius: 4 }]} />
            {labels ? <Text style={s.barLabel}>{labels[i]}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

type SparklineProps = {
  data: number[];
  color?: string;
  height?: number;
  width?: number;
  filled?: boolean;
};

export function Sparkline({ data, color = palette.mint, height = 40, width: propWidth, filled }: SparklineProps) {
  const screenW = Dimensions.get('window').width;
  const w = propWidth || screenW - 40;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const step = w / Math.max(data.length - 1, 1);

  // Build points as array of positions
  const points = data.map((val, i) => ({
    x: i * step,
    y: height - ((val - min) / range) * (height - 4),
  }));

  return (
    <View style={[s.sparkContainer, { height, width: w }]}>
      {/* Line segments */}
      {points.map((pt, i) => {
        if (i === 0) return null;
        const prev = points[i - 1];
        const dx = pt.x - prev.x;
        const dy = pt.y - prev.y;
        const length = Math.sqrt(dx * dx + dy * dy);
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        return (
          <View
            key={`line-${i}`}
            style={[
              s.sparkLine,
              {
                width: length,
                backgroundColor: color,
                left: prev.x,
                top: prev.y,
                transform: [{ rotate: `${angle}deg` }],
              },
            ]}
          />
        );
      })}

      {/* Dots at each point */}
      {points.map((pt, i) => (
        <View
          key={`dot-${i}`}
          style={[
            s.sparkDot,
            {
              left: pt.x - 3,
              top: pt.y - 3,
              backgroundColor: i === points.length - 1 ? color : 'transparent',
              borderColor: color,
              borderWidth: i === points.length - 1 ? 0 : 1.5,
            },
          ]}
        />
      ))}
    </View>
  );
}

type StatCardProps = {
  label: string;
  value: string;
  change?: string;
  changePositive?: boolean;
  sparkData?: number[];
  color?: string;
};

export function StatCard({ label, value, change, changePositive = true, sparkData, color = palette.primary }: StatCardProps) {
  return (
    <View style={s.statCard}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, { color }]}>{value}</Text>
      {change ? (
        <View style={[s.changeBadge, { backgroundColor: alpha(changePositive ? palette.mint : palette.danger, 0.1) }]}>
          <Text style={[s.changeText, { color: changePositive ? palette.mint : palette.danger }]}>
            {changePositive ? '↑' : '↓'} {change}
          </Text>
        </View>
      ) : null}
      {sparkData ? (
        <View style={{ marginTop: spacing.sm }}>
          <Sparkline data={sparkData} color={color} height={28} width={100} />
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  barContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  bar: {
    width: '80%',
    minHeight: 4,
  },
  barValue: {
    fontSize: 9,
    fontWeight: '700',
    color: palette.textDim,
    marginBottom: 2,
  },
  barLabel: {
    fontSize: 9,
    color: palette.textGhost,
    marginTop: spacing.xs,
  },
  sparkContainer: {
    position: 'relative',
  },
  sparkLine: {
    position: 'absolute',
    height: 2,
    transformOrigin: 'left center',
  },
  sparkDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statCard: {
    flex: 1,
    backgroundColor: palette.surfaceRaised,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: palette.border,
  },
  statLabel: {
    fontSize: 11,
    color: palette.textDim,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '800',
    marginTop: spacing.xs,
  },
  changeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
    marginTop: spacing.xs,
  },
  changeText: {
    fontSize: 10,
    fontWeight: '700',
  },
});
