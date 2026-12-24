'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Image from 'next/image';
import CheckoutButton from '@/app/components/CheckoutButton';
import { getProductDisplayPrice } from '@/lib/pricing';
import WaveBackdrop from '@/app/components/WaveBackdrop';

type Product = {
  _id: string;
  name: string;
  description: string;
  deliveryInfo: string;
  onSale: string; // or 'Yes' | 'No'
  priceDrop: number;
  price: number;
  imageUrls: string[];
};

type LoadStatus = 'loading' | 'loaded' | 'not_found' | 'error';

const ProductClient = () => {
  const { id } = useParams();
  const productId = Array.isArray(id) ? id[0] : id;
  const [product, setProduct] = useState<Product | null>(null);
  const [status, setStatus] = useState<LoadStatus>(productId ? 'loading' : 'not_found');
  const [errorMessage, setErrorMessage] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!productId) {
      return;
    }

    let active = true;

    const fetchProduct = async () => {
      try {
        const res = await fetch(`/api/products/${encodeURIComponent(productId)}`);
        let data: { product?: Product; message?: string } | null = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }

        if (!active) return;

        if (res.status === 400 || res.status === 404) {
          setProduct(null);
          setStatus('not_found');
          return;
        }

        if (!res.ok) {
          setProduct(null);
          setErrorMessage(data?.message || 'Unable to load product details. Please try again.');
          setStatus('error');
          return;
        }

        if (!data?.product) {
          setProduct(null);
          setStatus('not_found');
          return;
        }

        setProduct(data.product);
        setStatus('loaded');
      } catch {
        if (!active) return;
        setProduct(null);
        setErrorMessage('Network error while loading product. Please try again.');
        setStatus('error');
      }
    };

    fetchProduct();
    return () => {
      active = false;
    };
  }, [productId, retryToken]);

  if (status === 'loading') {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center p-10 overflow-hidden">
        <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
        <p className="relative z-10 text-center text-lg font-medium text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>Loading...</p>
      </div>
    );
  }

  if (status === 'not_found') {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center px-4 py-12 overflow-hidden">
        <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
        <div className="relative z-10 max-w-md w-full bg-[#fdf5e9]/95 border border-[#4a1a11]/15 rounded-3xl shadow-xl p-8 text-center">
          <h1 className="text-2xl font-bold text-[#4a1a11] mb-2" style={{ fontFamily: 'Playfair Display' }}>Product Not Found</h1>
          <p className="text-[#4a1a11]/85 mb-6">
            The product you are looking for does not exist or may no longer be available.
          </p>
          <Link
            href="/products"
            className="inline-block px-7 py-3 bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white font-semibold rounded-full shadow-md hover:shadow-lg transition"
          >
            Back to Products
          </Link>
        </div>
      </div>
    );
  }

  if (status === 'error' || !product) {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center px-4 py-12 overflow-hidden">
        <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
        <div className="relative z-10 max-w-md w-full bg-[#fdf5e9]/95 border border-[#4a1a11]/15 rounded-3xl shadow-xl p-8 text-center">
          <h1 className="text-2xl font-bold text-[#4a1a11] mb-2" style={{ fontFamily: 'Playfair Display' }}>Unable to Load Product</h1>
          <p className="text-[#4a1a11]/85 mb-6">{errorMessage || 'Something went wrong.'}</p>
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                setStatus('loading');
                setErrorMessage('');
                setRetryToken((prev) => prev + 1);
              }}
              className="px-6 py-3 bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white font-semibold rounded-full shadow-md hover:shadow-lg transition cursor-pointer"
            >
              Try Again
            </button>
            <Link
              href="/products"
              className="px-6 py-3 border border-[#4a1a11]/30 bg-white/80 text-[#4a1a11] font-semibold rounded-full hover:bg-white transition"
            >
              Back to Products
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayPricing = getProductDisplayPrice(product);
  const images = Array.isArray(product.imageUrls) ? product.imageUrls : [];

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pt-12 pb-28 sm:pb-32 px-5 sm:px-6 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
      <div className="relative z-10 max-w-6xl mx-auto rounded-3xl border border-[#4a1a11]/15 bg-[#fdf5e9]/90 backdrop-blur-sm p-6 sm:p-10 shadow-[0_20px_48px_-12px_rgba(74,26,17,0.2)] grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 items-start">
        {/* Left: images */}
        <div className="flex flex-col sm:flex-row gap-4 sm:gap-6 items-center sm:items-start animate-celestial-fade-left">
          {images.length > 0 ? (
            <>
              <div className="flex sm:flex-col gap-3 order-2 sm:order-1">
                {images.map((img, i) => (
                  <Image
                    key={i}
                    src={img}
                    alt={product.name}
                    width={80}
                    height={80}
                    className="rounded-xl border border-[#4a1a11]/15 shadow-sm object-cover"
                  />
                ))}
              </div>
              <Image
                src={images[0]}
                alt={product.name}
                width={420}
                height={420}
                className="rounded-2xl border-2 border-[#f6cf92]/75 shadow-lg object-cover order-1 sm:order-2 max-w-full"
              />
            </>
          ) : (
            <div className="w-full max-w-[400px] h-[360px] bg-[#f6cf92]/30 border border-[#4a1a11]/15 rounded-2xl flex items-center justify-center text-[#4a1a11]/60">
              No image available
            </div>
          )}
        </div>

        {/* Right: info */}
        <div className="animate-celestial-fade-right">
          <h1 className="text-3xl sm:text-4xl font-bold italic text-[#4a1a11] mb-3" style={{ fontFamily: 'Playfair Display' }}>
            {product.name}
          </h1>
          <div className="h-[3px] w-14 rounded-full bg-[#cf985c] mb-5" aria-hidden="true" />
          <div className="flex items-center space-x-3 mb-4">
            {displayPricing.isOnSale && displayPricing.originalPrice !== null && (
              <span className="text-xl font-medium line-through text-[#4a1a11]/50">
                ₹{displayPricing.originalPrice}
              </span>
            )}
            <span className="text-3xl font-bold text-[#541b0c]" style={{ fontFamily: 'Playfair Display' }}>
              {displayPricing.sellingPrice !== null
                ? `₹${displayPricing.sellingPrice}`
                : 'Price unavailable'}
            </span>
          </div>

          <p className="mb-6 font-medium text-[#4a1a11]/90">
            Delivery Info: <span className="font-bold text-[#4a1a11]">{product.deliveryInfo}</span>
          </p>

          <div className="w-40 px-6 py-3 bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.4),0_3px_0_0_rgba(235,193,138,0.8)] hover:-translate-y-0.5 transition-all text-center">
            <CheckoutButton itemType="product" itemId={product._id} />
          </div>

          <div className="mt-8 border-t border-[#4a1a11]/15 pt-5">
            <h2 className="text-lg font-semibold mb-2 text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
              Description
            </h2>
            <p className="text-[#4a1a11]/85 leading-relaxed">{product.description}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProductClient;
