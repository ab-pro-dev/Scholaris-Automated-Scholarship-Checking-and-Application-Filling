import { S3Service } from '../documents/s3.service.js';
import { isIP } from 'node:net';
import { isPrivateOrReservedIp } from '../scholarships/ssrf-validator.js';
import { PrismaClient, Prisma } from '@scholaris/database';
import { AppError, NotFoundError, ForbiddenError, isSubmissionApprovalFresh, validateSafeExternalUrl } from '@scholaris/shared';
import {
  ApplicationReviewDTO,
  ReviewSection,
  ReviewFieldItem,
  ReviewDocumentItem,
  SubmissionStatusDTO,
} from '@scholaris/types';
import {
  CreateApplicationInput,
  UpdateFieldMappingInput,
  ResolveMissingInfoInput,
  UpdateMissingInfoInput,
  BulkUpdateMissingInfoInput,
  ApproveApplicationInput,
  SubmitApplicationInput,
} from '@scholaris/validation';
import { enqueueAutomationJob } from '../automation/automation.queue.js';

export class ApplicationService {
  constructor(private readonly prisma: PrismaClient) {}

  async createApplication(userId: string, { scholarshipId }: CreateApplicationInput) {
    // There is no unique index on (userId, scholarshipId). Retry serialization
    // conflicts before publishing anything to Redis.
    const reserve = () => this.prisma.$transaction(
      tx => this.reserveExtraction(tx, userId, scholarshipId),
      { isolationLevel: 'Serializable' }
    );
    let reservation: Awaited<ReturnType<typeof reserve>>;
    for (let attempt = 0; ; attempt++) {
      try {
        reservation = await reserve();
        break;
      } catch (error) {
        if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2034') {
          throw error;
        }
      }
    }

    const { application, job } = reservation;
    if (!job) return application;

    const queued = await enqueueAutomationJob({
      jobId: job.id,
      type: 'EXTRACT_FORM',
      applicationId: application.id,
      scholarshipId,
      userId,
      targetUrl: reservation.targetUrl,
    }).catch(() => false);

