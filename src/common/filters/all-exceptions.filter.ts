import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { Response } from 'express';
import { ApiResponse } from '../interfaces/api-response.interface.js';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let data: unknown = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (res && typeof res === 'object') {
        const body = res as Record<string, unknown>;
        const msg = body.message;
        if (Array.isArray(msg)) {
          message = msg.join(', ');
          data = { errors: msg, statusCode: status };
        } else if (typeof msg === 'string') {
          message = msg;
          data = { statusCode: status, error: body.error };
        } else {
          message = exception.message;
          data = { statusCode: status };
        }
      }
    }

    const payload: ApiResponse<unknown> = {
      message,
      data,
      date: new Date().toISOString(),
    };

    response.status(status).json(payload);
  }
}
