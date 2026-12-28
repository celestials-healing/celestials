'use client';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Mail, Check, X, Eye, Loader2, Filter, ShieldAlert, Trash2 } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import AdminShell from '../_components/AdminShell';
import AdminPageHeader from '../_components/AdminPageHeader';
import ConfirmDialog from '../_components/ConfirmDialog';

interface ContactMessage {
  _id: string;
  name: string;
  email: string;
  message: string;
  status: 'new' | 'read' | 'replied';
  approved: boolean;
  createdAt: string;
  updatedAt: string;
}

export default function AdminContactsPage() {
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'approved' | 'pending'>('all');
  const [selectedMessage, setSelectedMessage] = useState<ContactMessage | null>(null);
  const [pendingDeleteMessage, setPendingDeleteMessage] = useState<ContactMessage | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [accessDeniedStatus, setAccessDeniedStatus] = useState<401 | 403 | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleAuthFailure = useCallback((status: number) => {
    setMessages([]);
    setSelectedMessage(null);
    if (status === 401) {
      setAccessDeniedStatus(401);
      setErrorMessage('Your session is missing or expired. Please sign in as an administrator.');
      return true;
    }
    if (status === 403) {
      setAccessDeniedStatus(403);
      setErrorMessage('Forbidden: Administrator access is required to view contact enquiries.');
      return true;
    }
    return false;
  }, []);

  const handleFilterChange = (nextFilter: 'all' | 'approved' | 'pending') => {
    setIsLoading(true);
    setErrorMessage(null);
    setFilter(nextFilter);
  };

  useEffect(() => {
    let active = true;

    const loadMessages = async () => {
      try {
        let url = '/api/Contact';
        if (filter === 'approved') {
          url += '?approved=true';
        } else if (filter === 'pending') {
          url += '?approved=false';
        }

        const response = await fetch(url, {
          credentials: 'include',
          headers: apiClient.getAuthHeaders(),
        });
        if (!active) return;

        if (handleAuthFailure(response.status)) {
          return;
        }

        const data = await response.json();
        if (!active) return;

        if (response.ok && data.success) {
          setAccessDeniedStatus(null);
          setErrorMessage(null);
          setMessages(data.data);
        } else {
          setMessages([]);
          setSelectedMessage(null);
          setErrorMessage(data.message || 'Failed to load messages.');
        }
      } catch (error) {
        console.error('Error fetching messages:', error);
        if (active) {
          setErrorMessage('Unable to fetch contact messages.');
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    void loadMessages();
    return () => {
      active = false;
    };
  }, [filter, handleAuthFailure]);

  const updateApproval = async (id: string, approved: boolean) => {
    setActionLoading(id);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/Contact/${id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: apiClient.getAuthHeaders(true),
        body: JSON.stringify({ approved }),
      });

      if (handleAuthFailure(response.status)) {
        return;
      }

      const data = await response.json();

      if (response.ok && data.success) {
        setMessages((prev) =>
          prev.map((msg) => (msg._id === id ? { ...msg, approved } : msg))
        );
        if (selectedMessage?._id === id) {
          setSelectedMessage({ ...selectedMessage, approved });
        }
      } else {
        setErrorMessage(data.message || 'Failed to update message.');
      }
    } catch (error) {
      console.error('Error updating message:', error);
      setErrorMessage('Failed to update message.');
    } finally {
      setActionLoading(null);
    }
  };

  const handleApprove = (id: string) => updateApproval(id, true);
  const handleReject = (id: string) => updateApproval(id, false);

  const handleConfirmDelete = async () => {
    if (!pendingDeleteMessage) return;
    const id = pendingDeleteMessage._id;

    setActionLoading(id);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/Contact/${id}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: apiClient.getAuthHeaders(),
      });

      if (handleAuthFailure(response.status)) {
        setPendingDeleteMessage(null);
        return;
      }

      const data = await response.json();

      if (response.ok && data.success) {
        setMessages((prev) => prev.filter((msg) => msg._id !== id));
        if (selectedMessage?._id === id) {
          setSelectedMessage(null);
        }
        setPendingDeleteMessage(null);
      } else {
        setErrorMessage(data.message || 'Failed to delete message.');
        setPendingDeleteMessage(null);
      }
    } catch (error) {
      console.error('Error deleting message:', error);
      setErrorMessage('Failed to delete message.');
      setPendingDeleteMessage(null);
    } finally {
      setActionLoading(null);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (accessDeniedStatus === 401) {
    return (
      <div className="min-h-screen bg-[#fdf5e9] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-8 text-center">
          <ShieldAlert className="w-12 h-12 text-[#541b0c] mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-[#2c2c2c] mb-2">
            Authentication Required
          </h1>
          <p className="text-sm text-[#494949] mb-6">
            {errorMessage || 'Please sign in with an administrator account to access contact enquiries.'}
          </p>
          <Link
            href="/login"
            className="inline-block px-5 py-2.5 bg-[#541b0c] text-white text-sm font-medium rounded-lg hover:bg-[#38150e] transition-colors"
          >
            Go to Login
          </Link>
        </div>
      </div>
    );
  }

  if (accessDeniedStatus === 403) {
    return (
      <div className="min-h-screen bg-[#fdf5e9] flex items-center justify-center px-4">
        <div className="max-w-md w-full bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-8 text-center">
          <ShieldAlert className="w-12 h-12 text-red-600 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-[#2c2c2c] mb-2">
            Access Denied
          </h1>
          <p className="text-sm text-[#494949] mb-6">
            {errorMessage || 'You do not have administrator permissions to view or manage contact enquiries.'}
          </p>
          <Link
            href="/"
            className="inline-block px-5 py-2.5 bg-[#541b0c] text-white text-sm font-medium rounded-lg hover:bg-[#38150e] transition-colors"
          >
            Return Home
          </Link>
        </div>
      </div>
    );
  }

  const filteredMessages = messages;

  return (
    <AdminShell pageTitle="Messages">
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
        <AdminPageHeader
          title="Contact Messages"
          subtitle="Manage and respond to customer inquiries"
        />

        <div className="px-5 py-6 md:px-8 space-y-5">
          {errorMessage && (
            <div className="bg-red-50 border border-red-300 text-red-700 px-4 py-3 rounded-xl text-sm">
              {errorMessage}
            </div>
          )}

          {/* Filters */}
          <div className="bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-4">
            <div className="flex flex-wrap items-center gap-3">
              <Filter className="w-4 h-4 text-[#541b0c]" />
              <button
                onClick={() => handleFilterChange('all')}
                className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  filter === 'all'
                    ? 'bg-[#541b0c] text-white'
                    : 'bg-[#fdf3e3] text-[#4a1a11] hover:bg-[#f6cf92]/60'
                }`}
              >
                All{filter === 'all' ? ` (${messages.length})` : ''}
              </button>
              <button
                onClick={() => handleFilterChange('pending')}
                className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  filter === 'pending'
                    ? 'bg-[#541b0c] text-white'
                    : 'bg-[#fdf3e3] text-[#4a1a11] hover:bg-[#f6cf92]/60'
                }`}
              >
                Pending
              </button>
              <button
                onClick={() => handleFilterChange('approved')}
                className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                  filter === 'approved'
                    ? 'bg-[#541b0c] text-white'
                    : 'bg-[#fdf3e3] text-[#4a1a11] hover:bg-[#f6cf92]/60'
                }`}
              >
                Approved
              </button>
            </div>
          </div>

          {/* Loading State */}
          {isLoading ? (
            <div className="flex justify-center items-center rounded-xl border border-[#4a1a11]/15 bg-white py-12 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
              <Loader2 className="w-7 h-7 animate-spin text-[#541b0c]" />
            </div>
          ) : (
            <div className="grid lg:grid-cols-2 gap-5">
              {/* Messages List */}
              <div className="space-y-3.5">
                {filteredMessages.length === 0 ? (
                  <div className="bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-8 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[#541b0c]">
                      <Mail className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-medium text-[#2c2c2c]">No messages found</p>
                  </div>
                ) : (
                  filteredMessages.map((message) => (
                    <div
                      key={message._id}
                      className={`bg-white rounded-xl border p-5 cursor-pointer transition-all shadow-[0_2px_8px_rgba(74,26,17,0.06)] hover:shadow-[0_4px_14px_rgba(74,26,17,0.1)] ${
                        selectedMessage?._id === message._id
                          ? 'ring-2 ring-[#541b0c] border-[#541b0c]'
                          : 'border-[#4a1a11]/15'
                      }`}
                      onClick={() => setSelectedMessage(message)}
                    >
                      <div className="flex items-start justify-between mb-2.5 gap-3">
                        <div className="flex-1 min-w-0">
                          <h3 className="font-semibold text-[#2c2c2c] text-base truncate">{message.name}</h3>
                          <p className="text-xs text-[#494949] truncate">{message.email}</p>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0 ${
                            message.approved
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {message.approved ? 'Approved' : 'Pending'}
                        </span>
                      </div>
                      <p className="text-[#494949] text-sm mb-3 line-clamp-2">{message.message}</p>
                      <p className="text-xs text-[#494949]/80">{formatDate(message.createdAt)}</p>
                    </div>
                  ))
                )}
              </div>

              {/* Message Detail */}
              <div className="lg:sticky lg:top-20 lg:h-fit">
                {selectedMessage ? (
                  <div className="bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-6">
                    <div className="flex items-start justify-between mb-5 gap-3 border-b border-[#4a1a11]/10 pb-4">
                      <div>
                        <h2 className="text-xl font-bold text-[#2c2c2c] mb-1">
                          {selectedMessage.name}
                        </h2>
                        <a href={`mailto:${selectedMessage.email}`} className="text-sm text-[#541b0c] hover:underline">
                          {selectedMessage.email}
                        </a>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0 ${
                          selectedMessage.approved
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        {selectedMessage.approved ? 'Approved' : 'Pending'}
                      </span>
                    </div>

                    <div className="mb-5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-[#494949] mb-2">Message</h3>
                      <p className="text-sm text-[#2c2c2c] leading-relaxed whitespace-pre-wrap">{selectedMessage.message}</p>
                    </div>

                    <div className="mb-6 text-xs text-[#494949] space-y-1">
                      <p>Received: {formatDate(selectedMessage.createdAt)}</p>
                      {selectedMessage.updatedAt !== selectedMessage.createdAt && (
                        <p>Updated: {formatDate(selectedMessage.updatedAt)}</p>
                      )}
                    </div>

                    {/* Action Buttons */}
                    <div className="flex gap-3">
                      {!selectedMessage.approved ? (
                        <button
                          onClick={() => handleApprove(selectedMessage._id)}
                          disabled={actionLoading === selectedMessage._id}
                          className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 text-white text-sm font-medium rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {actionLoading === selectedMessage._id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4" />
                          )}
                          Approve
                        </button>
                      ) : (
                        <button
                          onClick={() => handleReject(selectedMessage._id)}
                          disabled={actionLoading === selectedMessage._id}
                          className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-600 text-white text-sm font-medium rounded-lg hover:bg-amber-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {actionLoading === selectedMessage._id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <X className="w-4 h-4" />
                          )}
                          Unapprove
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingDeleteMessage(selectedMessage)}
                        disabled={actionLoading === selectedMessage._id}
                        aria-label="Delete message"
                        title="Delete message"
                        className="px-4 py-2.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {actionLoading === selectedMessage._id ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-white rounded-xl border border-[#4a1a11]/15 shadow-[0_2px_8px_rgba(74,26,17,0.06)] p-10 text-center">
                    <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 text-[#541b0c]">
                      <Eye className="w-5 h-5" />
                    </div>
                    <p className="text-sm font-medium text-[#2c2c2c]">Select a message to view details</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={pendingDeleteMessage !== null}
        title="Delete this enquiry?"
        description={
          pendingDeleteMessage
            ? `Are you sure you want to permanently delete the enquiry from "${pendingDeleteMessage.name}"?`
            : 'Are you sure you want to permanently delete this enquiry?'
        }
        confirmLabel="Delete Message"
        confirmTone="danger"
        busy={
          pendingDeleteMessage !== null && actionLoading === pendingDeleteMessage._id
        }
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!actionLoading) {
            setPendingDeleteMessage(null);
          }
        }}
      />
    </AdminShell>
  );
}