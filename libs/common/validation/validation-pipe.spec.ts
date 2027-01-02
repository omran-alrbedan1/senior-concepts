import { BadRequestException } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import {
  createHttpValidationPipe,
  createRpcValidationPipe,
} from './validation-pipe';
import {
  CreateUserDto,
  RegisterDto,
  UpdateUserDto,
  UpdateUserMessageDto,
  UserIdDto,
} from '../dto';

const VALID_UUID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const pipeOptions = { type: 'body' as const };

describe('Validation pipes', () => {
  describe('HTTP validation pipe (gateway)', () => {
    const pipe = createHttpValidationPipe();

    it('transforms and accepts a valid CreateUserDto', async () => {
      const result = await pipe.transform(
        { username: 'alice_1', email: 'alice@example.com' },
        { ...pipeOptions, metatype: CreateUserDto },
      );
      expect(result).toBeInstanceOf(CreateUserDto);
      expect(result.username).toBe('alice_1');
    });

    it('rejects invalid emails with BadRequestException (400)', async () => {
      await expect(
        pipe.transform(
          { username: 'alice', email: 'not-an-email' },
          { ...pipeOptions, metatype: CreateUserDto },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects SQL injection strings in username at the HTTP boundary', async () => {
      for (const username of ["' OR '1'='1", "admin'; DROP TABLE users; --"]) {
        try {
          await pipe.transform(
            { username, email: 'attacker@example.com' },
            { ...pipeOptions, metatype: RegisterDto },
          );
          throw new Error('Expected validation to fail');
        } catch (error) {
          expect(error).toBeInstanceOf(BadRequestException);
          expect((error as BadRequestException).getStatus()).toBe(400);
        }
      }
    });

    it('rejects unknown properties and wrong types (no implicit conversion)', async () => {
      await expect(
        pipe.transform(
          { username: 'alice', email: 'alice@example.com', isAdmin: true },
          { ...pipeOptions, metatype: CreateUserDto },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      await expect(
        pipe.transform(
          { username: 12345, email: 'alice@example.com' },
          { ...pipeOptions, metatype: CreateUserDto },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects short passwords', async () => {
      await expect(
        pipe.transform(
          { username: 'alice', email: 'alice@example.com', password: '123' },
          { ...pipeOptions, metatype: RegisterDto },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('RPC validation pipe (TCP microservices)', () => {
    const pipe = createRpcValidationPipe();

    it('throws RpcException with statusCode 400 so the gateway preserves HTTP 400', async () => {
      try {
        await pipe.transform('not-a-uuid-object', {
          type: 'body',
          metatype: UserIdDto,
        });
        throw new Error('Expected RpcException');
      } catch (error) {
        expect(error).toBeInstanceOf(RpcException);
        expect((error as RpcException).getError()).toMatchObject({ statusCode: 400 });
      }
    });

    it('validates nested update payloads via @ValidateNested and @Type', async () => {
      const valid = await pipe.transform(
        { id: VALID_UUID, dto: { email: 'new@example.com' } },
        { type: 'body', metatype: UpdateUserMessageDto },
      );
      expect(valid.dto).toBeInstanceOf(UpdateUserDto);
      expect(valid.dto.email).toBe('new@example.com');

      await expect(
        pipe.transform(
          { id: VALID_UUID, dto: { email: 'bad-email' } },
          { type: 'body', metatype: UpdateUserMessageDto },
        ),
      ).rejects.toBeInstanceOf(RpcException);
    });

    it('rejects invalid UUID ids', async () => {
      await expect(
        pipe.transform(
          { id: "' OR '1'='1" },
          { type: 'body', metatype: UserIdDto },
        ),
      ).rejects.toBeInstanceOf(RpcException);
    });
  });
});
