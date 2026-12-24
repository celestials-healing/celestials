'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import ProductForm from '../_components/ProductForm';
import AdminShell from '../_components/AdminShell';
import AdminPageHeader from '../_components/AdminPageHeader';
import { fetchAdminProductById } from '@/lib/admin-catalogue-client';
import type { Product as AdminProductItem } from '@/app/types/product';

function EditProductLoader({ editId }: { editId: string }) {
  const router = useRouter();
  const [initialProduct, setInitialProduct] = useState<AdminProductItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchAdminProductById(editId).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setLoadError(res.error);
        setInitialProduct(null);
      } else {
        setInitialProduct(res.data);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [editId]);

  if (loading) {
    return (
      <p className="py-8 text-center text-sm font-medium text-[#4D5557]">
        Loading product details...
      </p>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800"
      >
        {loadError}
      </div>
    );
  }

  return (
    <ProductForm
      key={initialProduct?._id ?? editId}
      mode="edit"
      initialProduct={initialProduct}
      onSuccess={() => router.push('/admin/Products')}
      onCancel={() => router.push('/admin/Products')}
    />
  );
}

function AddOrEditProductContent() {
  const searchParams = useSearchParams();
  const editId = searchParams.get('editId')?.trim() || '';
  const isEditMode = Boolean(editId);

  return (
    <AdminShell pageTitle={isEditMode ? 'Edit Product' : 'Add Product'}>
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
        <AdminPageHeader
          title={isEditMode ? 'Edit Product' : 'Add Product'}
          actions={
            <Link
              href="/admin/Products"
              className="rounded-lg border border-[#4a1a11]/25 bg-white px-4 py-2 text-xs font-semibold text-[#541b0c] hover:bg-[#fdf3e3]"
            >
              ← Back to Products
            </Link>
          }
        />

        <div className="mx-auto max-w-4xl px-5 py-6 md:px-8">
          <div className="rounded-xl border border-[#4a1a11]/15 bg-white p-6 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
            {isEditMode ? (
              <EditProductLoader key={editId} editId={editId} />
            ) : (
              <ProductForm mode="create" />
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}

export default function AddProductPage() {
  return (
    <Suspense
      fallback={
        <AdminShell pageTitle="Products">
          <div className="min-h-full bg-[#fdf5e9] px-4 py-10 text-center text-sm text-[#494949]">
            Loading form...
          </div>
        </AdminShell>
      }
    >
      <AddOrEditProductContent />
    </Suspense>
  );
}
