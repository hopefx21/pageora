import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { ButtonLink } from '../components/ui';

export default function About() {
  useDocumentMeta(
    'About Pageora',
    'Pageora is a Ghana-first digital publishing business that publishes its own ebooks and selected independent authors under written agreements.',
  );
  return (
    <div>
      <section className="border-b border-ink/10">
        <div className="container-page py-14 sm:py-24">
          <p className="eyebrow mb-4">About Pageora</p>
          <h1 className="max-w-4xl text-4xl leading-[1.08] sm:text-6xl">
            Useful knowledge and compelling stories, <em className="italic text-brown-deep">easier to find and easier to read.</em>
          </h1>
        </div>
      </section>

      <div className="container-page grid gap-12 py-14 lg:grid-cols-[1fr_1.5fr] lg:gap-20">
        <aside className="lg:pt-2">
          <p className="font-serif text-2xl italic leading-snug text-ink-soft sm:text-3xl">“Every page opens a new world.”</p>
          <dl className="mt-10 space-y-5 border-t border-ink/10 pt-6 text-[15px]">
            <div>
              <dt className="eyebrow">Where we start</dt>
              <dd className="mt-1 text-ink-soft">Ghana, with prices in Ghana cedis (GH₵)</dd>
            </div>
            <div>
              <dt className="eyebrow">What we sell</dt>
              <dd className="mt-1 text-ink-soft">Ebooks, delivered as downloads to your Pageora library</dd>
            </div>
            <div>
              <dt className="eyebrow">Who we publish</dt>
              <dd className="mt-1 text-ink-soft">Our own titles, and selected independent authors under written agreements</dd>
            </div>
          </dl>
        </aside>

        <div className="prose-pageora text-[17px]">
          <p className="!text-xl !leading-relaxed text-ink">
            Pageora is a digital publishing business that begins in Ghana. We write, edit and publish our own ebooks, and we sell a small
            number of carefully chosen titles by independent authors.
          </p>

          <h2>What we publish</h2>
          <p>
            Practical guides you can act on — money, work and small business — alongside fiction and writing about culture and ideas.
            Before a book goes on sale, it must be complete, edited and proofread, with the right to sell it confirmed in writing.
          </p>

          <h2>How buying works</h2>
          <p>
            You create a free account, choose your books and pay on our payment partner's secure checkout. Pageora never sees or stores
            card details. As soon as the payment is confirmed, the book appears in your library, where you can download it again
            whenever you need it.
          </p>

          <h2>Working with independent authors</h2>
          <p>
            Pageora is not an open self-publishing platform. We read submissions personally and publish only after both sides sign an
            agreement covering rights, territory, pricing and royalties. Sending us a manuscript never transfers your rights to us and
            doesn't guarantee publication.
          </p>

          <h2>What we won't do</h2>
          <ul>
            <li>Invent reviews, sales figures or endorsements.</li>
            <li>Use fake scarcity or pressure tactics.</li>
            <li>Sell any book we don't have the right to sell.</li>
          </ul>

          <h2>A note on what you see today</h2>
          <p>
            Pageora is preparing its first releases. Titles marked <strong>“Demonstration title”</strong> show how the store works; they
            are examples, not books for sale.
          </p>

          <div className="mt-10 flex flex-wrap gap-3">
            <ButtonLink to="/books">Browse the catalogue</ButtonLink>
            <ButtonLink to="/contact" variant="secondary">Get in touch</ButtonLink>
          </div>
        </div>
      </div>
    </div>
  );
}
