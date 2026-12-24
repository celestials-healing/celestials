'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Filter as FilterIcon, X } from 'lucide-react';
import type { ServiceCategoryOption } from '@/lib/services-shared';

interface ServiceFilterDropdownProps {
  categories: ServiceCategoryOption[];
  selectedCategory: string;
  selectedSubcategory: string;
  onSelectFilter: (category: string, subcategory: string) => void;
}

export default function ServiceFilterDropdown({
  categories,
  selectedCategory,
  selectedSubcategory,
  onSelectFilter,
}: ServiceFilterDropdownProps) {
  const [open, setOpen] = useState(false);
  const [activeSubmenuCategory, setActiveSubmenuCategory] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const hasActiveFilter = Boolean(selectedCategory);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        setActiveSubmenuCategory(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        setActiveSubmenuCategory(null);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const applyAndClose = (category: string, subcategory: string) => {
    onSelectFilter(category, subcategory);
    setOpen(false);
    setActiveSubmenuCategory(null);
  };

  const activeLabel = !selectedCategory
    ? 'Filter'
    : selectedSubcategory
      ? `${selectedCategory} → ${selectedSubcategory}`
      : `${selectedCategory} → All`;

  return (
    <div ref={containerRef} className="relative inline-flex items-center gap-2">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen((prev) => {
            const next = !prev;
            if (next) {
              setActiveSubmenuCategory(selectedCategory || null);
            }
            return next;
          });
        }}
        className={`inline-flex max-w-[16rem] items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold transition ${
          hasActiveFilter
            ? 'border-[#4A1A11] bg-[#4A1A11] text-white shadow'
            : 'border-[#4A1A11]/30 bg-white text-[#4A1A11] hover:bg-[#f6cf92]/30'
        }`}
      >
        <FilterIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{activeLabel}</span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {hasActiveFilter && (
        <button
          type="button"
          onClick={() => applyAndClose('', '')}
          className="inline-flex items-center gap-1 rounded-lg border border-[#4A1A11]/25 bg-white px-3 py-2 text-xs font-semibold text-[#4A1A11] hover:bg-[#f6cf92]/30"
          title="Clear category and subcategory filters"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          Clear filters
        </button>
      )}

      {open && (
        <div
          role="menu"
          aria-label="Service category and subcategory filter"
          className="absolute left-0 top-full z-40 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-[#4A1A11]/20 bg-white py-2 shadow-xl"
        >
          {/* Global All */}
          <button
            type="button"
            role="menuitem"
            onClick={() => applyAndClose('', '')}
            className={`flex w-full items-center justify-between px-4 py-2.5 text-left text-sm transition ${
              !selectedCategory
                ? 'bg-[#f6cf92]/35 font-semibold text-[#4A1A11]'
                : 'text-[#4D5557] hover:bg-[#f6cf92]/20 hover:text-[#4A1A11]'
            }`}
          >
            <span>All</span>
            {!selectedCategory && <Check className="h-4 w-4 text-[#4A1A11]" aria-hidden="true" />}
          </button>

          <div className="my-1 border-t border-[#4A1A11]/10" />

          {/* Categories with Nested Submenus */}
          {categories.map((cat) => {
            const isCategorySelected =
              selectedCategory.toLowerCase() === cat.name.toLowerCase();
            const isCategoryAll = isCategorySelected && !selectedSubcategory;
            const isSubmenuOpen = activeSubmenuCategory === cat.name;

            return (
              <div
                key={cat.name}
                className="relative"
                onMouseEnter={() => setActiveSubmenuCategory(cat.name)}
                onMouseLeave={() => setActiveSubmenuCategory(null)}
              >
                <div className="flex items-center">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => applyAndClose(cat.name, '')}
                    className={`flex flex-1 items-center justify-between px-4 py-2.5 text-left text-sm transition ${
                      isCategorySelected
                        ? 'bg-[#f6cf92]/35 font-semibold text-[#4A1A11]'
                        : 'text-[#4D5557] hover:bg-[#f6cf92]/20 hover:text-[#4A1A11]'
                    }`}
                  >
                    <span className="truncate">{cat.name}</span>
                    {isCategoryAll && (
                      <Check className="ml-2 h-4 w-4 shrink-0 text-[#4A1A11]" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label={`Toggle ${cat.name} subcategories`}
                    aria-expanded={isSubmenuOpen}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveSubmenuCategory((prev) =>
                        prev === cat.name ? null : cat.name
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowLeft') {
                        e.preventDefault();
                        setActiveSubmenuCategory(cat.name);
                      } else if (e.key === 'ArrowRight') {
                        e.preventDefault();
                        setActiveSubmenuCategory(null);
                      }
                    }}
                    className="mr-2 rounded p-1.5 text-[#4A1A11] hover:bg-[#f6cf92]/40"
                  >
                    <ChevronLeft
                      className="hidden h-4 w-4 md:block"
                      aria-hidden="true"
                    />
                    <ChevronRight
                      className={`h-4 w-4 transition-transform md:hidden ${
                        isSubmenuOpen ? 'rotate-90' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </div>

                {/* Responsive Submenu: Accordion inline on mobile, left-side flyout panel on desktop md+ */}
                {isSubmenuOpen && (
                  <div className="md:absolute md:right-full md:top-0 md:z-50 md:pr-1.5">
                    <div
                      role="menu"
                      aria-label={`${cat.name} subcategories`}
                      className="border-y border-[#4A1A11]/10 bg-[#fffaf2] py-1 md:w-72 md:max-w-[calc(100vw-2rem)] md:rounded-xl md:border md:border-[#4A1A11]/20 md:bg-white md:py-2 md:shadow-xl"
                    >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => applyAndClose(cat.name, '')}
                      className={`flex w-full items-center justify-between px-6 py-2 text-left text-sm md:px-4 ${
                        isCategoryAll
                          ? 'bg-[#f6cf92]/40 font-semibold text-[#4A1A11]'
                          : 'text-[#4D5557] hover:bg-[#f6cf92]/20 hover:text-[#4A1A11]'
                      }`}
                    >
                      <span>All</span>
                      {isCategoryAll && (
                        <Check className="h-4 w-4 shrink-0 text-[#4A1A11]" aria-hidden="true" />
                      )}
                    </button>

                    {cat.subcategories.map((sub) => {
                      const isSubSelected =
                        isCategorySelected &&
                        selectedSubcategory.toLowerCase() === sub.toLowerCase();

                      return (
                        <button
                          key={sub}
                          type="button"
                          role="menuitem"
                          onClick={() => applyAndClose(cat.name, sub)}
                          className={`flex w-full items-center justify-between px-6 py-2 text-left text-sm md:px-4 ${
                            isSubSelected
                              ? 'bg-[#f6cf92]/40 font-semibold text-[#4A1A11]'
                              : 'text-[#4D5557] hover:bg-[#f6cf92]/20 hover:text-[#4A1A11]'
                          }`}
                        >
                          <span className="truncate">{sub}</span>
                          {isSubSelected && (
                            <Check className="ml-2 h-4 w-4 shrink-0 text-[#4A1A11]" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {hasActiveFilter && (
            <>
              <div className="my-1 border-t border-[#4A1A11]/10" />
              <button
                type="button"
                role="menuitem"
                onClick={() => applyAndClose('', '')}
                className="flex w-full items-center justify-center px-4 py-2 text-xs font-semibold text-[#4A1A11] hover:bg-[#f6cf92]/25"
              >
                Clear filters
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
