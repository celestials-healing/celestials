import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from './mongodb';
import Product from '@/models/Product';
import Course from '@/models/Course';
import Payment from '@/models/Payment';
import PaymentOrder from '@/models/PaymentOrder';
import { requireAdmin, type AdminAuthResult } from './auth';
import { CATALOG_MAX_JSON_BODY_BYTES, parseJsonObjectBody } from './validation';
import {
  parseCatalogArchiveAction,
  validateCatalogUpdateImages,
  validateCourseCreatePayload,
  validateCourseFieldsForUpdate,
  validateProductCreatePayload,
  validateProductFieldsForUpdate,
  type ValidatedCourseFields,
  type ValidatedCourseInput,
  type ValidatedProductFields,
  type ValidatedProductInput,
} from './catalogue-validation';
import { UploadValidationError } from './image-validation';
import {
  CloudinaryUploadError,
  destroyCloudinaryAssets,
  extractCloudinaryPublicIdsFromUrls,
  uploadImagesToCloudinary,
  type AllowedCloudinaryFolder,
  type UploadedCloudinaryAsset,
} from './cloudinary';
import { enforceRateLimits, RATE_LIMIT_POLICIES } from './rate-limit';
import { enforceCsrfProtection } from './csrf';

export interface CatalogUploadHandlersDependencies {
  checkCsrf?: (req: NextRequest) => NextResponse | null;
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  enforceUploadRateLimit: (req: NextRequest, adminUserId: string) => Promise<NextResponse | null>;
  connectDb: () => Promise<unknown>;
  uploadImages: (
    images: string[],
    folder: AllowedCloudinaryFolder
  ) => Promise<UploadedCloudinaryAsset[]>;
  destroyImages: (publicIds: string[]) => Promise<void>;
  saveProduct: (data: Record<string, unknown>) => Promise<Record<string, unknown>>;
  saveCourse: (data: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

export interface StoredCatalogRecord {
  _id?: unknown;
  imageUrls?: unknown;
  isArchived?: boolean;
  archivedAt?: Date | null;
  [key: string]: unknown;
}

export interface CatalogItemHandlersDependencies {
  checkCsrf?: (req: NextRequest) => NextResponse | null;
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  enforceUploadRateLimit: (req: NextRequest, adminUserId: string) => Promise<NextResponse | null>;
  connectDb: () => Promise<unknown>;
  uploadImages: (
    images: string[],
    folder: AllowedCloudinaryFolder
  ) => Promise<UploadedCloudinaryAsset[]>;
  destroyImages: (publicIds: string[]) => Promise<void>;
  getExpectedCloudName: () => string | null;
  now: () => Date;
  findProductById: (id: string) => Promise<StoredCatalogRecord | null>;
  updateProductById: (
    id: string,
    updateFields: Record<string, unknown>
  ) => Promise<StoredCatalogRecord | null>;
  deleteProductById: (id: string) => Promise<StoredCatalogRecord | null>;
  findCourseById: (id: string) => Promise<StoredCatalogRecord | null>;
  updateCourseById: (
    id: string,
    updateFields: Record<string, unknown>
  ) => Promise<StoredCatalogRecord | null>;
  deleteCourseById: (id: string) => Promise<StoredCatalogRecord | null>;
  hasPaymentReferences: (itemType: 'product' | 'course', itemId: string) => Promise<boolean>;
}

const defaultCatalogCsrfCheck = (req: NextRequest): NextResponse | null =>
  enforceCsrfProtection(req, { errorKey: 'error' });

const defaultDeps: CatalogUploadHandlersDependencies = {
  checkCsrf: defaultCatalogCsrfCheck,
  requireAdminAuth: (req) => requireAdmin(req),
  enforceUploadRateLimit: (_req, adminUserId) =>
    enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.ADMIN_UPLOAD_USER, key: adminUserId }],
      {
        errorKey: 'error',
        exceededMessage: 'Too many catalog upload requests. Please try again later.',
      }
    ),
  connectDb: () => connectToDatabase(),
  uploadImages: (images, folder) => uploadImagesToCloudinary(images, { folder }),
  destroyImages: (publicIds) => destroyCloudinaryAssets(publicIds),
  saveProduct: async (data) => {
    const doc = new Product(data);
    await doc.save();
    const obj = doc.toObject() as Record<string, unknown>;
    delete obj.__v;
    return obj;
  },
  saveCourse: async (data) => {
    const doc = new Course(data);
    await doc.save();
    const obj = doc.toObject() as Record<string, unknown>;
    delete obj.__v;
    return obj;
  },
};

