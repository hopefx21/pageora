import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { DOWNLOAD_LINK_MINUTES } from '../lib/site';
import { ButtonLink } from '../components/ui';

interface QA {
  q: string;
  a: ReactNode;
}
interface Group {
  id: string;
  title: string;
  items: QA[];
}

const L = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="text-brown-deep underline underline-offset-2">{children}</Link>
);

const GROUPS: Group[] = [
  {
    id: 'account',
    title: 'Your account',
    items: [
      {
        q: 'Do I need an account to buy?',
        a: <>Yes. Your account keeps your purchases together in one library so you can download them again later. <L to="/signup">Creating one</L> is free and needs only your name, email and a password.</>,
      },
      {
        q: "I signed up but can't sign in",
        a: <>Check your inbox (and spam folder) for a confirmation email and open the link in it. You can sign in once your email is confirmed.</>,
      },
      {
        q: 'I forgot my password',
        a: <>Use <L to="/forgot-password">Forgot password</L> on the sign-in page. We'll email you a secure link to choose a new one. The link expires after a short time; if it does, request another.</>,
      },
      {
        q: "I can't get into my email any more",
        a: <>We can't move purchases to a different email address automatically. <L to="/contact?topic=other">Contact us</L> from your new address with your name and any order numbers, and we'll help confirm the account is yours.</>,
      },
      {
        q: 'How do I delete my account or get a copy of my data?',
        a: <><L to="/contact?topic=other">Send us a request</L>. Our <L to="/privacy">privacy notice</L> explains what we hold and why some order records must be kept.</>,
      },
    ],
  },
  {
    id: 'buying',
    title: 'Buying ebooks',
    items: [
      {
        q: 'How do I buy a book?',
        a: <>Open a book and choose <strong>Buy now</strong>, or add several to your cart. On the checkout page you'll see the final price confirmed from our catalogue. Choose <strong>Pay</strong> to go to our payment partner's secure page, pay with Mobile Money or card, and you'll be brought back to Pageora.</>,
      },
      {
        q: 'What currency are prices in?',
        a: <>All prices are in Ghana cedis (GH₵). The price you pay is the one shown on the checkout page.</>,
      },
      {
        q: 'Does Pageora see my card details?',
        a: <>No. Payments are made on the payment partner's own checkout page. Pageora receives only the result — whether the payment succeeded, the amount and a reference — never your card number or PIN.</>,
      },
      {
        q: 'What are “Demonstration titles”?',
        a: <>While Pageora prepares its first releases, some listings show how the store works. They are clearly labelled and are not books for sale.</>,
      },
    ],
  },
  {
    id: 'payments',
    title: 'Payment problems',
    items: [
      {
        q: 'My payment says “pending”',
        a: <>Mobile Money payments can take a minute or two. If you're asked to approve a prompt on your phone, please do. The payment page checks automatically; you can also open <L to="/account/orders">Orders</L> and choose <em>Check payment status</em>. Your book unlocks only once the payment is confirmed by the payment partner.</>,
      },
      {
        q: 'My payment failed or I cancelled it',
        a: <>No book is unlocked and the order stays in <L to="/account/orders">Orders</L> as failed or cancelled. Choose <em>Try payment again</em> to make a new payment attempt for the same order.</>,
      },
      {
        q: 'Money left my account but the book is not in my library',
        a: <>First wait a few minutes and check <L to="/account/orders">Orders</L> again — confirmations can be delayed. If it still isn't there, <L to="/contact?topic=payment">contact us</L> with your order number. We'll check the payment with our payment partner and either unlock the book or refund you.</>,
      },
      {
        q: 'I think I was charged twice',
        a: <>Each payment attempt is separate, so if two attempts both went through, <L to="/contact?topic=payment">tell us</L> with the order number. Our records flag duplicate payments for review and we'll refund the extra one.</>,
      },
    ],
  },
  {
    id: 'library',
    title: 'Your library and downloads',
    items: [
      {
        q: 'Where are the books I bought?',
        a: <>In <L to="/library">My library</L> — open it from the account menu at the top of the page. Each book appears there as soon as its payment is confirmed.</>,
      },
      {
        q: 'How do I download a book?',
        a: <>In My library, choose <strong>Download</strong>. Books are PDF files that open on phones, tablets and computers. Each time you choose Download we create a fresh, private link that works for about {DOWNLOAD_LINK_MINUTES} minutes — if it has expired, just choose Download again.</>,
      },
      {
        q: 'Can I download a book more than once?',
        a: <>Yes. Your purchases stay in your library, so you can download them again on a new device.</>,
      },
      {
        q: 'A book disappeared from the store. Do I still have it?',
        a: <>Yes. If we stop selling a book, people who already bought it keep it in their library.</>,
      },
      {
        q: 'Can I share a book with friends?',
        a: <>Please don't. Each purchase is licensed for your own personal reading. Sharing files takes income away from authors. See our <L to="/terms">terms of sale</L>.</>,
      },
    ],
  },
  {
    id: 'refunds',
    title: 'Refunds',
    items: [
      {
        q: 'Can I get a refund?',
        a: <>In some situations, yes — for example if a file is faulty and we can't fix it, or if you were charged but didn't receive the book. Our <L to="/refunds">refund policy</L> explains how requests are assessed.</>,
      },
      {
        q: 'How do I ask for a refund?',
        a: <>Use the <L to="/contact?topic=refund">contact form</L>, choose “A refund request”, and include your order number and the reason.</>,
      },
    ],
  },
  {
    id: 'authors',
    title: 'Publishing with Pageora',
    items: [
      {
        q: 'Can I submit my book?',
        a: <>Pageora publishes a small number of independent authors under written agreements. Submissions are reviewed personally. Read the guidelines and send your manuscript on our <L to="/submit">Submit a Book</L> page. Submitting does not transfer your rights and does not guarantee publication.</>,
      },
      {
        q: 'How will I hear back about my submission?',
        a: <>You get a reference number straight away. We reply by email once your submission has been reviewed: accepted, revisions requested or not accepted. If you have a question, <L to="/contact?topic=author">contact us</L> with your reference.</>,
      },
      {
        q: 'How are royalties decided?',
        a: <>Royalties are agreed individually and written into a signed agreement before a book goes on sale. Nothing is agreed simply by submitting a manuscript.</>,
      },
    ],
  },
  {
    id: 'copyright',
    title: 'Copyright',
    items: [
      {
        q: 'I think a book on Pageora uses my work without permission',
        a: <>Please send a report as described on our <L to="/copyright">Copyright &amp; Takedown page</L>. We review every report.</>,
      },
    ],
  },
];

