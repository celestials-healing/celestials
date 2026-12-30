import Image from "next/image";
import Link from "next/link";
import { Product } from "../types/product2";

type Props = {
  product: Product;
};

const CourseCard = ({ product }: Props) => {
  const primaryImage =
    Array.isArray(product.imageUrls) &&
    typeof product.imageUrls[0] === 'string' &&
    product.imageUrls[0].trim()
      ? product.imageUrls[0].trim()
      : null;
  const titleText = product.title?.trim() || 'Course';

  return (
    <Link href={`/courses/${product._id}`}>
      <div className="w-full relative cursor-pointer">
        <div className="gradient-border-wrapper aspect-[5/5] w-[270px] sm:w-[300px] mx-auto rounded-full p-1 shadow-[0_18px_36px_-10px_rgba(74,26,17,0.22)]">
          <div className="relative w-full h-full rounded-full overflow-hidden bg-[#fdf5e9] p-5 flex flex-col items-center justify-center text-center group">
            {/* Small Circular Image or Fallback */}
            {primaryImage ? (
              <Image
                src={primaryImage}
                alt={titleText}
                width={80}
                height={80}
                unoptimized
                className="w-20 h-20 rounded-full object-cover border border-[#f6cf92] mb-3 shadow-xs"
              />
            ) : (
              <div
                aria-hidden="true"
                className="w-20 h-20 rounded-full bg-[#f6cf92]/45 border border-[#4a1a11]/20 flex items-center justify-center mb-3 text-[#4a1a11] text-2xl font-bold"
                style={{ fontFamily: 'Playfair Display' }}
              >
                {titleText.charAt(0).toUpperCase()}
              </div>
            )}

            <div className="transition duration-300 group-hover:blur-sm px-2">
              <h2 className="text-2xl sm:text-3xl font-bold text-[#4a1a11] line-clamp-2" style={{ fontFamily: 'Playfair Display' }}>
                {titleText}
              </h2>
              {/* <p className="text-sm text-[#4A1A11] truncate">{product.description}</p> */}
              {/* <p className="text-[#4A1A11] mb-2">₹{product.discountedPrice}</p> */}
            </div>

            <span className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition duration-300 bg-[#541b0c] text-white px-5 py-2 rounded-full text-sm font-semibold italic shadow-md whitespace-nowrap">
              Explore More
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
};

export default CourseCard;
