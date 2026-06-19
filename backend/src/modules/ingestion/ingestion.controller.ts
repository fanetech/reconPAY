import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IngestionService } from './ingestion.service';
import { IngestDto, IngestionReport } from './dto/ingest.dto';

@Controller('ingestion')
export class IngestionController {
  constructor(private readonly ingestionService: IngestionService) {}

  @Post('transactions')
  @UseInterceptors(FileInterceptor('file'))
  ingestTransactions(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: IngestDto,
  ): Promise<IngestionReport> {
    if (!file) {
      throw new BadRequestException('Fichier CSV manquant (champ "file").');
    }
    return this.ingestionService.ingestTransactions(file, body.format);
  }

  @Post('settlements')
  @UseInterceptors(FileInterceptor('file'))
  ingestSettlements(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: IngestDto,
  ): Promise<IngestionReport> {
    if (!file) {
      throw new BadRequestException('Fichier CSV manquant (champ "file").');
    }
    return this.ingestionService.ingestSettlements(file, body.format);
  }
}
