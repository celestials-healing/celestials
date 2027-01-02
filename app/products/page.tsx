import type { Metadata } from "next";
import ProductsSection from "./ProductsSection";
import { getPublicProducts } from "@/lib/public-catalogue";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Spiritual Wellness Products",
  description:
    "Browse curated holistic wellness products, crystals, and healing essentials from Celestials Healing.",
};

export default async function Home() {
  const products = await getPublicProducts();
  return (
    <div>
      <div className="relative bg-gradient-to-b from-[#f6cf92] to-[#fbe8cb] h-14 sm:h-20 overflow-hidden" aria-hidden="true">
        <svg viewBox="0 0 1440 80" className="block absolute -bottom-px left-0 right-0 h-full w-full" preserveAspectRatio="none">
          <path d="M 0 28 C 360 72, 760 6, 1140 46 C 1290 62, 1385 52, 1440 36 L 1440 80 L 0 80 Z" fill="#fff8ec" fillOpacity="0.45" />
          <path d="M 0 42 C 360 80, 760 16, 1140 54 C 1290 68, 1385 60, 1440 48 L 1440 80 L 0 80 Z" fill="#fdf5e9" />
        </svg>
      </div>
      <ProductsSection products={products} />
    </div>
  );
}