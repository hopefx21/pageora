import { useParams } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { useApi } from '../../hooks/useApi';
import { useDocumentMeta } from '../../hooks/useDocumentMeta';
import type { BookDetail } from '../../lib/types';
import { BookDetailView } from '../BookDetail';
import { ButtonLink, ErrorState, Spinner } from '../../components/ui';
import { BOOK_STATUS } from './AdminLayout';

/** Shows a book exactly as its public page will look, including drafts. Admin only (server-checked). */
export default function AdminBookPreview() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<{ book: BookDetail; status: string }>(`/admin/books/${id}/preview`);
  useDocumentMeta('Admin · Preview', null, { noindex: true });
  if (loading) return <Spinner />;
  if (error) return <div className="container-page"><ErrorState message={error.message} onRetry={reload} /></div>;
  const status = BOOK_STATUS[data!.status] ?? BOOK_STATUS.draft;
  return (
    <>
      <div className="sticky top-16 z-30 border-b border-warning/30 bg-warning/[0.12] backdrop-blur">
        <div className="container-page flex flex-wrap items-center gap-3 py-3 text-sm">
          <Eye className="size-4 text-warning" aria-hidden />
          <p className="flex-1">
            <strong>Admin preview</strong> — this is how the page will look. Status: <strong>{status.label}</strong>
            {data!.status !== 'published' && '. Customers cannot see it.'}
          </p>
          <ButtonLink to={`/admin/books/${id}`} size="sm" variant="secondary">Back to editor</ButtonLink>
        </div>
      </div>
      <BookDetailView book={data!.book} related={[]} preview />
    </>
  );
}