const defaultItemDeps: CatalogItemHandlersDependencies = {
  checkCsrf: defaultCatalogCsrfCheck,
  requireAdminAuth: defaultDeps.requireAdminAuth,
  enforceUploadRateLimit: defaultDeps.enforceUploadRateLimit,
  connectDb: defaultDeps.connectDb,
  uploadImages: defaultDeps.uploadImages,
  destroyImages: defaultDeps.destroyImages,
  getExpectedCloudName: () => process.env.CLOUDINARY_CLOUD_NAME?.trim() || null,
  now: () => new Date(),
  findProductById: (id) =>
    Product.findById(id).select('-__v').lean<StoredCatalogRecord | null>(),
  updateProductById: (id, updateFields) =>
    Product.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { returnDocument: 'after', runValidators: true }
    )
      .select('-__v')
      .lean<StoredCatalogRecord | null>(),
  deleteProductById: (id) =>
    Product.findByIdAndDelete(id).select('-__v').lean<StoredCatalogRecord | null>(),
  findCourseById: (id) =>
    Course.findById(id).select('-__v').lean<StoredCatalogRecord | null>(),
  updateCourseById: (id, updateFields) =>
    Course.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { returnDocument: 'after', runValidators: true }
    )
      .select('-__v')
      .lean<StoredCatalogRecord | null>(),
  deleteCourseById: (id) =>
    Course.findByIdAndDelete(id).select('-__v').lean<StoredCatalogRecord | null>(),
  hasPaymentReferences: async (itemType, itemId) => {
    const [paymentRef, orderRef] = await Promise.all([
      Payment.exists({ itemType, itemId }),
      PaymentOrder.exists({ itemType, itemId }),
    ]);
    return Boolean(paymentRef || orderRef);
  },
};