export default function Help() {
  useDocumentMeta('Help & FAQ', 'Answers about Pageora accounts, buying ebooks, payments, downloads, refunds, publishing and copyright.');
  return (
    <div className="container-page">
      <header className="border-b border-ink/10 pb-8 pt-10 sm:pt-14">
        <p className="eyebrow mb-3">Help</p>
        <h1 className="text-4xl sm:text-5xl">Help &amp; FAQ</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted">Practical answers about your account, buying, payments, downloads and publishing.</p>
        <nav aria-label="Help topics" className="mt-6 flex flex-wrap gap-2">
          {GROUPS.map((g) => (
            <a key={g.id} href={`#${g.id}`} className="rounded-full border border-ink/15 px-3.5 py-1.5 text-sm text-ink-soft hover:border-ink/40 hover:text-ink">
              {g.title}
            </a>
          ))}
        </nav>
      </header>

      <div className="max-w-3xl pt-6">
        {GROUPS.map((g) => (
          <section key={g.id} id={g.id} className="scroll-mt-24 pt-8" aria-labelledby={`${g.id}-title`}>
            <h2 id={`${g.id}-title`} className="text-2xl sm:text-3xl">{g.title}</h2>
            <div className="mt-4 divide-y divide-ink/10 border-y border-ink/10">
              {g.items.map((item) => (
                <details key={item.q} className="group">
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-4 py-4 text-[17px] font-medium marker:hidden [&::-webkit-details-marker]:hidden">
                    <span>{item.q}</span>
                    <ChevronDown className="mt-1 size-5 shrink-0 text-brown transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="pb-5 pr-8 text-[16px] leading-relaxed text-ink-soft">{item.a}</div>
                </details>
              ))}
            </div>
          </section>
        ))}

        <div className="mt-14 rounded-2xl bg-ink p-8 text-cream">
          <h2 className="text-2xl text-cream">Still need help?</h2>
          <p className="mt-2 text-cream/75">Send us a message with as much detail as you can — your order number helps.</p>
          <ButtonLink to="/contact" variant="secondary" className="mt-5 !border-cream !text-cream hover:!bg-cream hover:!text-ink">
            Contact us
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
