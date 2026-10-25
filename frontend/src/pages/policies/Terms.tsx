import { Link } from 'react-router-dom';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { Confirm, PolicyLayout } from '../../components/Policy';
import { DOWNLOAD_LINK_MINUTES, LEGAL_NAME } from '../../lib/site';

export default function Terms() {
  useDocumentMeta('Terms of Sale', 'The terms that apply when you buy ebooks from Pageora: orders, payment confirmation, digital delivery and permitted use.');
  const seller = LEGAL_NAME ?? 'Pageora';
  return (
    <PolicyLayout
      eyebrow="Policies"
      title="Terms of Sale"
      intro={<>These terms explain what happens when you buy an ebook from Pageora and how you may use it.</>}
      decisions={[
        'Registered business name, address and registration number of the seller',
        'Whether prices include any applicable taxes, and how tax is shown',
        'Governing law and how disputes are handled (Ghana assumed — needs legal review)',
        'Minimum age to buy, and whether parents can buy for children',
      ]}
      related={[
        { to: '/refunds', label: 'Refund policy' },
        { to: '/privacy', label: 'Privacy notice' },
        { to: '/copyright', label: 'Copyright & takedown' },
        { to: '/help', label: 'Help & FAQ' },
      ]}
      sections={[
        {
          id: 'who',
          title: '1. Who you are buying from',
          body: (
            <p>
              Books on this website are sold by <Confirm>{LEGAL_NAME ?? 'Pageora (registered business name, address and registration number to be added)'}</Confirm>,
              referred to here as “Pageora”, “we” or “us”. You can reach us through our <Link to="/contact">contact page</Link>.
            </p>
          ),
        },
        {
          id: 'account',
          title: '2. Your account',
          body: (
            <>
              <p>You need a Pageora account to buy. Please keep your password private; you're responsible for purchases made through your account.</p>
              <p>
                You must be <Confirm>18 or older, or have a parent or guardian's permission,</Confirm> to buy from Pageora.
              </p>
            </>
          ),
        },
        {
          id: 'prices',
          title: '3. Prices',
          body: (
            <>
              <p>
                Prices are shown in Ghana cedis (GH₵) and <Confirm>include any taxes that apply</Confirm>. When you check out, our system creates your
                order using the price held in our catalogue at that moment, and shows you that total before you pay. That is the price you pay.
              </p>
              <p>If we change a price later, it doesn't affect orders that were already created.</p>
            </>
          ),
        },
        {
          id: 'payment',
          title: '4. How payment is confirmed',
          body: (
            <>
              <p>
                You pay on our payment partner's secure checkout page using Mobile Money or card. Pageora never receives your card number or PIN.
              </p>
              <p>
                Your order is only complete when the payment partner confirms the payment to us directly. Returning to our website from the
                payment page does not, on its own, complete an order. Until confirmation, an order is shown as <em>awaiting payment</em>. If a
                payment fails or is cancelled, the order is not completed and you can try again.
              </p>
              <p>
                If you are charged more than once for the same order, tell us and we will refund the extra payment.
              </p>
            </>
          ),
        },
        {
          id: 'delivery',
          title: '5. Delivery of your ebook',
          body: (
            <>
              <p>
                Ebooks are delivered digitally. When payment is confirmed, the book is added to <Link to="/library">My library</Link>. Each time you
                choose Download we create a private link that works for about {DOWNLOAD_LINK_MINUTES} minutes; you can request a new link at any
                time from your library.
              </p>
              <p>
                If we stop selling a book, you keep access to copies you've already bought. We may update a file to correct errors. If a book is
                refunded, it is removed from your library.
              </p>
              <p>
                Books are supplied in the format shown on the book's page (usually PDF). You need a device and app that can open that format.
              </p>
            </>
          ),
        },
        {
          id: 'licence',
          title: '6. What you may do with an ebook',
          body: (
            <>
              <p>
                Buying an ebook gives you a personal, non-transferable licence to download and read it for your own, non-commercial use. The
                copyright stays with the author or rights holder.
              </p>
              <p>You may not:</p>
              <ul>
                <li>share, upload, sell, lend or give away the file or copies of it;</li>
                <li>publish, print for distribution or broadcast any part of it, except short quotations where the law allows;</li>
                <li>remove copyright notices, or try to get around any protection on the file or our website.</li>
              </ul>
              <p>If we reasonably believe an account is being used to redistribute books, we may suspend it.</p>
            </>
          ),
        },
        {
          id: 'refunds',
          title: '7. Refunds and problems',
          body: (
            <p>
              If something goes wrong with your purchase, see our <Link to="/refunds">refund policy</Link> or <Link to="/contact">contact us</Link>.
              Nothing in these terms takes away any rights you have under the law of Ghana.
            </p>
          ),
        },
        {
          id: 'availability',
          title: '8. Availability and errors',
          body: (
            <p>
              We try to keep the website available and our listings accurate. If we discover an obvious error in a price or listing before your
              payment is confirmed, we may cancel the order and tell you. If a payment had already been taken, we will refund it.
            </p>
          ),
        },
        {
          id: 'changes',
          title: '9. Changes and governing law',
          body: (
            <>
              <p>We may update these terms. The version shown when you placed an order applies to that order.</p>
              <p>
                These terms are governed by <Confirm>the laws of the Republic of Ghana</Confirm>.
              </p>
              <p className="text-sm text-muted">Seller: {seller}.</p>
            </>
          ),
        },
      ]}
    />
  );
}
