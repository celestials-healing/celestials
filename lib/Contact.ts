export interface ContactData {
  name: string;
  email: string;
  message: string;
}

export function validateContactData(data: unknown): Array<{ field: string; message: string }> {
  const errors: Array<{ field: string; message: string }> = [];

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push({ field: 'general', message: 'Invalid request payload' });
    return errors;
  }

  const record = data as Record<string, unknown>;

  // Validate name
  if (typeof record.name !== 'string' || !record.name.trim()) {
    errors.push({ field: 'name', message: 'Name is required' });
  } else if (record.name.trim().length < 2) {
    errors.push({ field: 'name', message: 'Name must be at least 2 characters' });
  } else if (record.name.trim().length > 100) {
    errors.push({ field: 'name', message: 'Name cannot exceed 100 characters' });
  }

  // Validate email
  if (typeof record.email !== 'string' || !record.email.trim()) {
    errors.push({ field: 'email', message: 'Email is required' });
  } else {
    const emailRegex = /^\S+@\S+\.\S+$/;
    if (!emailRegex.test(record.email.trim())) {
      errors.push({ field: 'email', message: 'Please provide a valid email address' });
    }
  }

  // Validate message
  if (typeof record.message !== 'string' || !record.message.trim()) {
    errors.push({ field: 'message', message: 'Message is required' });
  } else if (record.message.trim().length < 10) {
    errors.push({ field: 'message', message: 'Message must be at least 10 characters' });
  } else if (record.message.trim().length > 2000) {
    errors.push({ field: 'message', message: 'Message cannot exceed 2000 characters' });
  }

  return errors;
}