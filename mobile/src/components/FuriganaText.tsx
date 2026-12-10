import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

type Segment =
  | { kind: 'text'; text: string; underline: boolean }
  | { kind: 'ruby'; base: string; reading: string; underline: boolean }
  | { kind: 'break' };

interface FuriganaTextProps {
  html: string;
  showFurigana: boolean;
  fontSize?: number;
  textColor: string;
  furiganaColor: string;
  underlineColor?: string;
}

function decodeEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function parseRubyHtml(input: string): Segment[] {
  const cleaned = input
    .replace(/<rp>.*?<\/rp>/gi, '')
    .replace(/<\/?(p|div|span)[^>]*>/gi, '')
    .trim();

  const segments: Segment[] = [];
  const tokenRegex =
    /(<br\s*\/?>)|(<u[^>]*>[\s\S]*?<\/u>)|(<ruby[^>]*>[\s\S]*?<\/ruby>)/gi;

  const parseChunk = (chunk: string, underline: boolean) => {
    const rubyRegex = /<ruby[^>]*>([\s\S]*?)<\/ruby>/gi;
    let cursor = 0;
    let match: RegExpExecArray | null = rubyRegex.exec(chunk);
    while (match !== null) {
      if (match.index > cursor) {
        const plain = decodeEntities(chunk.slice(cursor, match.index).replace(/<[^>]+>/g, ''));
        if (plain) segments.push({ kind: 'text', text: plain, underline });
      }
      const inner = match[1] ?? '';
      const rtMatch = /<rt[^>]*>([\s\S]*?)<\/rt>/i.exec(inner);
      const reading = decodeEntities((rtMatch?.[1] ?? '').replace(/<[^>]+>/g, ''));
      const base = decodeEntities(
        inner.replace(/<rt[^>]*>[\s\S]*?<\/rt>/gi, '').replace(/<[^>]+>/g, '')
      );
      if (base) {
        segments.push({ kind: 'ruby', base, reading, underline });
      }
      cursor = match.index + match[0].length;
      match = rubyRegex.exec(chunk);
    }
    if (cursor < chunk.length) {
      const rest = decodeEntities(chunk.slice(cursor).replace(/<[^>]+>/g, ''));
      if (rest) segments.push({ kind: 'text', text: rest, underline });
    }
  };

  let lastIdx = 0;
  let m: RegExpExecArray | null = tokenRegex.exec(cleaned);
  while (m !== null) {
    if (m.index > lastIdx) {
      parseChunk(cleaned.slice(lastIdx, m.index), false);
    }
    if (m[1]) {
      segments.push({ kind: 'break' });
    } else if (m[2]) {
      const inner = m[2].replace(/^<u[^>]*>/i, '').replace(/<\/u>$/i, '');
      parseChunk(inner, true);
    } else if (m[3]) {
      parseChunk(m[3], false);
    }
    lastIdx = m.index + m[0].length;
    m = tokenRegex.exec(cleaned);
  }

  if (lastIdx < cleaned.length) {
    parseChunk(cleaned.slice(lastIdx), false);
  }
  return segments;
}

export function FuriganaText({
  html,
  showFurigana,
  fontSize = 18,
  textColor,
  furiganaColor,
  underlineColor,
}: FuriganaTextProps) {
  const segments = useMemo(() => parseRubyHtml(html), [html]);
  const rtSize = Math.max(10, Math.round(fontSize * 0.58));
  const rtLineHeight = Math.round(rtSize * 1.25);
  const baseLineHeight = Math.round(fontSize * 1.35);

  return (
    <View style={styles.container}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'break') {
          return <View key={`br-${idx}`} style={styles.lineBreak} />;
        }

        if (seg.kind === 'ruby') {
          return (
            <View
              key={`rb-${idx}`}
              style={[
                styles.rubyBox,
                seg.underline && {
                  borderBottomWidth: 2,
                  borderBottomColor: underlineColor ?? textColor,
                },
              ]}
            >
              <Text
                accessibilityElementsHidden={!showFurigana}
                style={[
                  styles.rtText,
                  {
                    fontSize: rtSize,
                    lineHeight: rtLineHeight,
                    color: furiganaColor,
                    opacity: showFurigana ? 1 : 0,
                  },
                ]}
              >
                {seg.reading}
              </Text>
              <Text style={{ fontSize, lineHeight: baseLineHeight, color: textColor }}>
                {seg.base}
              </Text>
            </View>
          );
        }

        return (
          <View
            key={`tx-${idx}`}
            style={[
              styles.plainBox,
              seg.underline && {
                borderBottomWidth: 2,
                borderBottomColor: underlineColor ?? textColor,
              },
            ]}
          >
            <Text style={{ fontSize: rtSize, lineHeight: rtLineHeight, opacity: 0 }}> </Text>
            <Text style={{ fontSize, lineHeight: baseLineHeight, color: textColor }}>
              {seg.text}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' },
  rubyBox: { alignItems: 'center', marginBottom: 4, paddingBottom: 1 },
  plainBox: { marginBottom: 4, paddingBottom: 1 },
  rtText: { fontWeight: '600', includeFontPadding: false },
  lineBreak: { width: '100%', height: 8 },
});
