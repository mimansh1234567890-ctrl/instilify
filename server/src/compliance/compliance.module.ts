import { Module } from '@nestjs/common';

import { ComplianceController } from './compliance.controller';

/**
 * No providers: the evaluator is a pure function with no dependencies, so
 * there is nothing to inject and nothing to mock. That is the point of it —
 * the same input gives the same answer at submission, at publication, and on
 * the stored text months later.
 */
@Module({
  controllers: [ComplianceController],
})
export class ComplianceModule {}
