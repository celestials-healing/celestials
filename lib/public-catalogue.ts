import { connectToDatabase } from '@/lib/mongodb';
import Course from '@/models/Course';
import ProductModel from '@/models/Product';
import type { Product } from '@/app/types/product';
import type { Product as CourseProduct } from '@/app/types/product2';

const PUBLIC_CATALOGUE_LIMIT = 100;

interface ProductLeanDoc {
  _id: unknown;
  name: string;
  description?: string;
  deliveryInfo?: string;
  onSale?: string;
  priceDrop?: number;
  imageUrls?: string[];
  price: number;
  fields?: string[];
}

interface CourseLeanDoc {
  _id: unknown;
  title: string;
  description: string;
  imageUrls?: string[];
  bulletPoints?: string[];
  fields?: string[];
  originalPrice?: number;
  discountedPrice?: number;
}

/**
 * Loads public catalogue products directly from MongoDB on the server without
 * self-fetching via NEXT_PUBLIC_SITE_URL. Fails gracefully to [] on query errors.
 */
export async function getPublicProducts(): Promise<Product[]> {
  try {
    await connectToDatabase();
    const products = await ProductModel.find({ isArchived: { $ne: true } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(PUBLIC_CATALOGUE_LIMIT)
      .select('-__v')
      .lean<ProductLeanDoc[]>();

    return products.map((product) => ({
      _id: String(product._id),
      name: product.name,
      description: product.description ?? '',
      deliveryInfo: product.deliveryInfo ?? '',
      onSale: product.onSale ?? 'No',
      priceDrop: product.priceDrop ?? 0,
      imageUrls: Array.isArray(product.imageUrls) ? product.imageUrls : [],
      price: product.price,
      fields: Array.isArray(product.fields) ? product.fields : [],
    }));
  } catch (error) {
    console.error('Error fetching public products:', error);
    return [];
  }
}

/**
 * Loads public courses directly from MongoDB on the server without
 * self-fetching via NEXT_PUBLIC_SITE_URL. Fails gracefully to [] on query errors.
 */
export async function getPublicCourses(): Promise<CourseProduct[]> {
  try {
    await connectToDatabase();
    const courses = await Course.find({ isArchived: { $ne: true } })
      .sort({ createdAt: -1, _id: -1 })
      .limit(PUBLIC_CATALOGUE_LIMIT)
      .select('-__v')
      .lean<CourseLeanDoc[]>();

    return courses.map((course) => ({
      _id: String(course._id),
      title: course.title,
      description: course.description,
      imageUrls: Array.isArray(course.imageUrls) ? course.imageUrls : [],
      bulletPoints: Array.isArray(course.bulletPoints) ? course.bulletPoints : [],
      fields: Array.isArray(course.fields) ? course.fields : [],
      originalPrice: course.originalPrice,
      discountedPrice: course.discountedPrice,
    }));
  } catch (error) {
    console.error('Error fetching public courses:', error);
    return [];
  }
}
