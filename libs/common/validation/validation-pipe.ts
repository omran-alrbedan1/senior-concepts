import { BadRequestException, ValidationPipe, ValidationPipeOptions } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { ValidationError } from 'class-validator';

function collectMessages(errors: ValidationError[], prefix = ''): string[] {
  const messages: string[] = [];

  for (const error of errors) {
    const property = prefix ? `${prefix}.${error.property}` : error.property;
    if (error.constraints) {
      for (const constraint of Object.values(error.constraints)) {
        messages.push(prefix && !property.startsWith('dto.') ? `${error.property}: ${constraint}` : constraint);
      }
    }
    if (error.children?.length) {
      messages.push(...collectMessages(error.children, property));
    }
  }

  return messages;
}

function baseOptions(): ValidationPipeOptions {
  return {
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  };
}

export function createHttpValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    ...baseOptions(),
    exceptionFactory: (errors) =>
      new BadRequestException({
        statusCode: 400,
        message: collectMessages(errors),
        error: 'Bad Request',
      }),
  });
}

export function createRpcValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    ...baseOptions(),
    exceptionFactory: (errors) =>
      new RpcException({
        statusCode: 400,
        message: collectMessages(errors),
        error: 'Bad Request',
      }),
  });
}
