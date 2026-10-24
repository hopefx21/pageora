import { lazy } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { RequireAuth, SiteLayout } from './components/Layout';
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

// Not built yet (later steps): About, Submit a Book, Help, Contact, policy pages, admin.
// Until then those links show the 404 page.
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
