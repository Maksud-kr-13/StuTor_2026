import { Text, StyleSheet, type StyleProp, type TextStyle } from "react-native";

import { parseTiraInline, parseTiraMarkdown } from "@/lib/tira-markdown";

type TiraMarkdownProps = {
  content: string;
  style?: StyleProp<TextStyle>;
};

export function TiraMarkdown({ content, style }: TiraMarkdownProps) {
  const blocks = parseTiraMarkdown(content);

  return (
    <Text style={style} selectable>
      {blocks.map((block, index) => {
        const lineBreak = index > 0 ? "\n" : "";
        if (block.kind === "blank") {
          return <Text key={`blank-${index}`}>{lineBreak}</Text>;
        }

        const prefix = block.kind === "ordered"
          ? `${block.marker} `
          : block.kind === "bullet"
            ? "• "
            : "";
        const lineStyle = block.kind === "heading" ? styles.heading : undefined;

        return (
          <Text key={`line-${index}`} style={lineStyle}>
            {lineBreak}
            {prefix ? <Text style={styles.listMarker}>{prefix}</Text> : null}
            {parseTiraInline(block.text).map((token, tokenIndex) => (
              <Text
                key={`token-${index}-${tokenIndex}`}
                style={[
                  token.bold ? styles.bold : null,
                  token.italic ? styles.italic : null,
                  token.code ? styles.code : null,
                ]}
              >
                {token.text}
              </Text>
            ))}
          </Text>
        );
      })}
    </Text>
  );
}

const styles = StyleSheet.create({
  bold: { fontWeight: "900" },
  italic: { fontStyle: "italic" },
  code: { fontFamily: "monospace" },
  heading: { fontWeight: "900" },
  listMarker: { fontWeight: "800" },
});
