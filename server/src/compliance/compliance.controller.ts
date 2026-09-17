import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { IsStrictBoolean } from '../common/is-strict-boolean';
import { evaluateDisclosure } from './disclosure';
import { RULESET_VERSION } from './disclosure-rules';

/**
 * What a caption cannot show, and somebody has to say.
 *
 * `IsStrictBoolean` rather than `IsBoolean`, for the reason written on that
 * decorator: under the global pipe's implicit conversion a field declared
 * `boolean` reads the string `"false"` as `true`. On a caption that would be
 * harmless. Here it manufactures a claim nobody made — an attestation that the
 * disclosure *was* spoken — which is the one failure this whole module exists
 * to refuse.
 */
class AttestationsDto {
  @IsOptional() @IsStrictBoolean() platformLabel?: boolean;
  @IsOptional() @IsStrictBoolean() spokenEarly?: boolean;
  @IsOptional() @IsStrictBoolean() overlayHeld?: boolean;
}

class CheckDisclosureDto {
  /**
   * Long enough for a real caption. Instagram's own limit is 2,200 characters
   * and a brief-length caption is normal, so a tight cap here would refuse
   * exactly the posts most likely to bury a label near the bottom.
   */
  @IsString() @Length(0, 5000) caption!: string;

  @IsOptional()
  @IsIn(['REEL', 'SHORT', 'POST', 'STORY', 'VIDEO', 'LIVE', 'BLOG', 'OTHER'])
  format?: string;

  @IsOptional() @ValidateNested() @Type(() => AttestationsDto) attested?: AttestationsDto;
}

/**
 * Checking a caption before it is posted, rather than after it is reported.
 *
 * ASCI's rules are largely mechanical — a recognised label, near the top, in a
 * sentence rather than a pile of hashtags, in the language the caption is
 * written in — and brand and creator are jointly liable for missing them. The
 * cheapest moment to catch any of it is before the post exists.
 *
 * Deliberately stateless: nothing is stored, nothing is read, and the answer
 * depends only on the text handed in. That makes it safe to call from either
 * side of a deal as often as they like, and it means this route can never leak
 * one party's draft to the other.
 *
 * Storing the verdict against a deliverable is the obvious next step and is not
 * this: a caption has nowhere to live on `MilestoneDeliverable` yet, and adding
 * a column is a decision about the review flow rather than about this check.
 */
@ApiTags('compliance')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('compliance')
export class ComplianceController {
  @Post('disclosure')
  @ApiOperation({
    summary: 'What a caption discloses, and what it does not',
    description:
      'Returns one finding per requirement. Each says whether it was read from the caption ' +
      '(`basis: "checked"`) or taken on somebody\'s word (`basis: "attested"`) — the spoken ' +
      'disclosure on a video, the length of an overlay and the platform\'s own paid-partnership ' +
      'tag cannot be seen in text and are never reported as checked. ' +
      `There is no overall verdict: \`checkedMet\` means only that nothing readable came back wrong. ` +
      `Measured against ruleset ${RULESET_VERSION}, which is stamped on every response. ` +
      'Nothing is stored.',
  })
  check(@Body() body: CheckDisclosureDto) {
    return evaluateDisclosure({
      caption: body.caption,
      format: body.format,
      attested: body.attested,
    });
  }
}