    if (!queued) {
      // Redis may have accepted a job even when its acknowledgement was lost.
      // Only undo the reservation if a worker has not already claimed it.
      const cancelled = await this.prisma.$transaction(async tx => {
        const result = await tx.automationJob.updateMany({
          where: { id: job.id, status: 'QUEUED' },
          data: { status: 'FAILED', errorLog: 'Form extraction queue unavailable.' },
        });
        if (!result.count) return false;
        await tx.application.updateMany({
          where: { id: application.id, userId, status: 'PREPARING' },
          data: { status: 'DRAFT' },
        });
        return true;
      });
      if (cancelled) {
        throw new AppError('Your draft was saved. Please start the application again to retry form extraction.',
          503, 'EXTRACTION_QUEUE_UNAVAILABLE');
      }
    }
    return { ...application, extractionJobId: job.id };
  }

  private applicationUrl(scholarship: { applicationUrl: string | null; websiteUrl: string }) {
    const targetUrl = scholarship.applicationUrl || scholarship.websiteUrl;
    const { parsedUrl } = validateSafeExternalUrl(targetUrl);
    const host = parsedUrl?.hostname.replace(/^\[|\]$/g, '') ?? '';
    if (!parsedUrl || parsedUrl.username || parsedUrl.password ||
        !['', '80', '443', '8080', '8443'].includes(parsedUrl.port) ||
        (isIP(host) ? isPrivateOrReservedIp(host) : !host.includes('.'))) {
      throw new AppError('The scholarship has no safe application URL.', 400, 'INVALID_APPLICATION_URL');
    }

    return targetUrl;
  }

  async fillApplication(userId: string, applicationId: string) {
    const application = await this.getApplication(userId, applicationId);
    if (!['READY_FOR_REVIEW', 'AWAITING_APPROVAL'].includes(application.status) ||
        application.scholarship.verificationStatus === 'SUSPICIOUS' ||
        application.missingInformation.some(q => !q.isResolved) ||
        !application.fieldMappings.some(m => m.mappedValue.trim()) ||
        application.fields.some(f => f.isRequired &&
          !application.fieldMappings.some(m => m.fieldId === f.id && m.mappedValue.trim())) ||
        application.fieldMappings.some(m => m.field.applicationId !== applicationId ||
          (m.sourceType === 'AI_DRAFT' && m.mappedValue && !m.isEditedByUser))) {
      throw new AppError('Review all required answers and confirm any draft essays first.', 409, 'FILL_NOT_READY');
    }
    const targetUrl = this.applicationUrl(application.scholarship);
    const job = await this.prisma.$transaction(async tx => {
      const claim = await tx.application.updateMany({
        where: {
          id: applicationId, userId, status: application.status, updatedAt: application.updatedAt,
          scholarship: { verificationStatus: { not: 'SUSPICIOUS' } },
          missingInformation: { none: { isResolved: false } },
        },
        data: { status: 'PREPARING', userApprovedAt: null },
      });
      if (!claim.count) throw new AppError('Refresh before preparing this form.', 409, 'FILL_CONFLICT');
      return tx.automationJob.create({ data: { applicationId, type: 'FILL_FORM', status: 'QUEUED' } });
    });

    const queued = await enqueueAutomationJob({
      jobId: job.id, type: 'FILL_FORM', applicationId, userId, targetUrl,
    }).catch(() => false);
    if (!queued) {
      const cancelled = await this.prisma.$transaction(async tx => {
        const result = await tx.automationJob.updateMany({
          where: { id: job.id, status: 'QUEUED' },
          data: { status: 'FAILED', errorLog: 'Preview queue unavailable.' },
        });
        if (!result.count) return false;
        await tx.application.updateMany({
          where: { id: applicationId, userId, status: 'PREPARING' },
          data: { status: 'READY_FOR_REVIEW' },
        });
        return true;
      });
      if (cancelled) throw new AppError('Preview queue unavailable. Please retry.', 503, 'FILL_QUEUE_UNAVAILABLE');
    }
    return { applicationId, jobId: job.id, status: 'PREPARING' };
  }

  private async reserveExtraction(tx: Prisma.TransactionClient, userId: string, scholarshipId: string) {
    const scholarship = await tx.scholarship.findUnique({ where: { id: scholarshipId } });
    if (!scholarship) throw new NotFoundError('Scholarship not found');
    if (scholarship.verificationStatus === 'SUSPICIOUS') {
      throw new AppError('Applications to suspicious scholarships are blocked for student safety.',
        400, 'SCHOLARSHIP_SUSPICIOUS');
    }
    const existing = await tx.application.findFirst({
      where: { userId, scholarshipId },
      include: { scholarship: true, _count: { select: { fields: true } } },
      orderBy: { createdAt: 'asc' },
    });
    if (existing && (existing.status !== 'DRAFT' || existing._count.fields > 0)) {
      return { application: existing, job: null };
    }

    const targetUrl = this.applicationUrl(scholarship);
    const application = existing
      ? await tx.application.update({
          where: { id: existing.id, userId, status: 'DRAFT' },
          data: { status: 'PREPARING' },
          include: { scholarship: true },
        })
      : await tx.application.create({
          data: { userId, scholarshipId, status: 'PREPARING' },
          include: { scholarship: true },
        });
    const job = await tx.automationJob.create({
      data: { applicationId: application.id, type: 'EXTRACT_FORM', status: 'QUEUED' },
    });
    return { application, job, targetUrl };
  }

  /**
   * Retrieves application details by ID with fields, mappings, and missing information.
   */
  async getApplication(userId: string, applicationId: string) {
    const application = await this.prisma.application.findUnique({
      where: { id: applicationId },
      include: {
        scholarship: true,
        fields: {
          orderBy: [{ pageNumber: 'asc' }, { fieldKey: 'asc' }],
        },
        fieldMappings: {
          include: { field: true },
        },
        missingInformation: {
          include: { field: true },
        },
        applicationDocuments: {
          include: { document: true },
        },
        automationJobs: {
          where: { OR: [{ type: 'EXTRACT_FORM', status: 'COMPLETED' }, { type: 'FILL_FORM' }] },
          select: {
            id: true, type: true, status: true, createdAt: true,
            browserSessions: {
              where: { sessionStatus: 'COMPLETED' }, take: 1,
              select: { lastScreenshotUrl: true },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
        browserSessions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!application) {
      throw new NotFoundError('Application not found');
    }

    if (application.userId !== userId) {
      throw new ForbiddenError('You do not have permission to view this application');
    }

    return application;
  }

  // A legacy screenshot has no binding to the answers or uploaded bytes.
  private previewState(application: Awaited<ReturnType<ApplicationService['getApplication']>>) {
    const jobs = application.automationJobs ?? [];
    const fill = jobs.find(job => job.type === 'FILL_FORM');
    const key = fill?.browserSessions[0]?.lastScreenshotUrl;
    const prefix = `previews/${application.userId}/${application.id}/${fill?.id}-`;
    const stale = fill?.status === 'COMPLETED' &&
      (!key?.startsWith(prefix) || !/^[a-f0-9]{64}\.jpg$/.test(key.slice(prefix.length)) ||
        application.fieldMappings.some(m => m.updatedAt > fill.createdAt) ||
        application.scholarship.updatedAt > fill.createdAt);
    return { fill, key, stale, ready: fill?.status === 'COMPLETED' && !stale };
  }

  async getApplicationReview(userId: string, applicationId: string): Promise<ApplicationReviewDTO> {
    const application = await this.getApplication(userId, applicationId);

    // Group fields into sections by pageNumber or semantic grouping
    const pageMap = new Map<number, ReviewFieldItem[]>();

    for (const field of application.fields) {
      const mapping = application.fieldMappings.find((m) => m.fieldId === field.id);
      const missing = application.missingInformation.find((m) => m.fieldId === field.id);

      const pageNum = field.pageNumber || 1;
      if (!pageMap.has(pageNum)) {
        pageMap.set(pageNum, []);
      }

      pageMap.get(pageNum)!.push({
        fieldId: field.id,
        fieldKey: field.fieldKey,
        label: field.label,
        fieldType: field.fieldType,
        options: field.options as string[] | null,
        isRequired: field.isRequired,
        pageNumber: pageNum,
        mappedValue: mapping?.mappedValue || null,
        sourceType: mapping?.sourceType || null,
        sourcePath: mapping?.sourcePath || null,
        confidence: mapping?.confidence || (missing?.isResolved ? 1.0 : 0.0),
        isEditedByUser: mapping?.isEditedByUser || false,
        isResolved: missing ? missing.isResolved : !!mapping?.mappedValue,
      });
    }

    const sections: ReviewSection[] = Array.from(pageMap.entries()).map(([pageNum, fields]) => {
      let name = `Page ${pageNum} Details`;
      if (pageNum === 1) {
        name = 'General Information & Personal Details';
      } else if (pageNum === 2) {
        name = 'Academic Background & Experiences';
      } else if (pageNum === 3) {
        name = 'Essays & Additional Requirements';
      }
      return {
        name,
        pageNumber: pageNum,
        fields,
      };
    });

    const attachedDocuments: ReviewDocumentItem[] = (application.applicationDocuments || []).map((ad: any) => ({
      id: ad.document.id,
      name: ad.document.name,
      category: ad.document.category,
      mimeType: ad.document.mimeType,
      sizeBytes: ad.document.sizeBytes,
      fileKey: ad.document.fileKey,
      fileUrl: ad.document.fileUrl,
      targetFieldKey: ad.targetFieldKey,
      attachedAt: ad.createdAt.toISOString(),
    }));

    const unresolvedMissingItems = application.missingInformation
      .filter((m: any) => !m.isResolved)
      .map((m: any) => ({
        id: m.id,
        prompt: m.prompt,
        category: m.category,
        fieldId: m.fieldId,
        fieldLabel: m.field?.label,
      }));

    const filledCount = application.fieldMappings.filter(
      (m: any) => m.mappedValue && m.mappedValue.trim().length > 0
    ).length;

    const { fill, key, stale, ready } = this.previewState(application);
    let previewScreenshotUrl = fill ? null : application.browserSessions[0]?.lastScreenshotUrl || null;
    if (ready && key) {
      try {
        const image = await new S3Service().getObjectBuffer(key);
        previewScreenshotUrl = 'data:image/jpeg;base64,' + image.toString('base64');
      } catch {
        // The application and its editable fields must remain available during storage outages.
        previewScreenshotUrl = null;
      }
    }
    const totalCount = application.fields.length;
    const unresolvedCount = unresolvedMissingItems.length;

    return {
      applicationId: application.id,
      status: application.status,
      matchingPending: application.status === 'DRAFT' && totalCount > 0 &&
        Boolean(application.automationJobs?.some(job => job.type === 'EXTRACT_FORM')) && application.scholarship.verificationStatus !== 'SUSPICIOUS',
      userApprovedAt: application.userApprovedAt?.toISOString() || null,
      submittedAt: application.submittedAt?.toISOString() || null,
      scholarship: {
        id: application.scholarship.id,
        title: application.scholarship.title,
        providerName: application.scholarship.providerName,
        websiteUrl: application.scholarship.websiteUrl,
        applicationUrl: application.scholarship.applicationUrl,
        deadline: application.scholarship.deadline?.toISOString() || null,
        fundingType: application.scholarship.fundingType,
      },
      previewJobId: ready && previewScreenshotUrl ? fill?.id : undefined,
      fillStatus: stale ? 'STALE' : fill?.status ?? null,
      previewScreenshotUrl,
      summary: {
        totalFieldsCount: totalCount,
        filledFieldsCount: filledCount,
        unresolvedCount,
        missingCount: unresolvedCount,
        canAuthorizeSubmission: ready && Boolean(previewScreenshotUrl) && unresolvedCount === 0 && (
          application.status === 'READY_FOR_REVIEW' ||
          (application.status === 'AWAITING_APPROVAL' && !isSubmissionApprovalFresh(application.userApprovedAt))
        ),
        completionPercentage: totalCount > 0
          ? Math.round((filledCount / totalCount) * 100)
          : application.status === 'SUBMITTED' ? 100 : 0,
      },
      sections,
      attachedDocuments,
      unresolvedMissingItems,
    };
  }

  /**
   * Lists all applications for the student, enriched with completion & deadline metrics.
   */
  async listApplications(userId: string) {
    const apps = await this.prisma.application.findMany({
      where: { userId },
      include: {
        scholarship: {
          select: {
            id: true,
            title: true,
            providerName: true,
            deadline: true,
            verificationStatus: true,
            fundingType: true,
          },
        },
        missingInformation: {
          where: { isResolved: false },
          select: { id: true },
        },
        _count: {
          select: {
            fields: true,
            fieldMappings: true,
            missingInformation: true,
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    return apps.map(({ missingInformation, ...app }) => {
      const totalFields = app._count?.fields ?? 0;
      const mappedFields = app._count?.fieldMappings ?? 0;
      const unresolvedMissingCount = missingInformation?.length ?? 0;
      const completionPercentage =
        app.status === 'SUBMITTED'
          ? 100
          : totalFields > 0
            ? Math.min(100, Math.round((mappedFields / totalFields) * 100))
            : 0;

      return {
        ...app,
        unresolvedMissingCount,
        completionPercentage,
      };
    });
  }

  /**
   * Retrieves field mappings and missing information for an application.
   */
  async getFieldMappings(userId: string, applicationId: string) {
    await this.getApplication(userId, applicationId); // ownership check

    const [mappings, missingInfo] = await Promise.all([
      this.prisma.fieldMapping.findMany({
        where: { applicationId },
        include: { field: true },
        orderBy: { field: { pageNumber: 'asc' } },
      }),
      this.prisma.missingInformation.findMany({
        where: { applicationId },
        include: { field: true },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    return {
      applicationId,
      mappings,
      missingInformation: missingInfo,
      totalMappings: mappings.length,
      unresolvedMissingCount: missingInfo.filter((m) => !m.isResolved).length,
    };
  }

  /**
   * Allows the student to manually update a field mapping.
   */
  async updateFieldMapping(
    userId: string,
    applicationId: string,
    input: UpdateFieldMappingInput
  ) {
    const application = await this.getApplication(userId, applicationId);
    const field = application.fields.find(f => f.id === input.fieldId);
    if (!field) throw new NotFoundError('Field not found for this application');
    if (application.status === 'PREPARING' || application.status === 'SUBMITTING' ||
        application.status === 'SUBMITTED' || application.status === 'AWAITING_APPROVAL') {
      throw new AppError('This application is locked for editing.', 409, 'APPLICATION_LOCKED');
    }
    if (field.isRequired && !input.mappedValue.trim()) {
      throw new AppError('Required fields cannot be blank.', 400, 'REQUIRED_ANSWER');
    }

    const existingMapping = await this.prisma.fieldMapping.findFirst({
      where: {
        applicationId,
        fieldId: input.fieldId,
      },
    });

    let updatedMapping;
    if (existingMapping) {
      updatedMapping = await this.prisma.fieldMapping.update({
        where: { id: existingMapping.id },
        data: {
          mappedValue: input.mappedValue,
          isEditedByUser: true,
          sourceType: 'USER_INPUT',
          confidence: 1.0,
        },
      });
    } else {
      updatedMapping = await this.prisma.fieldMapping.create({
        data: {
          applicationId,
          fieldId: input.fieldId,
          mappedValue: input.mappedValue,
          isEditedByUser: true,
          sourceType: 'USER_INPUT',
          confidence: 1.0,
        },
      });
    }

    // Resolve any corresponding missing information item
    await this.prisma.missingInformation.updateMany({
      where: {
        applicationId,
        fieldId: input.fieldId,
      },
      data: {
        isResolved: true,
        userResponse: input.mappedValue,
      },
    });

    if (application.status === 'WAITING_FOR_INPUT' &&
        await this.prisma.missingInformation.count({ where: { applicationId, isResolved: false } }) === 0) {
      await this.prisma.application.update({
        where: { id: applicationId, userId, status: 'WAITING_FOR_INPUT' },
        data: { status: 'READY_FOR_REVIEW' },
      });
    }
    return updatedMapping;
  }

  /**
   * Retrieves all missing information items for an application, including field details
   * and available document vault items for document uploads.
   */
  async getMissingInfo(userId: string, applicationId: string) {
    await this.getApplication(userId, applicationId); // ownership check

    const [missingItems, documents] = await Promise.all([
      this.prisma.missingInformation.findMany({
        where: { applicationId },
        include: { field: true },
        orderBy: [{ isResolved: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.document.findMany({
        where: { userId },
        select: { id: true, name: true, category: true },
      }),
    ]);

    return missingItems.map((item) => ({
      ...item,
      availableDocuments: item.category === 'DOCUMENT_UPLOAD' ? documents : [],
    }));
  }

  /**
   * Updates a single missing information item by its infoId.
   */
  async updateMissingInfo(
    userId: string,
    applicationId: string,
    infoId: string,
    input: UpdateMissingInfoInput
  ) {
    return this.resolveMissingInfo(userId, applicationId, {
      missingInfoId: infoId,
      userResponse: input.userResponse,
    });
  }

  /**
   * Bulk updates multiple missing information items.
   */
  async bulkUpdateMissingInfo(
    userId: string,
    applicationId: string,
    input: BulkUpdateMissingInfoInput
  ) {
    await this.getApplication(userId, applicationId); // ownership check

    const results = await Promise.all(
      input.items.map((item) =>
        this.resolveMissingInfo(userId, applicationId, {
          missingInfoId: item.missingInfoId,
          userResponse: item.userResponse,
        })
      )
    );

    const remainingCount = await this.prisma.missingInformation.count({
      where: {
        applicationId,
        isResolved: false,
      },
    });

    return {
      updatedCount: results.length,
      remainingMissingCount: remainingCount,
      isAllResolved: remainingCount === 0,
    };
  }

  /**
   * Resolves a missing information item with a student response.
   */
  async resolveMissingInfo(
    userId: string,
    applicationId: string,
    input: ResolveMissingInfoInput
  ) {
    const application = await this.getApplication(userId, applicationId);
    if (!['WAITING_FOR_INPUT', 'READY_FOR_REVIEW', 'DRAFT'].includes(application.status)) {
      throw new AppError('This application is locked for editing.', 409, 'APPLICATION_LOCKED');
    }
    if (!input.userResponse.trim()) throw new AppError('An answer is required.', 400, 'REQUIRED_ANSWER');

    const missingItem = await this.prisma.missingInformation.findUnique({
      where: { id: input.missingInfoId },
    });

    if (!missingItem || missingItem.applicationId !== applicationId) {
      throw new NotFoundError('Missing information item not found for this application');
    }

    const updated = await this.prisma.missingInformation.update({
      where: { id: input.missingInfoId },
      data: {
        userResponse: input.userResponse,
        isResolved: true,
      },
    });

    // If attached to a specific field, create or update the FieldMapping
    if (missingItem.fieldId) {
      const existingMapping = await this.prisma.fieldMapping.findFirst({
        where: {
          applicationId,
          fieldId: missingItem.fieldId,
        },
      });

      if (existingMapping) {
        await this.prisma.fieldMapping.update({
          where: { id: existingMapping.id },
          data: {
            mappedValue: input.userResponse,
            sourceType: 'USER_INPUT',
            confidence: 1.0,
            isEditedByUser: true,
          },
        });
      } else {
        await this.prisma.fieldMapping.create({
          data: {
            applicationId,
            fieldId: missingItem.fieldId,
            mappedValue: input.userResponse,
            sourceType: 'USER_INPUT',
            confidence: 1.0,
            isEditedByUser: true,
          },
        });
      }
    }

    // Check if any unresolved missing items remain
    const remainingCount = await this.prisma.missingInformation.count({
      where: {
        applicationId,
        isResolved: false,
      },
    });

    if (remainingCount === 0) {
      await this.prisma.application.update({
        where: { id: applicationId },
        data: { status: 'READY_FOR_REVIEW' },
      });
    }

    return {
      resolvedItem: updated,
      remainingMissingCount: remainingCount,
      isAllResolved: remainingCount === 0,
    };
  }

  /**
   * Records explicit digital student authorization for an application (TASK-028).
   * Enforces the Mandatory Submission Rule: applications must not be submitted without this record.
   */
  async approveApplication(
    userId: string,
    applicationId: string,
    input: ApproveApplicationInput
  ) {
    const application = await this.getApplication(userId, applicationId);

    // Verify all mandatory missing information items are resolved
    const unresolvedCount = await this.prisma.missingInformation.count({
      where: {
        applicationId,
        isResolved: false,
      },
    });

    if (unresolvedCount > 0) {
      throw new AppError(
        `Cannot authorize submission: ${unresolvedCount} mandatory requirements remain unresolved.`,
        400,
        'UNRESOLVED_REQUIREMENTS'
      );
    }

    if (application.status !== 'READY_FOR_REVIEW' && application.status !== 'AWAITING_APPROVAL') {
      throw new ForbiddenError('This application is not ready for approval.');
    }
    const preview = this.previewState(application);
    if (application.scholarship.verificationStatus === 'SUSPICIOUS' || !preview.ready ||
        !preview.fill || input.previewJobId !== preview.fill.id) {
      throw new AppError('Prepare a current form preview before signing.', 409, 'PREVIEW_REQUIRED');
    }
    const approvedAt = new Date();
    const notes = `Digitally signed by student: ${input.consentSignature} at ${approvedAt.toISOString()}\nApproved preview: ${preview.fill.id}`;

    const updated = await this.prisma.application.update({
      where: { id: applicationId, userId, status: application.status, updatedAt: application.updatedAt },
      data: {
        userApprovedAt: approvedAt,
        status: 'AWAITING_APPROVAL',
        notes: application.notes ? `${application.notes}\n${notes}` : notes,
      },
      include: {
        scholarship: true,
      },
    });

    return {
      applicationId: updated.id,
      status: updated.status,
      userApprovedAt: updated.userApprovedAt?.toISOString() || null,
      notes: updated.notes,
    };
  }

  /**
   * Initiates the automated final submission via browser worker (TASK-028).
   * Strictly enforces the Mandatory Submission Rule: throws if user has not authorized submission.
   */
  async submitApplication(userId: string, applicationId: string) {
    const application = await this.getApplication(userId, applicationId);

    // MANDATORY SUBMISSION INVARIANT
    if (!application.userApprovedAt) {
      throw new ForbiddenError(
        'Automated final application submission blocked: Explicit student authorization required before submitting.'
      );
    }

    if (application.status !== 'AWAITING_APPROVAL' || !isSubmissionApprovalFresh(application.userApprovedAt)) {
      throw new ForbiddenError('Approval is no longer valid. Review and sign the application again.');
    }

    // Safety rule: Block submission on suspicious scholarships
    if (application.scholarship.verificationStatus === 'SUSPICIOUS') {
      throw new AppError(
        'Submission blocked: Scholarship is flagged as SUSPICIOUS. Submissions are halted for student safety.',
        400,
        'SCHOLARSHIP_SUSPICIOUS'
      );
    }

    const preview = this.previewState(application);
    if (!preview.ready || !preview.fill || !application.notes?.endsWith(`\nApproved preview: ${preview.fill.id}`) ||
        application.missingInformation.some(q => !q.isResolved)) {
      throw new AppError('Your preview changed. Review and sign again.', 409, 'PREVIEW_REQUIRED');
    }
    const targetUrl = this.applicationUrl(application.scholarship);

    const signedAt = application.userApprovedAt;
    const job = await this.prisma.$transaction(async tx => {
      await tx.application.update({
        where: {
          id: applicationId, userId, status: 'AWAITING_APPROVAL', userApprovedAt: signedAt,
          updatedAt: application.updatedAt, missingInformation: { none: { isResolved: false } },
        },
        data: { status: 'SUBMITTING' },
      });
      return tx.automationJob.create({
        data: { applicationId, type: 'SUBMIT_APPLICATION', status: 'QUEUED' },
      });
    });

    const queued = await enqueueAutomationJob({
      jobId: job.id,
      applicationId,
      scholarshipId: application.scholarshipId,
      type: 'SUBMIT_APPLICATION',
      targetUrl,
      userId,
      userApproved: true,
      userApprovedAt: signedAt.toISOString(),
    }).catch(() => false);
    if (!queued) {
      // A timeout may occur after Redis accepts a delivery. Cancel only if
      // the worker has not taken ownership of this exact submission.
      const cancelled = await this.prisma.$transaction(async tx => {
        const result = await tx.automationJob.updateMany({
          where: { id: job.id, applicationId, status: 'QUEUED', attempts: 0 },
          data: { status: 'FAILED', errorLog: 'Submission queue unavailable.' },
        });
        if (!result.count) return false;
        await tx.application.updateMany({
          where: { id: applicationId, userId, status: 'SUBMITTING', userApprovedAt: signedAt },
          data: { status: 'READY_FOR_REVIEW', userApprovedAt: null },
        });
        return true;
      });
      if (cancelled) throw new AppError('Submission could not start. Review and sign again.', 503, 'SUBMISSION_QUEUE_UNAVAILABLE');
    }

    return {
      success: true,
      jobId: job.id,
      status: 'SUBMITTING',
      message: 'Application submission job dispatched to secure browser worker.',
    };
  }

  /**
   * Retrieves live submission status and proof receipt for an application (TASK-028).
   */
  async getSubmissionStatus(userId: string, applicationId: string): Promise<SubmissionStatusDTO> {
    const application = await this.getApplication(userId, applicationId);

    // Get latest submission automation job
    const latestJob = await this.prisma.automationJob.findFirst({
      where: {
        applicationId,
        type: 'SUBMIT_APPLICATION',
      },
      orderBy: { createdAt: 'desc' },
    });

    // Extract confirmation code from application notes if present
    let confirmationCode: string | null = null;
    if (application.notes) {
      const match = application.notes.match(/(?:reference|confirmation|code|ref):\s*([A-Za-z0-9_-]+)/i);
      if (match) {
        confirmationCode = match[1];
      }
    }

    return {
      applicationId: application.id,
      status: application.status,
      userApprovedAt: application.userApprovedAt?.toISOString() || null,
      submittedAt: application.submittedAt?.toISOString() || null,
      submissionProofUrl: application.submissionProofUrl,
      confirmationCode,
      jobId: latestJob?.id || null,
      jobStatus: latestJob?.status || null,
      error: latestJob?.errorLog || null,
    };
  }
}
