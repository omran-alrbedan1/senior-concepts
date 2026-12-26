import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { BackupModule } from './backup/backup.module';

@Module({
  imports: [DatabaseModule, BackupModule],
})
export class AppModule {}
