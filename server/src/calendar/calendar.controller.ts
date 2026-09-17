import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsNumber, IsOptional, IsString, Length } from 'class-validator';
import { Type } from 'class-transformer';

import { IsStrictBoolean } from '../common/is-strict-boolean';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CalendarService } from './calendar.service';

class CreateEventDto {
  @IsString() @Length(1, 200) title!: string;
  @IsOptional() @IsString() @Length(0, 5000) description?: string;
  @IsString() startTime!: string;
  @IsOptional() @IsString() endTime?: string;
  @IsOptional() @IsStrictBoolean() allDay?: boolean;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() meetingUrl?: string;
  @IsOptional() @IsString() color?: string;
  @IsOptional() @IsNumber() @Type(() => Number) reminderMinutes?: number;
  @IsOptional() @IsString() campaignId?: string;
  @IsOptional() @IsString() milestoneId?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) attendees?: string[];
}

class UpdateEventDto {
  @IsOptional() @IsString() @Length(1, 200) title?: string;
  @IsOptional() @IsString() @Length(0, 5000) description?: string;
  @IsOptional() @IsString() startTime?: string;
  @IsOptional() @IsString() endTime?: string;
  @IsOptional() @IsStrictBoolean() allDay?: boolean;
  @IsOptional() @IsString() location?: string;
  @IsOptional() @IsString() meetingUrl?: string;
  @IsOptional() @IsString() color?: string;
  @IsOptional() @IsNumber() @Type(() => Number) reminderMinutes?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) attendees?: string[];
}

@ApiTags('calendar')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('calendar')
export class CalendarController {
  constructor(private calendar: CalendarService) {}

  @Get()
  @ApiOperation({ summary: 'List calendar events' })
  list(
    @Req() req: any,
    @Query('month') month?: number,
    @Query('year') year?: number,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('campaignId') campaignId?: string,
  ) {
    return this.calendar.listEvents(req.user.id, { month: month ? +month : undefined, year: year ? +year : undefined, from, to, campaignId });
  }

  @Get('upcoming')
  @ApiOperation({ summary: 'Get upcoming events for the next N days' })
  upcoming(@Req() req: any, @Query('days') days?: number) {
    return this.calendar.getUpcoming(req.user.id, days ? +days : 7);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single event' })
  get(@Req() req: any, @Param('id') id: string) {
    return this.calendar.getEvent(req.user.id, id);
  }

  @Post()
  @ApiOperation({ summary: 'Create a calendar event' })
  create(@Req() req: any, @Body() body: CreateEventDto) {
    return this.calendar.createEvent(req.user.id, body);
  }

  @Put(':id')
  @ApiOperation({ summary: 'Update a calendar event' })
  update(@Req() req: any, @Param('id') id: string, @Body() body: UpdateEventDto) {
    return this.calendar.updateEvent(req.user.id, id, body);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a calendar event' })
  remove(@Req() req: any, @Param('id') id: string) {
    return this.calendar.deleteEvent(req.user.id, id);
  }
}
