export interface ApiResponse<T> {
  message: string;
  data: T;
  date: string;
}

export function buildResponse<T>(message: string, data: T): ApiResponse<T> {
  return {
    message,
    data,
    date: new Date().toISOString(),
  };
}
