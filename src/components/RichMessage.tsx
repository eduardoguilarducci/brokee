import { memo, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import type { PluggableList } from "unified";

type Props = {
  text: string;
  /** Plain text for user bubbles; rich markdown/HTML for agent. */
  rich?: boolean;
  className?: string;
};

/** Allow common formatting + tables while stripping scripts/events. */
const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames || []),
    "table",
    "thead",
    "tbody",
    "tr",
    "th",
    "td",
    "hr",
    "details",
    "summary",
  ],
  attributes: {
    ...defaultSchema.attributes,
    table: ["className", "align"],
    th: ["align", "colSpan", "rowSpan"],
    td: ["align", "colSpan", "rowSpan"],
    code: [...(defaultSchema.attributes?.code || []), "className"],
    a: [...(defaultSchema.attributes?.a || []), "href", "title", "target", "rel"],
  },
};

const remarkPlugins: PluggableList = [remarkGfm];
const rehypePluginsFull: PluggableList = [rehypeRaw, [rehypeSanitize, sanitizeSchema]];
const rehypePluginsSafe: PluggableList = [[rehypeSanitize, sanitizeSchema]];

function looksLikeMarkup(text: string): boolean {
  return /[`*_#|>\[\]|]/.test(text) || /<\/?[a-z][\s\S]*>/i.test(text) || /\n/.test(text);
}

function looksLikeHtml(text: string): boolean {
  return /<\/?[a-z][\s\S]*>/i.test(text);
}

const markdownComponents: Components = {
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      onClick={(e) => {
        e.preventDefault();
        if (href) void window.companion?.openExternal?.(href);
      }}
    >
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="md-table-wrap">
      <table>{children}</table>
    </div>
  ),
};

function RichMessageInner({ text, rich = false, className = "" }: Props) {
  const rehypePlugins = useMemo(
    () => (looksLikeHtml(text) ? rehypePluginsFull : rehypePluginsSafe),
    [text],
  );

  if (!rich || !looksLikeMarkup(text)) {
    return <div className={`msg-plain ${className}`.trim()}>{text}</div>;
  }

  return (
    <div className={`msg-rich ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={markdownComponents}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

export const RichMessage = memo(RichMessageInner);