async function executeValidatedCatalogUpload<TValidated extends { images: string[] }>(
  req: NextRequest,
  deps: CatalogUploadHandlersDependencies,
  config: {
    responseKey: 'product' | 'course';
    folder: AllowedCloudinaryFolder;
    validate: (body: Record<string, unknown>) =>
      | { ok: true; data: TValidated }
      | { ok: false; error: string };
    buildRecord: (data: TValidated, imageUrls: string[]) => Record<string, unknown>;
    saveRecord: (record: Record<string, unknown>) => Promise<Record<string, unknown>>;
    logLabel: string;
  }
): Promise<NextResponse> {
  let uploadedAssets: UploadedCloudinaryAsset[] = [];

  try {
    const csrfError = (deps.checkCsrf ?? defaultCatalogCsrfCheck)(req);
    if (csrfError) {
      return csrfError;
    }

    const auth = await deps.requireAdminAuth(req);
    if (!auth.authorized) {
      return auth.response;
    }

    const rateLimitResponse = await deps.enforceUploadRateLimit(req, auth.user.id);
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const parsedBody = await parseJsonObjectBody(req, {
      errorKey: 'error',
      maxBytes: CATALOG_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const validated = config.validate(parsedBody.data);
    if (!validated.ok) {
      return NextResponse.json({ success: false, error: validated.error }, { status: 400 });
    }

    await deps.connectDb();

    uploadedAssets = await deps.uploadImages(validated.data.images, config.folder);

    const record = config.buildRecord(
      validated.data,
      uploadedAssets.map((a) => a.secureUrl)
    );
    const savedObj = await config.saveRecord(record);

    return NextResponse.json({ success: true, [config.responseKey]: savedObj }, { status: 201 });
  } catch (error) {
    if (uploadedAssets.length > 0) {
      await deps.destroyImages(uploadedAssets.map((a) => a.publicId));
    }
    if (error instanceof UploadValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if (error instanceof CloudinaryUploadError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 502 });
    }
    console.error(`Error adding ${config.logLabel}`);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}

async function executeCatalogUpdate<TFields>(
  req: NextRequest,
  id: string | undefined,
  deps: CatalogItemHandlersDependencies,
  config: {
    responseKey: 'product' | 'course';
    folder: AllowedCloudinaryFolder;
    titleLabel: string;
    logLabel: string;
    validateFields: (body: Record<string, unknown>) =>
      | { ok: true; data: TFields }
      | { ok: false; error: string };
    buildUpdateFields: (fields: TFields, imageUrls: string[]) => Record<string, unknown>;
    findById: (id: string) => Promise<StoredCatalogRecord | null>;
    updateById: (
      id: string,
      updateFields: Record<string, unknown>
    ) => Promise<StoredCatalogRecord | null>;
  }
): Promise<NextResponse> {
  let uploadedAssets: UploadedCloudinaryAsset[] = [];

  try {
    const csrfError = (deps.checkCsrf ?? defaultCatalogCsrfCheck)(req);
    if (csrfError) {
      return csrfError;
    }

    const auth = await deps.requireAdminAuth(req);
    if (!auth.authorized) {
      return auth.response;
    }

    const rateLimitResponse = await deps.enforceUploadRateLimit(req, auth.user.id);
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, error: `Invalid ${config.logLabel} ID` },
        { status: 400 }
      );
    }

    const parsedBody = await parseJsonObjectBody(req, {
      errorKey: 'error',
      maxBytes: CATALOG_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const archiveAction = parseCatalogArchiveAction(parsedBody.data);
    if (archiveAction.isAction) {
      if (!archiveAction.ok) {
        return NextResponse.json(
          { success: false, error: archiveAction.error },
          { status: 400 }
        );
      }

      await deps.connectDb();
      const existing = await config.findById(id);
      if (!existing) {
        return NextResponse.json(
          { success: false, error: `${config.titleLabel} not found` },
          { status: 404 }
        );
      }

      const archiveUpdateFields =
        archiveAction.action === 'archive'
          ? {
              isArchived: true,
              archivedAt:
                existing.isArchived === true && existing.archivedAt
                  ? existing.archivedAt
                  : deps.now(),
            }
          : {
              isArchived: false,
              archivedAt: null,
            };

      const updated = await config.updateById(id, archiveUpdateFields);
      if (!updated) {
        return NextResponse.json(
          { success: false, error: `${config.titleLabel} not found` },
          { status: 404 }
        );
      }

      return NextResponse.json(
        { success: true, [config.responseKey]: updated },
        { status: 200 }
      );
    }

    const validatedFields = config.validateFields(parsedBody.data);
    if (!validatedFields.ok) {
      return NextResponse.json(
        { success: false, error: validatedFields.error },
        { status: 400 }
      );
    }

    await deps.connectDb();

    const existing = await config.findById(id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: `${config.titleLabel} not found` },
        { status: 404 }
      );
    }

    const existingImageUrls = Array.isArray(existing.imageUrls)
      ? existing.imageUrls.filter((u): u is string => typeof u === 'string')
      : [];
    const expectedCloudName = deps.getExpectedCloudName();

    const validatedImages = validateCatalogUpdateImages(
      parsedBody.data.images,
      existingImageUrls,
      expectedCloudName
    );
    if (!validatedImages.ok) {
      return NextResponse.json(
        { success: false, error: validatedImages.error },
        { status: 400 }
      );
    }

    if (validatedImages.data.uploadDataUrls.length > 0) {
      uploadedAssets = await deps.uploadImages(
        validatedImages.data.uploadDataUrls,
        config.folder
      );
    }

    let uploadIndex = 0;
    const retainedUrls: string[] = [];
    const nextImageUrls: string[] = [];
    for (const slot of validatedImages.data.imageSlots) {
      if (slot.kind === 'retained') {
        retainedUrls.push(slot.url);
        nextImageUrls.push(slot.url);
      } else {
        const asset = uploadedAssets[uploadIndex++];
        if (!asset) {
          throw new Error('Uploaded image asset count mismatch');
        }
        nextImageUrls.push(asset.secureUrl);
      }
    }

    const updateFields = config.buildUpdateFields(validatedFields.data, nextImageUrls);
    const updated = await config.updateById(id, updateFields);
    if (!updated) {
      if (uploadedAssets.length > 0) {
        await deps.destroyImages(uploadedAssets.map((a) => a.publicId));
      }
      return NextResponse.json(
        { success: false, error: `${config.titleLabel} not found` },
        { status: 404 }
      );
    }

    const retainedSet = new Set(retainedUrls);
    const removedUrls = existingImageUrls.filter((url) => !retainedSet.has(url));
    const removedPublicIds = extractCloudinaryPublicIdsFromUrls(
      removedUrls,
      expectedCloudName
    );
    if (removedPublicIds.length > 0) {
      await deps.destroyImages(removedPublicIds);
    }

    return NextResponse.json(
      { success: true, [config.responseKey]: updated },
      { status: 200 }
    );
  } catch (error) {
    if (uploadedAssets.length > 0) {
      await deps.destroyImages(uploadedAssets.map((a) => a.publicId));
    }
    if (error instanceof UploadValidationError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }
    if (error instanceof CloudinaryUploadError) {
      return NextResponse.json({ success: false, error: error.message }, { status: 502 });
    }
    console.error(`Error updating ${config.logLabel}`);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}

