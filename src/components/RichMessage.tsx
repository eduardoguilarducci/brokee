import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";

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

function looksLikeMarkup(text: string): boolean {
  return /[`*_#|>\[\]|]/.test(text) || /<\/?[a-z][\s\S]*>/i.test(text) || /\n/.test(text);
}

export function RichMessage({ text, rich = false, className = "" }: Props) {
  if (!rich || !looksLikeMarkup(text)) {
    return <div className={`msg-plain ${className}`.trim()}>{text}</div>;
  }

  return (
    <div className={`msg-rich ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, sanitizeSchema]]}
        components={{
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
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
