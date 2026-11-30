import { createBrowserRouter, type RouteObject } from 'react-router-dom'
import AppLayout from '../layouts/AppLayout'
import HomePage from '../pages/HomePage'
import NotFoundPage from '../pages/404'
import ErrorPage from '../pages/ErrorPage'
import Login from '../pages/Login'
import Register from '../pages/Register'
import ForgotPassword from '../pages/ForgotPassword'
import ResetPassword from '../pages/ResetPassword'
import ScanPage from '../pages/ScanPage'
import ScanAddedPage from '../pages/ScanAddedPage'
import ScanFailedPage from '../pages/ScanFailedPage'
import ProfilePage from '../pages/ProfilePage'
import ItemsPage from '../pages/ItemsPage'
import AddItemPage from '../pages/AddItemPage'
import RequireAuth from '../components/RequireAuth'
import ProductDetailPage from '../pages/ProductDetailPage'
import EditItemPage from '../pages/EditItemPage'
import RemoveItemsPage from '../pages/RemoveItemsPage'

// Every route sits under one pathless parent, so a page that throws while rendering shows ErrorPage
// instead of React Router's developer error screen.
export const routes: RouteObject[] = [
  {
    errorElement: <ErrorPage />,
    children: [
      {
        element: (
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        ),
        children: [
          {
            path: '/',
            element: <HomePage />,
          },
          {
            path: '/scan/added',
            element: <ScanAddedPage />,
          },
          {
            path: '/scan/failed',
            element: <ScanFailedPage />,
          },
          {
            path: '/profile',
            element: <ProfilePage />,
          },
          {
            path: '/items',
            element: <ItemsPage />,
          },
          {
            path: '/items/remove',
            element: <RemoveItemsPage />,
          },
          {
            path: '/items/:id',
            element: <ProductDetailPage/>,
          },
          {
            path: '/items/:id/edit',
            element: <EditItemPage />,
          },
          {
            path: '/items/new',
            element: <AddItemPage />,
          },
        ],
      },
      {
        path: '/scan',
        element: (
          <RequireAuth>
            <ScanPage />
          </RequireAuth>
        ),
      },
      {
        path: '/login',
        element: <Login />,
      },
      {
        path: '/register',
        element: <Register />,
      },
      {
        path: '/forgot-password',
        element: <ForgotPassword />,
      },
      {
        path: '/reset-password',
        element: <ResetPassword />,
      },
      {
        path: '*',
        element: <NotFoundPage />,
      },
    ],
  },
]

export const router = createBrowserRouter(routes)
