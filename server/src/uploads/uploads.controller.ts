import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MAX_BYTES } from '../storage/storage.interface';
import { UploadsService } from './uploads.service';

@ApiTags('uploads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('uploads')
export class UploadsController {
  constructor(private uploadsService: UploadsService) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  // memoryStorage: the buffer has to be in hand to read its magic bytes before
  // deciding whether to keep it. Bounded by MAX_BYTES so a large upload is
  // rejected at the edge rather than after it is all in memory.
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES, files: 1 } }))
  async upload(@Req() req: any, @UploadedFile() file: Express.Multer.File, @Query('folder') folder?: string) {
    return this.uploadsService.upload(req.user.id, file, folder || '/');
  }

  @Get()
  async list(@Req() req: any, @Query('folder') folder?: string) {
    return this.uploadsService.list(req.user.id, folder);
  }

  /** Re-signs an expired link for a file the caller owns. */
  @Get(':id/url')
  async url(@Req() req: any, @Param('id') id: string) {
    return this.uploadsService.signedUrlFor(req.user.id, id);
  }

  @Delete(':id')
  async remove(@Req() req: any, @Param('id') id: string) {
    return this.uploadsService.remove(req.user.id, id);
  }
}
