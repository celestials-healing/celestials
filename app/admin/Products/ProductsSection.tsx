"use client";

import { useState } from "react";
import Link from "next/link";
import ProductCard from "./ProductCard";
import { Product } from "../../types/product";
import ConfirmDialog from "../_components/ConfirmDialog";
import FormModal from "../_components/FormModal";
import ProductForm from "../_components/ProductForm";
import AdminPageHeader from "../_components/AdminPageHeader";
import AdminShell from "../_components/AdminShell";
import {
  deleteAdminProduct,
  fetchAllAdminProducts,
  setAdminProductArchiveState,
} from "@/lib/admin-catalogue-client";

type Props = {
  products: Product[];
};

type ViewTab = "active" | "archived";

type PendingConfirm =
  | { kind: "archive"; product: Product }
  | { kind: "delete"; product: Product }
  | null;

const ProductsSection = ({ products }: Props) => {
  const [productList, setProductList] = useState<Product[]>(products);
  const [activeTab, setActiveTab] = useState<ViewTab>("active");
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmConflict409, setConfirmConflict409] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const activeProducts = productList.filter((product) => product.isArchived !== true);
  const archivedProducts = productList.filter((product) => product.isArchived === true);
  const displayedProducts = activeTab === "active" ? activeProducts : archivedProducts;

  const refreshList = async (): Promise<boolean> => {
    setRefreshing(true);
    try {
      const result = await fetchAllAdminProducts();
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return false;
      }
      setProductList(result.data);
      return true;
    } finally {
      setRefreshing(false);
    }
  };

  const handleEditSuccess = async (updated: Product) => {
    setEditingProduct(null);
    const refreshed = await refreshList();
    if (!refreshed) {
      setProductList((prev) =>
        prev.map((item) => (item._id === updated._id ? updated : item))
      );
    }
    setFeedback({
      type: "success",
      message: `Updated product "${updated.name}".`,
    });
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm || confirmBusy) return;

    setConfirmBusy(true);
    setConfirmError(null);
    const { kind, product } = pendingConfirm;

    try {
      if (kind === "archive") {
        const result = await setAdminProductArchiveState(product._id, "archive");
        if (!result.ok) {
          setConfirmError(result.error);
          return;
        }
        setPendingConfirm(null);
        const refreshed = await refreshList();
        if (!refreshed) {
          setProductList((prev) =>
            prev.map((item) => (item._id === product._id ? result.data : item))
          );
        }
        setFeedback({
          type: "success",
          message: `Archived "${product.name}". It is now hidden from public listings and new purchases.`,
        });
      } else {
        const result = await deleteAdminProduct(product._id);
        if (!result.ok) {
          const isPaymentConflict =
            result.status === 409 || result.code === "ITEM_REFERENCED_BY_PAYMENTS";
          const message = isPaymentConflict
            ? "Cannot permanently delete this product because it is linked to existing payment or order records. Use Archive instead to hide it from customers safely."
            : result.error;
          setConfirmConflict409(isPaymentConflict);
          setConfirmError(message);
          setFeedback({ type: "error", message });
          return;
        }
        setConfirmConflict409(false);
        setPendingConfirm(null);
        const refreshed = await refreshList();
        if (!refreshed) {
          setProductList((prev) => prev.filter((item) => item._id !== product._id));
        }
        setFeedback({
          type: "success",
          message: `Permanently deleted "${product.name}".`,
        });
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleRestore = async (product: Product) => {
    if (busyProductId) return;
    setBusyProductId(product._id);
    setFeedback(null);

    try {
      const result = await setAdminProductArchiveState(product._id, "restore");
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      const refreshed = await refreshList();
      if (!refreshed) {
        setProductList((prev) =>
          prev.map((item) => (item._id === product._id ? result.data : item))
        );
      }
      setFeedback({
        type: "success",
        message: `Restored "${product.name}" to Published products.`,
      });
    } finally {
      setBusyProductId(null);
    }
  };

  return (
    <AdminShell pageTitle="Products">
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
      <AdminPageHeader
        title="Our Products"
        subtitle="Manage active and archived product offerings."
        topSlot={
          <Link
            href="/admin"
            className="inline-block text-xs font-medium text-[#541b0c] hover:underline"
          >
            ← Back to Admin Dashboard
          </Link>
        }
        actions={
          <>
            <button
              type="button"
              onClick={refreshList}
              disabled={refreshing}
              className="rounded-lg border border-[#4a1a11]/25 bg-white px-3.5 py-2 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
            <Link
              href="/admin/AddProduct"
              className="inline-flex items-center gap-2 rounded-lg bg-[#541b0c] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#38150e]"
            >
              + Add Product
            </Link>
          </>
        }
      />

      <section className="mx-auto max-w-7xl px-5 py-6 md:px-8">
        {/* Active vs Archived Tabs */}
        <div
          role="tablist"
          aria-label="Product status filter"
          className="mb-6 flex flex-wrap gap-2 border-b border-[#4a1a11]/15 pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "active"}
            onClick={() => setActiveTab("active")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "active"
                ? "bg-[#541b0c] text-white shadow-xs"
                : "bg-white border border-[#4a1a11]/15 text-[#494949] hover:bg-[#fdf3e3]"
            }`}
          >
            Published ({activeProducts.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "archived"}
            onClick={() => setActiveTab("archived")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "archived"
                ? "bg-[#541b0c] text-white shadow-xs"
                : "bg-white border border-[#4a1a11]/15 text-[#494949] hover:bg-[#fdf3e3]"
            }`}
          >
            Archived ({archivedProducts.length})
          </button>
        </div>

        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={`mb-6 flex items-center justify-between gap-4 rounded-lg border px-4 py-3 text-sm font-medium ${
              feedback.type === "error"
                ? "border-red-300 bg-red-50 text-red-800"
                : "border-emerald-300 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {displayedProducts.length === 0 ? (
          <div className="rounded-2xl border border-[#4A1A11]/15 bg-white p-10 text-center shadow-sm">
            <p className="text-lg font-medium text-[#4D5557]">
              {activeTab === "active"
                ? "No published products found."
                : "No archived products right now."}
            </p>
            {activeTab === "active" && (
              <Link
                href="/admin/AddProduct"
                className="mt-4 inline-block rounded-lg bg-[#4A1A11] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#32120b]"
              >
                Create First Product
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {displayedProducts.map((product) => (
              <ProductCard
                key={product._id}
                product={product}
                busy={busyProductId === product._id || refreshing}
                onEdit={(item) => {
                  setFeedback(null);
                  setEditingProduct(item);
                }}
                onArchive={
                  activeTab === "active"
                    ? (item) => {
                        setConfirmError(null);
                        setConfirmConflict409(false);
                        setPendingConfirm({ kind: "archive", product: item });
                      }
                    : undefined
                }
                onRestore={activeTab === "archived" ? handleRestore : undefined}
                onDelete={(item) => {
                  setFeedback(null);
                  setConfirmError(null);
                  setConfirmConflict409(false);
                  setPendingConfirm({ kind: "delete", product: item });
                }}
              />
            ))}
          </div>
        )}
      </section>

      <FormModal
        open={editingProduct !== null}
        title={editingProduct ? `Edit Product: ${editingProduct.name}` : "Edit Product"}
        disableClose={editSubmitting}
        onClose={() => setEditingProduct(null)}
      >
        {editingProduct && (
          <ProductForm
            key={editingProduct._id}
            mode="edit"
            initialProduct={editingProduct}
            onSubmittingChange={setEditSubmitting}
            onCancel={() => setEditingProduct(null)}
            onSuccess={handleEditSuccess}
          />
        )}
      </FormModal>

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={
          pendingConfirm?.kind === "archive"
            ? `Archive "${pendingConfirm.product.name}"?`
            : `Permanently delete "${pendingConfirm?.product.name ?? ""}"?`
        }
        description={
          pendingConfirm?.kind === "archive"
            ? "Archiving removes this product from public listings and blocks new purchases, while preserving payment and order history. You can restore it anytime."
            : "This action permanently deletes the product and its Cloudinary images. Items referenced by existing payment or order records cannot be deleted and must remain archived."
        }
        confirmLabel={
          pendingConfirm?.kind === "archive" ? "Archive Product" : "Delete Permanently"
        }
        confirmTone={pendingConfirm?.kind === "archive" ? "warning" : "danger"}
        busy={confirmBusy}
        errorMessage={confirmError}
        alternativeAction={
          confirmConflict409 &&
          pendingConfirm?.kind === "delete" &&
          pendingConfirm.product.isArchived !== true
            ? {
                label: "Archive Instead",
                onClick: () => {
                  setConfirmError(null);
                  setConfirmConflict409(false);
                  setPendingConfirm({
                    kind: "archive",
                    product: pendingConfirm.product,
                  });
                },
              }
            : null
        }
        onConfirm={handleConfirmAction}
        onCancel={() => {
          setConfirmError(null);
          setConfirmConflict409(false);
          setPendingConfirm(null);
        }}
      />
      </div>
    </AdminShell>
  );
};

export default ProductsSection;
