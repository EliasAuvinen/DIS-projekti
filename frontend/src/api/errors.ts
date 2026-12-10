/** Error thrown by the API client (real or mock) for non-2xx responses. */
export class ApiRequestError extends Error {
  /**
   * @param status - HTTP status
   * @param code - backend error code, e.g. "PROFILE_LIMIT"
   * @param message - human-readable message from the backend
   */
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'ApiRequestError';
  }
}
