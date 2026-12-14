import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ApiResponse } from '../interfaces/api-response.interface.js';

@Injectable()
export class ResponseEnvelopeInterceptor implements NestInterceptor<unknown, ApiResponse<unknown>> {
  intercept(_context: ExecutionContext, next: CallHandler<unknown>): Observable<ApiResponse<unknown>> {
    return next.handle().pipe(
      map((result: unknown) => {
        const date = new Date().toISOString();

        if (result && typeof result === 'object' && !Array.isArray(result)) {
          const record = result as Record<string, unknown>;

          if ('message' in record && 'data' in record) {
            return {
              message: String(record.message),
              data: record.data,
              date: typeof record.date === 'string' ? record.date : date,
            };
          }

          if ('message' in record && Object.keys(record).length === 1) {
            return {
              message: String(record.message),
              data: null,
              date,
            };
          }
        }

        return {
          message: 'Success',
          data: result ?? null,
          date,
        };
      }),
    );
  }
}
