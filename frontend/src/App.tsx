import { lazy } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { RequireAdmin, RequireAuth, SiteLayout } from './components/Layout';
import Home from './pages/Home';
import NotFound from './pages/NotFound';

// Pages load on demand so the first visit downloads less.
const Browse = lazy(() => import('./pages/Browse'));
const Categories = lazy(() => import('./pages/Categories'));
const BookDetail = lazy(() => import('./pages/BookDetail'));
const Cart = lazy(() => import('./pages/Cart'));
const Checkout = lazy(() => import('./pages/Checkout'));
const PaymentStatus = lazy(() => import('./pages/PaymentStatus'));
const Library = lazy(() => import('./pages/account/Library'));
const Orders = lazy(() => import('./pages/account/Orders'));
const Account = lazy(() => import('./pages/account/Account'));
const SignIn = lazy(() => import('./pages/account/AuthPages').then((m) => ({ default: m.SignIn })));
const SignUp = lazy(() => import('./pages/account/AuthPages').then((m) => ({ default: m.SignUp })));
const ForgotPassword = lazy(() => import('./pages/account/AuthPages').then((m) => ({ default: m.ForgotPassword })));
const ResetPassword = lazy(() => import('./pages/account/AuthPages').then((m) => ({ default: m.ResetPassword })));

const About = lazy(() => import('./pages/About'));
const Help = lazy(() => import('./pages/Help'));
const Contact = lazy(() => import('./pages/Contact'));
const Terms = lazy(() => import('./pages/policies/Terms'));
const Privacy = lazy(() => import('./pages/policies/Privacy'));
const Refunds = lazy(() => import('./pages/policies/Refunds'));
const Copyright = lazy(() => import('./pages/policies/Copyright'));
const Submit = lazy(() => import('./pages/Submit'));

// Admin screens (loaded only when an admin opens them). The API enforces admin access on every request.
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminBooks = lazy(() => import('./pages/admin/AdminBooks'));
const AdminBookEditor = lazy(() => import('./pages/admin/AdminBookEditor'));
const AdminBookPreview = lazy(() => import('./pages/admin/AdminBookPreview'));
const AdminSubmissions = lazy(() => import('./pages/admin/AdminSubmissions'));
const AdminSubmissionDetail = lazy(() => import('./pages/admin/AdminSubmissionDetail'));
const AdminAuthors = lazy(() => import('./pages/admin/AdminAuthors'));
const AdminAgreements = lazy(() => import('./pages/admin/AdminAgreements'));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders'));
const AdminMessages = lazy(() => import('./pages/admin/AdminMessages'));

const router = createBrowserRouter([
  {
    element: <SiteLayout />,
    children: [
      { path: '/', element: <Home /> },
      { path: '/books', element: <Browse /> },
      { path: '/books/:slug', element: <BookDetail /> },
      { path: '/categories', element: <Categories /> },
      { path: '/cart', element: <Cart /> },
      { path: '/signin', element: <SignIn /> },
      { path: '/signup', element: <SignUp /> },
      { path: '/forgot-password', element: <ForgotPassword /> },
      { path: '/reset-password', element: <ResetPassword /> },
      { path: '/about', element: <About /> },
      { path: '/help', element: <Help /> },
      { path: '/contact', element: <Contact /> },
      { path: '/submit', element: <Submit /> },
      { path: '/terms', element: <Terms /> },
      { path: '/privacy', element: <Privacy /> },
      { path: '/refunds', element: <Refunds /> },
      { path: '/copyright', element: <Copyright /> },
      {
        element: <RequireAuth />,
        children: [
          { path: '/checkout/:orderNumber', element: <Checkout /> },
          { path: '/checkout/status/:orderNumber', element: <PaymentStatus /> },
          { path: '/library', element: <Library /> },
          { path: '/account', element: <Account /> },
          { path: '/account/orders', element: <Orders /> },
        ],
      },
      {
        element: <RequireAdmin />,
        children: [
          { path: '/admin/books/:id/preview', element: <AdminBookPreview /> },
          {
            element: <AdminLayout />,
            children: [
              { path: '/admin', element: <AdminDashboard /> },
              { path: '/admin/books', element: <AdminBooks /> },
              { path: '/admin/books/new', element: <AdminBookEditor /> },
              { path: '/admin/books/:id', element: <AdminBookEditor /> },
              { path: '/admin/submissions', element: <AdminSubmissions /> },
              { path: '/admin/submissions/:id', element: <AdminSubmissionDetail /> },
              { path: '/admin/authors', element: <AdminAuthors /> },
              { path: '/admin/agreements', element: <AdminAgreements /> },
              { path: '/admin/orders', element: <AdminOrders /> },
              { path: '/admin/messages', element: <AdminMessages /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export default function App() {
  return (
    <AuthProvider>
      <CartProvider>
        <RouterProvider router={router} />
      </CartProvider>
    </AuthProvider>
  );
}