async function executeCatalogDelete(
  req: NextRequest,
  id: string | undefined,
  deps: CatalogItemHandlersDependencies,
  config: {
    itemType: 'product' | 'course';
    titleLabel: string;
    logLabel: string;
    findById: (id: string) => Promise<StoredCatalogRecord | null>;
    deleteById: (id: string) => Promise<StoredCatalogRecord | null>;
  }
): Promise<NextResponse> {
  try {
    const csrfError = (deps.checkCsrf ?? defaultCatalogCsrfCheck)(req);
    if (csrfError) {
      return csrfError;
    }

    const auth = await deps.requireAdminAuth(req);
    if (!auth.authorized) {
      return auth.response;
    }

    const rateLimitResponse = await deps.enforceUploadRateLimit(req, auth.user.id);
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, error: `Invalid ${config.logLabel} ID` },
        { status: 400 }
      );
    }

    await deps.connectDb();

    const existing = await config.findById(id);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: `${config.titleLabel} not found` },
        { status: 404 }
      );
    }

    const referenced = await deps.hasPaymentReferences(config.itemType, id);
    if (referenced) {
      return NextResponse.json(
        {
          success: false,
          error: `Cannot permanently delete this ${config.logLabel} because it is referenced by existing payment or order records. Archive it instead.`,
          code: 'ITEM_REFERENCED_BY_PAYMENTS',
        },
        { status: 409 }
      );
    }

    const deleted = await config.deleteById(id);
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: `${config.titleLabel} not found` },
        { status: 404 }
      );
    }

    const publicIdsToDestroy = extractCloudinaryPublicIdsFromUrls(
      deleted.imageUrls ?? existing.imageUrls,
      deps.getExpectedCloudName()
    );
    if (publicIdsToDestroy.length > 0) {
      await deps.destroyImages(publicIdsToDestroy);
    }

    return NextResponse.json(
      {
        success: true,
        message: `${config.titleLabel} permanently deleted`,
        deletedId: id,
      },
      { status: 200 }
    );
  } catch {
    console.error(`Error deleting ${config.logLabel}`);
    return NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function handleAddProduct(
  req: NextRequest,
  overrides: Partial<CatalogUploadHandlersDependencies> = {}
): Promise<NextResponse> {
  const deps: CatalogUploadHandlersDependencies = { ...defaultDeps, ...overrides };
  return executeValidatedCatalogUpload<ValidatedProductInput>(req, deps, {
    responseKey: 'product',
    folder: 'products',
    validate: validateProductCreatePayload,
    buildRecord: (data, imageUrls) => ({
      name: data.name,
      description: data.description,
      deliveryInfo: data.deliveryInfo,
      onSale: data.onSale,
      price: data.price,
      priceDrop: data.priceDrop,
      fields: data.fields,
      imageUrls,
    }),
    saveRecord: deps.saveProduct,
    logLabel: 'product',
  });
}

export async function handleAddCourse(
  req: NextRequest,
  overrides: Partial<CatalogUploadHandlersDependencies> = {}
): Promise<NextResponse> {
  const deps: CatalogUploadHandlersDependencies = { ...defaultDeps, ...overrides };
  return executeValidatedCatalogUpload<ValidatedCourseInput>(req, deps, {
    responseKey: 'course',
    folder: 'courses',
    validate: validateCourseCreatePayload,
    buildRecord: (data, imageUrls) => ({
      title: data.title,
      description: data.description,
      bulletPoints: data.bulletPoints,
      originalPrice: data.originalPrice,
      discountedPrice: data.discountedPrice,
      fields: data.fields,
      imageUrls,
    }),
    saveRecord: deps.saveCourse,
    logLabel: 'course',
  });
}

export async function handleUpdateProduct(
  req: NextRequest,
  id: string | undefined,
  overrides: Partial<CatalogItemHandlersDependencies> = {}
): Promise<NextResponse> {
  const deps: CatalogItemHandlersDependencies = { ...defaultItemDeps, ...overrides };
  return executeCatalogUpdate<ValidatedProductFields>(req, id, deps, {
    responseKey: 'product',
    folder: 'products',
    titleLabel: 'Product',
    logLabel: 'product',
    validateFields: validateProductFieldsForUpdate,
    buildUpdateFields: (data, imageUrls) => ({
      name: data.name,
      description: data.description,
      deliveryInfo: data.deliveryInfo,
      onSale: data.onSale,
      price: data.price,
      priceDrop: data.priceDrop,
      fields: data.fields,
      imageUrls,
    }),
    findById: deps.findProductById,
    updateById: deps.updateProductById,
  });
}

export async function handleUpdateCourse(
  req: NextRequest,
  id: string | undefined,
  overrides: Partial<CatalogItemHandlersDependencies> = {}
): Promise<NextResponse> {
  const deps: CatalogItemHandlersDependencies = { ...defaultItemDeps, ...overrides };
  return executeCatalogUpdate<ValidatedCourseFields>(req, id, deps, {
    responseKey: 'course',
    folder: 'courses',
    titleLabel: 'Course',
    logLabel: 'course',
    validateFields: validateCourseFieldsForUpdate,
    buildUpdateFields: (data, imageUrls) => ({
      title: data.title,
      description: data.description,
      bulletPoints: data.bulletPoints,
      originalPrice: data.originalPrice,
      discountedPrice: data.discountedPrice,
      fields: data.fields,
      imageUrls,
    }),
    findById: deps.findCourseById,
    updateById: deps.updateCourseById,
  });
}

export async function handleDeleteProduct(
  req: NextRequest,
  id: string | undefined,
  overrides: Partial<CatalogItemHandlersDependencies> = {}
): Promise<NextResponse> {
  const deps: CatalogItemHandlersDependencies = { ...defaultItemDeps, ...overrides };
  return executeCatalogDelete(req, id, deps, {
    itemType: 'product',
    titleLabel: 'Product',
    logLabel: 'product',
    findById: deps.findProductById,
    deleteById: deps.deleteProductById,
  });
}

export async function handleDeleteCourse(
  req: NextRequest,
  id: string | undefined,
  overrides: Partial<CatalogItemHandlersDependencies> = {}
): Promise<NextResponse> {
  const deps: CatalogItemHandlersDependencies = { ...defaultItemDeps, ...overrides };
  return executeCatalogDelete(req, id, deps, {
    itemType: 'course',
    titleLabel: 'Course',
    logLabel: 'course',
    findById: deps.findCourseById,
    deleteById: deps.deleteCourseById,
  });
}
