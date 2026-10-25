import { Link } from 'react-router-dom';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { Confirm, PolicyLayout } from '../../components/Policy';
import { ButtonLink } from '../../components/ui';

export default function Refunds() {
  useDocumentMeta('Refund Policy', 'How to ask Pageora for a refund on an ebook purchase and how requests are assessed.');
  return (
    <PolicyLayout
      eyebrow="Policies"
      title="Refund Policy"
      intro={<>Ebooks are delivered instantly, so refunds work a little differently from physical goods. Here's when we refund and how to ask.</>}
      decisions={[
        'Approve the refund situations in section 1 (proposed by the developer, based on how the store works)',
        'Whether to offer a change-of-mind refund, and the time limit (7 days and “not downloaded” proposed)',
        'How quickly Pageora aims to reply to and decide on requests',
        'Confirm the policy is consistent with Ghanaian consumer and electronic-transactions law (legal review)',
      ]}
      related={[
        { to: '/terms', label: 'Terms of sale' },
        { to: '/help#payments', label: 'Payment problems' },
        { to: '/contact?topic=refund', label: 'Request a refund' },
      ]}
      sections={[
        {
          id: 'when',
          title: '1. When we will refund',
          body: (
            <>
              <p>We will refund you in full if:</p>
              <ul>
                <li><strong>You paid but didn't receive the book</strong> and we can't fix it — for example, the payment was taken but the book never appeared in your library.</li>
                <li><strong>You were charged more than once</strong> for the same order. We refund the extra payment.</li>
                <li><strong>The file is faulty</strong> — it won't open, or pages are missing or unreadable — and we can't provide a working file.</li>
                <li><strong>The book is significantly different</strong> from its description on our website.</li>
              </ul>
              <p>
                <Confirm>
                  We'll also consider a refund if you bought a book by mistake, ask within 7 days of purchase, and haven't downloaded it yet.
                </Confirm>
              </p>
            </>
          ),
        },
        {
          id: 'not',
          title: '2. When we may not refund',
          body: (
            <>
              <p>
                Because a downloaded ebook can't be returned, we usually can't offer a refund simply because you changed your mind after
                downloading it. We look at every request individually, and nothing in this policy limits any rights you have under the law of Ghana.
              </p>
              <p>We may decline refunds where an account appears to be buying, downloading and requesting refunds repeatedly.</p>
            </>
          ),
        },
        {
          id: 'how',
          title: '3. How to ask',
          body: (
            <>
              <p>
                Use our <Link to="/contact?topic=refund">contact form</Link>, choose “A refund request”, and include:
              </p>
              <ul>
                <li>your order number (shown in <Link to="/account/orders">Orders</Link> and starting with <em>PGO-</em>);</li>
                <li>the email address on your Pageora account;</li>
                <li>what went wrong, and for a faulty file, the device or app you used.</li>
              </ul>
              <div className="mt-5">
                <ButtonLink to="/contact?topic=refund" variant="secondary">Request a refund</ButtonLink>
              </div>
            </>
          ),
        },
        {
          id: 'assess',
          title: '4. How we assess a request',
          body: (
            <>
              <p>
                We check the order, the payment confirmation from our payment partner and, where relevant, whether and when a download link was
                created for the book. Where we can fix the problem — for example by sending a corrected file — we'll offer that first.
              </p>
              <p>
                We aim to reply <Confirm>within 3 working days</Confirm> and will tell you our decision by email.
              </p>
            </>
          ),
        },
        {
          id: 'paid',
          title: '5. How refunds are paid',
          body: (
            <>
              <p>
                Approved refunds are paid back through our payment partner to the original payment method (the same Mobile Money wallet or card).
                How long it takes to reach you depends on the payment partner and your bank or network.
              </p>
              <p>
                When a refund is completed, the book is removed from your library and the order is marked <em>Refunded</em> in your order history.
              </p>
            </>
          ),
        },
      ]}
    />
  );
}
