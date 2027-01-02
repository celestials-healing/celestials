import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Product Details',
  description: 'View healing product details, pricing, and delivery information from Celestials Healing.',
};

export default function ProductDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
