import Image from "next/image";
import { Product } from "../types/product";
import Link from "next/link";
import { getProductDisplayPrice } from "@/lib/pricing";

type Props = {
  product: Product;
};

const ProductCard = ({ product }: Props) => {
  const displayPricing = getProductDisplayPrice(product);

  return (
    <div className="rounded-2xl border border-[#4a1a11]/12 bg-[#fdf5e9]/95 p-4 shadow-[0_12px_28px_-10px_rgba(74,26,17,0.14)] hover:shadow-[0_18px_36px_-10px_rgba(74,26,17,0.24)] hover:-translate-y-1 transition-all duration-300">
      <Link href={`/products/${product._id}`} className="block overflow-hidden rounded-xl mb-4">
        <Image
          src={product.imageUrls[0]}
          alt={product.name}
          width={400}
          height={208}
          unoptimized
          className="w-full h-52 object-cover transition-transform duration-300 hover:scale-105"
        />
      </Link>
      <h2 className="text-lg font-bold text-[#4a1a11] mb-1.5" style={{ fontFamily: 'Playfair Display' }}>
        {product.name}
      </h2>
      <div className="flex items-center gap-2 font-semibold">
        {displayPricing.isOnSale && displayPricing.originalPrice !== null && (
          <span className="text-sm line-through text-[#4a1a11]/50">
            ₹{displayPricing.originalPrice}
          </span>
        )}
        <p className="text-[#541b0c]">
          {displayPricing.sellingPrice !== null
            ? `₹${displayPricing.sellingPrice}`
            : "Price unavailable"}
        </p>
      </div>
    </div>
  );
};

export default ProductCard;
