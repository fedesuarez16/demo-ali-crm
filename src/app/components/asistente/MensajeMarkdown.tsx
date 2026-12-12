'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/** Respuesta del asistente renderizada como markdown (estilo ChatGPT) */
export default function MensajeMarkdown({ texto }: { texto: string }) {
  return (
    <div className="space-y-3 break-words [&>*:first-child]:mt-0">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: (p) => <h3 className="mt-4 text-base font-semibold" {...p} />,
          h2: (p) => <h3 className="mt-4 text-base font-semibold" {...p} />,
          h3: (p) => <h4 className="mt-3 text-sm font-semibold" {...p} />,
          h4: (p) => <h4 className="mt-3 text-sm font-semibold" {...p} />,
          p: (p) => <p className="whitespace-pre-wrap" {...p} />,
          ul: (p) => <ul className="list-disc space-y-1 pl-5" {...p} />,
          ol: (p) => <ol className="list-decimal space-y-1 pl-5" {...p} />,
          a: (p) => <a className="text-primary underline" target="_blank" rel="noreferrer" {...p} />,
          blockquote: (p) => <blockquote className="border-l-2 border-border pl-3 text-muted-foreground" {...p} />,
          code: ({ className, children, ...p }) => (
            <code className={`rounded bg-muted px-1 py-0.5 font-mono text-xs ${className ?? ''}`} {...p}>
              {children}
            </code>
          ),
          pre: (p) => <pre className="overflow-x-auto rounded-lg bg-muted p-3 [&_code]:bg-transparent" {...p} />,
          table: (p) => (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs" {...p} />
            </div>
          ),
          th: (p) => <th className="border border-border bg-muted px-2 py-1 text-left font-semibold" {...p} />,
          td: (p) => <td className="border border-border px-2 py-1 align-top" {...p} />,
          hr: () => <hr className="border-border" />,
        }}
      >
        {texto}
      </ReactMarkdown>
    </div>
  );
}
