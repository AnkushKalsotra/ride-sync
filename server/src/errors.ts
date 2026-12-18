import type { z } from 'zod';

// An error whose message is safe to show to the app user, with an HTTP status.
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// Validate input with a zod schema; bad input becomes a 400 with a readable message.
export function parse<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(400, `Invalid ${issue.path.join('.') || 'request'}: ${issue.message}`);
  }
  return result.data;
}
