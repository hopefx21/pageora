import { Link } from 'react-router-dom';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { Confirm, PolicyLayout } from '../../components/Policy';
import { ButtonLink } from '../../components/ui';

export default function Copyright() {
  useDocumentMeta('Copyright & Takedown', 'How to report suspected copyright infringement on Pageora and how reports are reviewed.');
  return (
    <PolicyLayout
      eyebrow="Policies"
      title="Copyright & Takedown"
      intro={<>Pageora respects authors' rights. If you believe something on Pageora infringes your copyright, tell us and we'll look into it.</>}
      decisions={[
        'Target times for acknowledging and reviewing reports',
        'Whether a listing is paused while a report is reviewed (proposed: case by case)',
        'Legal review against Ghana’s Copyright Act, 2005 (Act 690)',
      ]}
      related={[
        { to: '/terms', label: 'Terms of sale' },
        { to: '/contact?topic=copyright', label: 'Send a report' },
      ]}
      sections={[
        {
          id: 'approach',
          title: '1. Our approach',
          body: (
            <>
              <p>
                We sell only books we have the right to sell. Before a partner author's book goes on sale we ask them to confirm, in a signed
                agreement, that they own the rights or have permission to license them. Mistakes can still happen, so we take every report seriously.
              </p>
              <p>
                Uploading files to the Pageora catalogue is limited to Pageora's own staff; customers and authors cannot publish books on the site
                themselves.
              </p>
            </>
          ),
        },
        {
          id: 'report',
          title: '2. How to report',
          body: (
            <>
              <p>
                Send your report through our <Link to="/contact?topic=copyright">contact form</Link> and choose “A copyright concern”. Please include:
              </p>
              <ul>
                <li>your name and contact details, and whether you're the rights holder or acting for them;</li>
                <li>the work you believe is being infringed (title, author, and where it was first published if known);</li>
                <li>the Pageora page concerned — the web address of the book page is best;</li>
                <li>what you believe infringes your rights, as specifically as you can (for example, the whole book, or certain chapters or images);</li>
                <li>a statement that the information in your report is accurate and that you believe the use isn't authorised.</li>
              </ul>
              <p>Reports without enough detail may take longer to review, as we may need to ask for more information.</p>
              <div className="mt-5">
                <ButtonLink to="/contact?topic=copyright" variant="secondary">Send a copyright report</ButtonLink>
              </div>
            </>
          ),
        },
        {
          id: 'review',
          title: '3. What happens next',
          body: (
            <ol className="mb-4 list-decimal space-y-2 pl-5">
              <li>We acknowledge your report by email <Confirm>within 3 working days</Confirm>.</li>
              <li>We review it against our rights records and the agreement for the book.</li>
              <li>Where appropriate we contact the author or rights holder who supplied the book and give them a chance to respond.</li>
              <li>
                Depending on what we find, we may remove or pause the listing, ask for changes, or decide no action is needed. <Confirm>We may pause a listing while we review a report.</Confirm>
              </li>
              <li>We tell you the outcome.</li>
            </ol>
          ),
        },
        {
          id: 'responses',
          title: '4. If a report concerns your book',
          body: (
            <p>
              If you're a Pageora author and we receive a report about your book, we'll contact you with the details and ask for your response
              before making a final decision, unless the situation clearly requires us to act straight away.
            </p>
          ),
        },
        {
          id: 'limits',
          title: '5. Important limits',
          body: (
            <p>
              Our review is a practical business process, not a legal judgement. We can't give legal advice or guarantee any outcome. If you need
              legal advice about your rights, please consult a qualified lawyer. Customers who have already bought a book that is later removed may
              keep access to their copy unless the law or the circumstances require otherwise.
            </p>
          ),
        },
      ]}
    />
  );
}
