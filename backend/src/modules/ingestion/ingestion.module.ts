import { Module } from '@nestjs/common';
import { IngestionController } from './ingestion.controller';
import { IngestionService } from './ingestion.service';
import { ConnectorRegistry } from './connectors/connector.registry';

@Module({
  controllers: [IngestionController],
  providers: [IngestionService, ConnectorRegistry],
})
export class IngestionModule {}
