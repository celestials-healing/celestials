import React from 'react';
import ProductCard from './ProductCard';
import { Product } from '../types/product';
import WaveBackdrop from '../components/WaveBackdrop';
import Reveal from '../components/Reveal';

interface Props {
  products: Product[];
  category?: 'Reiki' | 'Astrology' | 'Yoga'; // Optional category filter
  title?: string; // Optional custom title
}

const ProductsSection: React.FC<Props> = ({ products, category, title }) => {
  // Filter products based on category if provided
  const filteredProducts: Product[] = category
    ? products.filter((product: Product) =>
      product.fields && product.fields.includes(category)
    )
    : products;

  if (!filteredProducts || filteredProducts.length === 0) {
    const categoryText: string = category ? ` for ${category}` : '';
    return (
      <div className="relative bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#fbe8cb] overflow-hidden text-[#4a1a11] pt-14 pb-28 sm:pb-32">
        <WaveBackdrop variant="flowA" bottomColor="#fbe8cb" />
        <section className="relative z-10 px-4 max-w-7xl mx-auto">
          <div className="flex items-center justify-center gap-4 max-w-md mx-auto mb-3" aria-hidden="true">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
            <svg viewBox="0 0 64 36" className="h-6 w-11 shrink-0 text-[#cf985c]">
              <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
              <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
              <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
            </svg>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
          </div>
          <div className="flex items-center justify-center text-center">
            <h1
              className="text-4xl sm:text-5xl md:text-6xl font-bold italic mb-5 text-[#4a1a11]"
              style={{ fontFamily: 'Playfair Display' }}
            >
              {title || `${category || 'Our'} Products`}
            </h1>
          </div>
          <div className="text-center py-8 text-[#4a1a11]/80 text-lg">
            No products found{categoryText}.
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#fbe8cb] overflow-hidden text-[#4a1a11] pt-14 pb-28 sm:pb-32">
      <WaveBackdrop variant="flowA" bottomColor="#fbe8cb" />
      <section className="relative z-10 px-4 max-w-7xl mx-auto">
        <Reveal variant="fadeUp">
          <div className="flex items-center justify-center gap-4 max-w-md mx-auto mb-3" aria-hidden="true">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
            <svg viewBox="0 0 64 36" className="h-6 w-11 shrink-0 text-[#cf985c]">
              <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
              <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
              <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
            </svg>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
          </div>
          <div className="flex items-center justify-center text-center">
            <h1
              className="text-4xl sm:text-5xl md:text-6xl font-bold italic mb-4 text-[#4a1a11]"
              style={{ fontFamily: 'Playfair Display' }}
            >
              {title || `${category || 'Our'} Products`}
            </h1>
          </div>
          
          {/* Show count of products */}
          <div className="text-center mb-10">
            <p className="text-base sm:text-lg text-[#4a1a11]/85 italic">
              {filteredProducts.length} product{filteredProducts.length !== 1 ? 's' : ''} found
              {category && ` in ${category}`}
            </p>
          </div>
        </Reveal>

        <div className="grid gap-6 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {filteredProducts.map((product: Product, index: number) => (
            <Reveal key={product._id} variant="fadeUp" delay={Math.min(index * 70, 280)}>
              <ProductCard product={product} />
            </Reveal>
          ))}
        </div>
      </section>
    </div>
  );
};

export default ProductsSection;