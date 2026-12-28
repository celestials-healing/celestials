import mongoose, { Schema, Document, Types } from 'mongoose';

// Mongoose Document interface
export interface IUser extends Document {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  subscribeNewsletter: boolean;
  isVerified: boolean;
  requiresEmailVerification?: boolean;
  verificationToken?: string;
  verificationTokenHash?: string;
  verificationTokenExpiresAt?: Date;
  verifiedAt?: Date;
  passwordResetTokenHash?: string;
  passwordResetTokenExpiresAt?: Date;
  passwordUpdatedAt?: Date;
  lastLogin?: Date;
  createdAt: Date;
  updatedAt: Date;
  currentlyLoggedIn: boolean;
  actionType: 'signup' | 'login';
  actionTimestamp: Date;
}

// Plain object interface for lean queries
export interface IUserLean {
  _id: Types.ObjectId;
  firstName: string;
  lastName: string;
  email: string;
  subscribeNewsletter: boolean;
  isVerified: boolean;
  requiresEmailVerification?: boolean;
  verificationToken?: string;
  verificationTokenHash?: string;
  verificationTokenExpiresAt?: Date;
  verifiedAt?: Date;
  passwordResetTokenHash?: string;
  passwordResetTokenExpiresAt?: Date;
  passwordUpdatedAt?: Date;
  lastLogin?: Date;
  createdAt: Date;
  updatedAt: Date;
  currentlyLoggedIn: boolean;
  actionType: 'signup' | 'login';
  actionTimestamp: Date;
}

export const USER_VERIFICATION_TOKEN_HASH_INDEX_KEY = {
  verificationTokenHash: 1,
} as const;

export const USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS = {
  name: 'verificationTokenHash_1',
  unique: true,
  partialFilterExpression: {
    verificationTokenHash: { $type: 'string' },
  },
} as const;

export const USER_PASSWORD_RESET_TOKEN_HASH_INDEX_KEY = {
  passwordResetTokenHash: 1,
} as const;

export const USER_PASSWORD_RESET_TOKEN_HASH_INDEX_OPTIONS = {
  name: 'passwordResetTokenHash_1',
  unique: true,
  partialFilterExpression: {
    passwordResetTokenHash: { $type: 'string' },
  },
} as const;

const UserSchema = new Schema<IUser>(
  {
    firstName: {
      type: String,
      required: [true, 'First name is required'],
      trim: true,
    },
    lastName: {
      type: String,
      required: [true, 'Last name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
    },
    subscribeNewsletter: {
      type: Boolean,
      default: false,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    requiresEmailVerification: {
      type: Boolean,
    },
    verificationToken: {
      type: String,
      select: false,
    },
    verificationTokenHash: {
      type: String,
      select: false,
    },
    verificationTokenExpiresAt: {
      type: Date,
      select: false,
    },
    verifiedAt: {
      type: Date,
    },
    passwordResetTokenHash: {
      type: String,
      select: false,
    },
    passwordResetTokenExpiresAt: {
      type: Date,
      select: false,
    },
    passwordUpdatedAt: {
      type: Date,
    },
    lastLogin: {
      type: Date,
    },
    currentlyLoggedIn: {
      type: Boolean,
      default: false,
    },
    actionType: {
      type: String,
      enum: ['signup', 'login'],
      default: 'signup',
    },
    actionTimestamp: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: true,
    // Keep autoIndex disabled on UserSchema so adding verificationTokenHash_1
    // cannot create indexes on existing databases automatically on app startup.
    autoIndex: false,
  }
);

// Unique index on `email` is declared on the `email` SchemaType above (`email_1`).
// Keeping autoIndex: false avoids unexpected index creation at startup.
UserSchema.index(
  USER_VERIFICATION_TOKEN_HASH_INDEX_KEY,
  USER_VERIFICATION_TOKEN_HASH_INDEX_OPTIONS
);
UserSchema.index(
  USER_PASSWORD_RESET_TOKEN_HASH_INDEX_KEY,
  USER_PASSWORD_RESET_TOKEN_HASH_INDEX_OPTIONS
);

// Export the Mongoose model
const User = mongoose.models.User || mongoose.model<IUser>('User', UserSchema);

export default User;
