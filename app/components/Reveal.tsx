'use client';

import React, { useEffect, useRef, useState } from 'react';

type RevealVariant = 'fadeUp' | 'fadeLeft' | 'fadeRight' | 'scaleIn';

interface RevealProps {
  children: React.ReactNode;
  variant?: RevealVariant;
  delay?: number;
  className?: string;
}

export default function Reveal({
  children,
  variant = 'fadeUp',
  delay = 0,
  className = '',
}: RevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<'initial' | 'hidden' | 'visible'>('initial');

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let observer: IntersectionObserver | null = null;
    const rafId = window.requestAnimationFrame(() => {
      if (
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        !('IntersectionObserver' in window)
      ) {
        setPhase('visible');
        return;
      }

      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.96) {
        setPhase('visible');
        return;
      }

      setPhase('hidden');

      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              setPhase('visible');
              observer?.unobserve(el);
              break;
            }
          }
        },
        { threshold: 0.08, rootMargin: '0px 0px -24px 0px' }
      );

      observer.observe(el);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, []);

  const hiddenTransform =
    variant === 'fadeLeft'
      ? '-translate-x-7 opacity-0'
      : variant === 'fadeRight'
        ? 'translate-x-7 opacity-0'
        : variant === 'scaleIn'
          ? 'scale-[0.96] opacity-0'
          : 'translate-y-6 opacity-0';

  const visibleTransform =
    variant === 'scaleIn'
      ? 'scale-100 opacity-100'
      : 'translate-x-0 translate-y-0 opacity-100';

  return (
    <div
      ref={ref}
      className={`transition-[opacity,transform] duration-700 ease-out will-change-[opacity,transform] ${
        phase === 'hidden' ? hiddenTransform : visibleTransform
      } ${className}`}
      style={{ transitionDelay: phase === 'visible' && delay > 0 ? `${delay}ms` : undefined }}
    >
      {children}
    </div>
  );
}
