/** The small slice of Markdown the coach and library use: headings, lists, bold, italics, links, tables and [1] citations. */
import { Fragment, type ReactNode } from 'react';
import { Linking, ScrollView, View } from 'react-native';

import { Row, Text } from './kit';
import { space } from './theme';

const INLINE = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|\[S?\d+(?:,\s*S?\d+)*\]|PMID: ?\d+|https?:\/\/[^\s)]+[^\s).,;])/g;

function inline(text: string, onCite?: (ns: string[]) => void): ReactNode[] {
  return text.split(INLINE).map((t, i) => {
    if (!t) return null;
    if (/^\*\*.+\*\*$/.test(t)) return <Text key={i} bold>{t.slice(2, -2)}</Text>;
    if (/^\*.+\*$/.test(t)) return <Text key={i} style={{ fontStyle: 'italic' }}>{t.slice(1, -1)}</Text>;
    if (/^`.+`$/.test(t)) return <Text key={i}>{t.slice(1, -1)}</Text>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(t);
    if (link) return <Text key={i} tone="accent" onPress={() => void Linking.openURL(link[2]!)}>{link[1]}</Text>;
    if (/^\[S?\d/.test(t)) return <Text key={i} size="small" tone="accent" onPress={onCite ? () => onCite(t.match(/\d+/g) ?? []) : undefined}>{t}</Text>;
    if (/^PMID/.test(t)) return <Text key={i} tone="accent" onPress={() => void Linking.openURL(`https://pubmed.ncbi.nlm.nih.gov/${/\d+/.exec(t)![0]}/`)}>{t}</Text>;
    if (/^https?:/.test(t)) return <Text key={i} tone="accent" onPress={() => void Linking.openURL(t)}>{t.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}</Text>;
    return <Fragment key={i}>{t}</Fragment>;
  });
}

/** `onCite` gets every number in the tapped citation: [1, 3] gives ['1', '3']. */
export function Markdown({ text, onCite }: { text: string; onCite?: (ns: string[]) => void }) {
  const out: ReactNode[] = [];
  const lines = text.split('\n');
  let para: string[] = [];
  const flush = () => { if (para.length) { out.push(<Text key={`p${out.length}`}>{inline(para.join(' '), onCite)}</Text>); para = []; } };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const head = /^(#{1,4}) (.+)/.exec(line);
    const item = /^(\s*)(?:[-*•]|(\d+)[.)]) (.+)/.exec(line);
    if (head) { flush(); out.push(<Text key={`h${i}`} size={head[1]!.length < 2 ? 'title' : 'heading'} style={{ marginTop: space.s }}>{inline(head[2]!, onCite)}</Text>); }
    else if (item) {
      flush();
      let body = item[3]!;
      while (/^\s{2,}\S/.test(lines[i + 1] ?? '') && !/^\s*(?:[-*•]|\d+[.)]) /.test(lines[i + 1]!)) body += ` ${lines[++i]!.trim()}`;
      out.push(<Row key={`l${i}`} style={{ alignItems: 'flex-start', paddingLeft: item[1]!.length * 6 }}><Text tone="dim">{item[2] ? `${item[2]}.` : '•'}</Text><View style={{ flex: 1 }}><Text>{inline(body, onCite)}</Text></View></Row>);
    } else if (line.trim().startsWith('|')) {
      flush();
      const rows: string[][] = [];
      while ((lines[i] ?? '').trim().startsWith('|')) { const cells = lines[i++]!.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim()); if (!cells.every((x) => /^:?-+:?$/.test(x))) rows.push(cells); }
      i--;
      out.push(<ScrollView horizontal key={`t${i}`}><View style={{ gap: space.s }}>{rows.map((r, n) => <Row key={n} gap={space.m} style={{ alignItems: 'flex-start' }}>{r.map((x, k) => <View key={k} style={{ width: 150 }}><Text size="small" bold={n === 0}>{inline(x, onCite)}</Text></View>)}</Row>)}</View></ScrollView>);
    } else if (!line.trim()) flush();
    else para.push(line.trim());
  }
  flush();
  return <View style={{ gap: space.s }}>{out}</View>;
}
