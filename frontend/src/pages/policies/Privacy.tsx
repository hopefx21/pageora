import { Link } from 'react-router-dom';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import { Confirm, PolicyLayout } from '../../components/Policy';
import { LEGAL_ADDRESS, LEGAL_NAME } from '../../lib/site';

export default function Privacy() {
  useDocumentMeta('Privacy Notice', 'What personal information Pageora collects, why, where it is stored, who it is shared with and your choices.');
  return (
    <PolicyLayout
      eyebrow="Policies"
      title="Privacy Notice"
      intro={<>What information Pageora collects, why we need it, where it's kept and the choices you have.</>}
      decisions={[
        'Registered business name and address (the organisation responsible for your data)',
        'Whether Pageora must register with the Data Protection Commission of Ghana (legal review)',
        'How long each kind of record is kept',
        'Final list of service providers once payment, email and hosting are chosen',
      ]}
      related={[
        { to: '/terms', label: 'Terms of sale' },
        { to: '/contact', label: 'Contact us' },
      ]}
      sections={[
        {
          id: 'who',
          title: '1. Who is responsible',
          body: (
            <p>
              <Confirm>{LEGAL_NAME ?? 'Pageora (registered business name to be added)'}{LEGAL_ADDRESS ? `, ${LEGAL_ADDRESS}` : ', address to be added'}</Confirm>{' '}
              is responsible for the personal information described here. Contact us about privacy through our <Link to="/contact?topic=other">contact page</Link>.
            </p>
          ),
        },
        {
          id: 'collect',
          title: '2. What we collect and why',
          body: (
            <>
              <h3>Your account</h3>
              <p>Your name, email address and password. Passwords are stored by our sign-in provider in encrypted (hashed) form; we can't see them. We use these to create your account, sign you in and send account emails such as confirmation and password-reset links.</p>
              <h3>Orders and payments</h3>
              <p>
                The books you order, prices, order numbers, dates and order status, and from our payment partner a payment reference, amount,
                currency and whether the payment succeeded. We use this to process your order, give you access to your books, handle refunds and
                keep business records. <strong>We do not receive or store card numbers, PINs or Mobile Money PINs</strong> — these are handled by the
                payment partner on its own page.
              </p>
              <h3>Your library and downloads</h3>
              <p>Which books you own, and the date and time each download link was created. We use this to give you access, to help with support and refund requests, and to spot misuse.</p>
              <h3>Messages to us</h3>
              <p>When you use the contact form: your name, email, the topic, any order number and your message. We use this to reply to you.</p>
              <h3>Author submissions</h3>
              <p>
                If you submit a book: your contact details, information about the work and you, and any manuscript or cover files you upload. Manuscripts
                are kept in private storage that only authorised Pageora staff can access. We use this only to review your submission and discuss
                publishing with you.
              </p>
              <h3>Newsletter</h3>
              <p>If you join our list, your email address, to tell you about new books. You can ask us to remove you at any time.</p>
              <h3>Technical information</h3>
              <p>
                Like most websites, our servers and hosting providers process your IP address and basic request details to deliver the site, keep it
                secure and limit abuse (for example, too many attempts in a short time).
              </p>
            </>
          ),
        },
        {
          id: 'browser',
          title: '3. What’s stored in your browser',
          body: (
            <p>
              We store your sign-in session and your cart in your browser's local storage so you stay signed in and your cart is remembered. We
              don't use advertising or tracking cookies.
            </p>
          ),
        },
        {
          id: 'share',
          title: '4. Who we share it with',
          body: (
            <>
              <p>We don't sell your personal information. We share it only with service providers who help us run Pageora, and only what they need:</p>
              <ul>
                <li><strong>Supabase</strong> — database, sign-in and file storage. Our project is hosted in the United Kingdom (London region).</li>
                <li><strong>Payment partner</strong> — processes your payment. <Confirm>The provider will be named here before Pageora takes payments.</Confirm></li>
                <li><strong>Hosting</strong> — <Confirm>website and server hosting providers (planned: Vercel and Render)</Confirm>.</li>
                <li><strong>Email</strong> — <Confirm>a transactional email provider, if we use one for receipts</Confirm>.</li>
              </ul>
              <p>
                Some of these providers store or process data outside Ghana. We may also share information if the law requires it, or to protect
                our rights or other people's safety.
              </p>
            </>
          ),
        },
        {
          id: 'keep',
          title: '5. How long we keep it',
          body: (
            <ul>
              <li>Account details: while your account is open, and <Confirm>for a limited period after you ask us to close it</Confirm>.</li>
              <li>Orders and payment records: <Confirm>for as long as tax and accounting rules require</Confirm>, even if you close your account.</li>
              <li>Messages: <Confirm>up to 2 years after your question is resolved</Confirm>.</li>
              <li>Author submissions and manuscripts: <Confirm>up to 12 months after a decision if we don't publish the work</Confirm>, or sooner if you ask us to delete them.</li>
            </ul>
          ),
        },
        {
          id: 'rights',
          title: '6. Your choices and rights',
          body: (
            <>
              <p>
                You can ask us to give you a copy of your information, correct it, or delete it (subject to records we must keep). You can update
                your display name and password on your <Link to="/account">account page</Link>; for anything else, <Link to="/contact?topic=other">contact us</Link>.
              </p>
              <p>
                Ghana's <Confirm>Data Protection Act, 2012 (Act 843)</Confirm> gives you rights over your personal data. If you're unhappy with how we
                handle your information, please tell us first; you may also complain to the <Confirm>Data Protection Commission of Ghana</Confirm>.
              </p>
            </>
          ),
        },
        {
          id: 'security',
          title: '7. Keeping it secure',
          body: (
            <p>
              We use encrypted connections, restrict access to staff who need it, keep purchased ebooks and manuscripts in private storage, and
              give out download links that expire after a few minutes. No system is perfectly secure, but we work to protect your information and
              will tell you if a breach affects you where the law requires.
            </p>
          ),
        },
        {
          id: 'changes',
          title: '8. Changes',
          body: <p>We'll update this notice if what we collect or how we use it changes, and show the date at the top.</p>,
        },
      ]}
    />
  );
}
