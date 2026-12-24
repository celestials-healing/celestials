import ProductsSection from "./ProductsSection";
import { Product } from "../../types/product";
import { requireAdminFromCookies } from "@/lib/auth";
import { connectToDatabase } from "@/lib/mongodb";
import ProductModel from "@/models/Product";

export const dynamic = "force-dynamic";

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
  isArchived?: boolean;
  archivedAt?: Date | string | null;
}

async function getProducts(): Promise<Product[]> {
  await connectToDatabase();
  const products = await ProductModel.find({})
    .sort({ createdAt: -1 })
    .lean<ProductLeanDoc[]>();
  return products.map((product) => ({
    _id: String(product._id),
    name: product.name,
    description: product.description ?? "",
    deliveryInfo: product.deliveryInfo ?? "",
    onSale: product.onSale ?? "No",
    priceDrop: product.priceDrop ?? 0,
    imageUrls: Array.isArray(product.imageUrls) ? product.imageUrls : [],
    price: product.price,
    fields: Array.isArray(product.fields) ? product.fields : [],
    isArchived: Boolean(product.isArchived),
    archivedAt: product.archivedAt ? new Date(product.archivedAt).toISOString() : null,
  }));
}

export default async function AdminProductsPage() {
  const auth = await requireAdminFromCookies();
  if (!auth.authorized) {
    return null;
  }

  const products = await getProducts();
  return <ProductsSection products={products} />;
}
