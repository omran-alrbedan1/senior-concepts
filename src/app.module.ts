import { Module } from '@nestjs/common';
import { DatabaseModule } from './database/database.module';
import { BackupModule } from './backup/backup.module';
import { MonitoringModule } from './monitoring/monitoring.module';

@Module({
  imports: [DatabaseModule, BackupModule, MonitoringModule.forRoot()],
})
export class AppModule {}
