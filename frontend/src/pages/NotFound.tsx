import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { ButtonLink } from '../components/ui';

export default function NotFound({ title = 'This page is missing', message = "The page you were looking for doesn't exist or has moved." }: { title?: string; message?: string }) {
  useDocumentMeta('Page not found', null, { noindex: true });
  return (
    <div className="container-page flex min-h-[60vh] flex-col items-center justify-center py-20 text-center">
      <p className="font-serif text-[7rem] leading-none text-paper sm:text-[10rem]" aria-hidden>404</p>
      <h1 className="-mt-6 text-3xl sm:-mt-10 sm:text-4xl">{title}</h1>
      <p className="mt-4 max-w-md text-muted">{message} Perhaps a torn page — let's find you another.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <ButtonLink to="/books">Browse books</ButtonLink>
        <ButtonLink to="/" variant="secondary">Back to home</ButtonLink>
      </div>
    </div>
  );
}
