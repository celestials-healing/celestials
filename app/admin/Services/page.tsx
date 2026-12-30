'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import AdminShell from '../_components/AdminShell';
import AdminPageHeader from '../_components/AdminPageHeader';
import ConfirmDialog from '../_components/ConfirmDialog';
import FormModal from '../_components/FormModal';
import ServiceCard from './ServiceCard';
import ServiceFilterDropdown from './ServiceFilterDropdown';
import ServiceForm from './ServiceForm';
import {
  deleteAdminService,
  fetchAdminServices,
  setAdminServiceActiveState,
} from '@/lib/admin-services-client';
import {
  DEFAULT_ADMIN_SERVICES_QUERY,
  DEFAULT_SERVICE_CATEGORIES,
  EMPTY_SERVICES_SUMMARY,
  MAX_SERVICE_SEARCH_LENGTH,
  type AdminServicesQueryState,
  type ServiceCategoryOption,
  type ServiceItem,
  type ServiceStatusFilter,
  type ServicesPagination,
  type ServicesSummary,
} from '@/lib/services-shared';

const SEARCH_DEBOUNCE_MS = 300;

export default function AdminServicesPage() {
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [categories, setCategories] = useState<ServiceCategoryOption[]>([
    ...DEFAULT_SERVICE_CATEGORIES,
  ]);
  const [summary, setSummary] = useState<ServicesSummary>(EMPTY_SERVICES_SUMMARY);
  const [pagination, setPagination] = useState<ServicesPagination>({
    page: DEFAULT_ADMIN_SERVICES_QUERY.page,
    limit: DEFAULT_ADMIN_SERVICES_QUERY.limit,
    totalCount: 0,
    totalPages: 0,
  });

  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState<AdminServicesQueryState>(DEFAULT_ADMIN_SERVICES_QUERY);

  const [initialLoading, setInitialLoading] = useState(true);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingService, setEditingService] = useState<ServiceItem | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  const [busyServiceId, setBusyServiceId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ServiceItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteConflict409, setDeleteConflict409] = useState(false);

  const activeControllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const trimmed = searchInput.trim();
    const timer = setTimeout(() => {
      setQuery((prev) => {
        if (prev.search === trimmed) return prev;
        return { ...prev, search: trimmed, page: 1 };
      });
    }, SEARCH_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    activeControllerRef.current?.abort();
    activeControllerRef.current = controller;
    const seq = ++requestSeqRef.current;

    const loadServices = async () => {
      setIsFetching(true);
      try {
        const res = await fetchAdminServices(query, { signal: controller.signal });
        if (seq !== requestSeqRef.current || controller.signal.aborted) return;

        if (!res.ok) {
          setError(res.error);
          return;
        }

        setServices(res.data.services);
        if (res.data.categories.length > 0) {
          setCategories(res.data.categories);
        }
        setSummary(res.data.summary);
        setPagination(res.data.pagination);
        setError('');
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        if (seq !== requestSeqRef.current) return;
        setError('Network error while loading services. Please try again.');
      } finally {
        if (seq === requestSeqRef.current && !controller.signal.aborted) {
          setInitialLoading(false);
          setIsFetching(false);
        }
      }
    };

    void loadServices();

    return () => {
      controller.abort();
    };
  }, [query, refreshNonce]);

  const triggerRefresh = () => setRefreshNonce((prev) => prev + 1);

  const handleClearSearch = () => {
    setSearchInput('');
    setQuery((prev) => (prev.search ? { ...prev, search: '', page: 1 } : prev));
  };

  const handleSelectFilter = (category: string, subcategory: string) => {
    setQuery((prev) => ({
      ...prev,
      category,
      subcategory,
      page: 1,
    }));
  };

  const handlePageChange = (nextPage: number) => {
    setQuery((prev) => ({ ...prev, page: nextPage }));
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleToggleActive = async (service: ServiceItem) => {
    if (busyServiceId) return;
    setBusyServiceId(service._id);
    setFeedback(null);

    try {
      const nextActive = !service.isActive;
      const res = await setAdminServiceActiveState(service._id, nextActive);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }
      setFeedback({
        type: 'success',
        message: nextActive
          ? `Service "${service.title}" restored to Active.`
          : `Service "${service.title}" archived.`,
      });
      triggerRefresh();
    } finally {
      setBusyServiceId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || deleteBusy) return;

    setDeleteBusy(true);
    setDeleteError(null);

    try {
      const res = await deleteAdminService(pendingDelete._id);
      if (!res.ok) {
        const isConflict =
          res.status === 409 || res.code === 'ITEM_REFERENCED_BY_PAYMENTS';
        setDeleteConflict409(isConflict);
        setDeleteError(
          isConflict
            ? 'Cannot permanently delete this service because it is referenced by existing payment or order records. Archive it instead.'
            : res.error
        );
        return;
      }

      const deletedTitle = pendingDelete.title;
      setDeleteConflict409(false);
      setPendingDelete(null);
      setFeedback({
        type: 'success',
        message: `Permanently deleted "${deletedTitle}".`,
      });
      triggerRefresh();
    } finally {
      setDeleteBusy(false);
    }
  };

  const hasActiveSearchOrFilter = Boolean(
    query.search || query.category || query.subcategory || query.status !== 'all'
  );

  return (
    <AdminShell pageTitle="Services">
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
        <AdminPageHeader
          title="Services"
          subtitle="Manage independent Celestials service offerings by category and subcategory."
          actions={
            <>
              <button
                type="button"
                onClick={triggerRefresh}
                disabled={isFetching}
                className="inline-flex items-center gap-2 rounded-lg border border-[#4a1a11]/25 bg-white px-3.5 py-2 text-xs font-medium text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-60 transition"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setEditingService(null);
                  setModalMode('create');
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-[#541b0c] px-4 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-[#38150e]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add Service</span>
              </button>
            </>
          }
        />

        <div className="px-5 py-6 md:px-8 space-y-5">
          {/* Summary Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="flex items-center gap-4 rounded-xl border border-[#4a1a11]/15 bg-white px-5 py-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[#541b0c]">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#494949]">
                  Total Services
                </p>
                <p className="mt-0.5 text-2xl font-bold text-[#2c2c2c]">
                  {summary.totalServices}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-xl border border-[#4a1a11]/15 bg-white px-5 py-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#494949]">
                  Active
                </p>
                <p className="mt-0.5 text-2xl font-bold text-emerald-800">
                  {summary.activeServices}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4 rounded-xl border border-[#4a1a11]/15 bg-white px-5 py-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-amber-700">
                <Archive className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-medium text-[#494949]">
                  Archived
                </p>
                <p className="mt-0.5 text-2xl font-bold text-amber-800">
                  {summary.inactiveServices}
                </p>
              </div>
            </div>
          </div>

          {/* Search Bar & Nested Filter Controls */}
          <div className="flex flex-col gap-3 rounded-xl border border-[#4a1a11]/15 bg-white p-4 shadow-[0_2px_8px_rgba(74,26,17,0.06)] sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#494949]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                maxLength={MAX_SERVICE_SEARCH_LENGTH}
                placeholder="Search services..."
                aria-label="Search services"
                className="w-full rounded-lg border border-[#4a1a11]/20 bg-white py-2 pl-9 pr-9 text-sm text-[#2c2c2c] placeholder:text-[#494949]/70 focus:border-[#541b0c] focus:outline-none focus:ring-2 focus:ring-[#541b0c]/15"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[#494949] hover:bg-gray-100 hover:text-[#2c2c2c]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>

            <ServiceFilterDropdown
              categories={categories}
              selectedCategory={query.category}
              selectedSubcategory={query.subcategory}
              onSelectFilter={handleSelectFilter}
            />

            <div className="flex items-center gap-2">
              <label htmlFor="services-status-filter" className="sr-only">
                Filter by status
              </label>
              <select
                id="services-status-filter"
                value={query.status}
                onChange={(e) => {
                  const nextStatus = e.target.value as ServiceStatusFilter;
                  setQuery((prev) => ({
                    ...prev,
                    status: nextStatus,
                    page: 1,
                  }));
                }}
                aria-label="Filter by status"
                className="rounded-lg border border-[#4a1a11]/25 bg-white px-3 py-2.5 text-sm font-medium text-[#2c2c2c] focus:border-[#541b0c] focus:outline-none focus:ring-2 focus:ring-[#541b0c]/15"
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Archived Only</option>
              </select>
            </div>
          </div>

          {/* Feedback Banners */}
          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-3 text-sm font-medium ${
                feedback.type === 'error'
                  ? 'border-red-300 bg-red-50 text-red-800'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-800'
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

          {error && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={triggerRefresh}
                className="rounded-lg bg-[#541b0c] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#38150e]"
              >
                Retry
              </button>
            </div>
          )}

          {/* Main Content: Loading / Empty / Service Grid */}
          {initialLoading ? (
            <div className="flex items-center justify-center rounded-xl border border-[#4a1a11]/15 bg-white p-12 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <Loader2 className="mr-3 h-6 w-6 animate-spin text-[#541b0c]" aria-hidden="true" />
              <span className="text-sm font-medium text-[#494949]">Loading services...</span>
            </div>
          ) : services.length === 0 ? (
            <div className="rounded-xl border border-[#4a1a11]/15 bg-white p-10 text-center shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <p className="text-base font-semibold text-[#2c2c2c]">
                {hasActiveSearchOrFilter ? 'No services found' : 'No services added yet'}
              </p>
              <p className="mt-1 text-xs text-[#494949]">
                {hasActiveSearchOrFilter
                  ? 'Try adjusting your search query or clearing the active category/subcategory filter.'
                  : 'Create your first independent service offering to begin managing services here.'}
              </p>
              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                {searchInput && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="rounded-lg border border-[#4a1a11]/20 bg-white px-4 py-2 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3]"
                  >
                    Clear search
                  </button>
                )}
                {(query.category || query.status !== 'all') && (
                  <button
                    type="button"
                    onClick={() =>
                      setQuery((prev) => ({
                        ...prev,
                        category: '',
                        subcategory: '',
                        status: 'all',
                        page: 1,
                      }))
                    }
                    className="rounded-lg border border-[#4a1a11]/20 bg-white px-4 py-2 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3]"
                  >
                    Clear filters
                  </button>
                )}
                {!hasActiveSearchOrFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingService(null);
                      setModalMode('create');
                    }}
                    className="rounded-lg bg-[#541b0c] px-4 py-2 text-xs font-semibold text-white hover:bg-[#38150e]"
                  >
                    + Add Service
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-7 md:grid-cols-2 lg:grid-cols-3">
                {services.map((service) => (
                  <ServiceCard
                    key={service._id}
                    service={service}
                    busy={busyServiceId === service._id || isFetching}
                    onEdit={(item) => {
                      setFeedback(null);
                      setEditingService(item);
                      setModalMode('edit');
                    }}
                    onToggleActive={handleToggleActive}
                    onDelete={(item) => {
                      setFeedback(null);
                      setDeleteError(null);
                      setDeleteConflict409(false);
                      setPendingDelete(item);
                    }}
                  />
                ))}
              </div>

              {/* Pagination */}
              {pagination.totalPages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#4a1a11]/15 bg-white px-4 py-3 text-sm text-[#494949] shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
                  <span>
                    Page <strong className="text-[#2c2c2c]">{pagination.page}</strong> of{' '}
                    <strong className="text-[#2c2c2c]">{pagination.totalPages}</strong> (
                    {pagination.totalCount} total)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={pagination.page <= 1 || isFetching}
                      onClick={() => handlePageChange(Math.max(1, pagination.page - 1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#4a1a11]/20 px-3 py-1.5 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={pagination.page >= pagination.totalPages || isFetching}
                      onClick={() =>
                        handlePageChange(Math.min(pagination.totalPages, pagination.page + 1))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#4a1a11]/20 px-3 py-1.5 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Next
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Add / Edit Service Modal */}
      <FormModal
        open={modalMode !== null}
        title={
          modalMode === 'edit' && editingService
            ? `Edit Service: ${editingService.title}`
            : 'Add Service'
        }
        disableClose={formSubmitting}
        onClose={() => {
          setModalMode(null);
          setEditingService(null);
        }}
      >
        {modalMode !== null && (
          <ServiceForm
            key={editingService?._id ?? `create-${query.category}-${query.subcategory}`}
            mode={modalMode}
            categories={categories}
            initialService={modalMode === 'edit' ? editingService : null}
            defaultCategory={query.category}
            defaultSubcategory={query.subcategory}
            onSubmittingChange={setFormSubmitting}
            onCancel={() => {
              setModalMode(null);
              setEditingService(null);
            }}
            onSuccess={(saved) => {
              const wasEdit = modalMode === 'edit';
              setModalMode(null);
              setEditingService(null);
              setFeedback({
                type: 'success',
                message: wasEdit
                  ? `Updated service "${saved.title}".`
                  : `Added service "${saved.title}".`,
              });
              triggerRefresh();
            }}
          />
        )}
      </FormModal>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Delete "${pendingDelete?.title ?? ''}"?`}
        description="This action permanently deletes the service and its uploaded images. Services linked to existing payment or order records cannot be permanently deleted and should be archived instead."
        confirmLabel="Delete Service"
        confirmTone="danger"
        busy={deleteBusy}
        errorMessage={deleteError}
        alternativeAction={
          deleteConflict409 && pendingDelete && pendingDelete.isActive
            ? {
                label: 'Archive Service Instead',
                onClick: async () => {
                  const target = pendingDelete;
                  setDeleteError(null);
                  setDeleteConflict409(false);
                  setPendingDelete(null);
                  await handleToggleActive(target);
                },
              }
            : null
        }
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          setDeleteError(null);
          setDeleteConflict409(false);
          setPendingDelete(null);
        }}
      />
    </AdminShell>
  );
}
