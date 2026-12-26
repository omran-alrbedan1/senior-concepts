import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async assertExists(id: string): Promise<void> {
    const exists = await this.usersRepository.exists({ where: { id } });
    if (!exists) {
      throw new NotFoundException(`User ${id} does not exist`);
    }
  }
}
