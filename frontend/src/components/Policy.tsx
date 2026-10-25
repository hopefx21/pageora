import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { FileWarning } from 'lucide-react';
import { POLICIES_REVIEWED, POLICY_LAST_UPDATED } from '../lib/site';

/**
 * Highlights a detail that needs the owner's decision or legal confirmation.
 * While policies are in draft it is clearly marked; reviewed policies must not contain any.
 */
export function Confirm({ children }: { children: ReactNode }) {
  if (POLICIES_REVIEWED) return <>{children}</>;
  return (
    <mark className="rounded bg-warning/15 px-1 py-0.5 text-ink [box-decoration-break:clone]" title="To confirm before launch">
      <span className="sr-only">To confirm before launch: </span>
      {children}
    </mark>
  );
}

export function DraftNotice({ decisions }: { decisions: string[] }) {
  if (POLICIES_REVIEWED) return null;
  return (
    <aside className="mb-10 rounded-xl border border-warning/35 bg-warning/[0.07] p-5 text-[15px]" aria-label="Draft notice">
      <p className="flex items-center gap-2 font-semibold text-warning">
        <FileWarning className="size-5" aria-hidden /> Draft for review — not legal advice
      </p>
      <p className="mt-2 text-ink-soft">
        This page was drafted to match how the Pageora website currently works. It has not been reviewed by a lawyer.
        Highlighted text needs a business decision or legal confirmation before Pageora takes real payments.
      </p>
      {decisions.length > 0 && (
        <>
          <p className="mt-3 font-medium text-ink">Open decisions:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-soft">
            {decisions.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}

export interface PolicySection {
  id: string;
  title: string;
  body: ReactNode;
}

/** Shared editorial layout for policy and help pages, with an in-page contents list. */
export function PolicyLayout({
  eyebrow,
  title,
  intro,
  sections,
  decisions = [],
  showUpdated = true,
  related,
}: {
  eyebrow: string;
  title: string;
  intro: ReactNode;
  sections: PolicySection[];
  decisions?: string[];
  showUpdated?: boolean;
  related?: { to: string; label: string }[];
}) {
  return (
    <div className="container-page">
      <header className="border-b border-ink/10 pb-8 pt-10 sm:pt-14">
        <p className="eyebrow mb-3">{eyebrow}</p>
        <h1 className="text-4xl sm:text-5xl">{title}</h1>
        <div className="mt-4 max-w-2xl text-lg text-muted">{intro}</div>
        {showUpdated && <p className="mt-4 text-sm text-muted">Last updated {POLICY_LAST_UPDATED}</p>}
      </header>

      <div className="grid gap-10 pt-10 lg:grid-cols-[220px_1fr] lg:gap-16">
        <nav aria-label="On this page" className="lg:sticky lg:top-24 lg:self-start">
          <p className="eyebrow mb-3">On this page</p>
          <ol className="space-y-2 border-l border-ink/15 pl-4 text-[15px]">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-ink-soft hover:text-brown-deep">
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
          {related && related.length > 0 && (
            <>
              <p className="eyebrow mb-3 mt-8">Related</p>
              <ul className="space-y-2 text-[15px]">
                {related.map((r) => (
                  <li key={r.to}>
                    <Link to={r.to} className="text-ink-soft underline decoration-ink/20 underline-offset-4 hover:text-brown-deep">
                      {r.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </nav>

        <article className="min-w-0 max-w-3xl">
          <DraftNotice decisions={decisions} />
          {sections.map((s) => (
            <section key={s.id} id={s.id} className="prose-pageora scroll-mt-24 border-b border-ink/10 pb-8 text-[17px] last:border-0">
              <h2>{s.title}</h2>
              {s.body}
            </section>
          ))}
        </article>
      </div>
    </div>
  );
}
