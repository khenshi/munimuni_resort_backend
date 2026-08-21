import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import {
  PackagesController,
  PublicPackagesController,
} from './packages.controller';
import { PackagesService } from './packages.service';

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [PackagesController, PublicPackagesController],
  providers: [PackagesService],
})
export class PackagesModule {}
