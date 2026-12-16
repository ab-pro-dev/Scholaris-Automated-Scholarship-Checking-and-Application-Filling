import { FastifyPluginAsync } from 'fastify';
import { ScholarshipController } from './scholarship.controller.js';

export const scholarshipRoutes: FastifyPluginAsync = async (server) => {
  const controller = new ScholarshipController();

  // Public unauthenticated URL authenticity pre-screen (rate-limited, SSRF-safe)
  server.post(
    '/api/v1/scholarships/check-public',
    {
      config: {
        rateLimit: {
          max: 20,
          timeWindow: '1 minute',
        },
      },
    },
    controller.checkPublicUrl
  );

  // Authenticated scholarship ingestion, matching, and persistence routes
  server.register(async (protectedRoutes) => {
    protectedRoutes.addHook('preHandler', server.authenticate);

    protectedRoutes.post('/api/v1/scholarships/analyze', controller.analyzeScholarship);
    protectedRoutes.post('/api/v1/scholarships/:id/verify', controller.verifyScholarship);
    protectedRoutes.get('/api/v1/scholarships/:id', controller.getScholarship);
    protectedRoutes.get('/api/v1/scholarships', controller.listScholarships);

    // Requirements Extraction and Management
    protectedRoutes.post(
      '/api/v1/scholarships/:id/requirements/extract',
      controller.extractRequirements
    );
    protectedRoutes.get('/api/v1/scholarships/:id/requirements', controller.getRequirements);
    protectedRoutes.post('/api/v1/scholarships/:id/requirements', controller.addManualRequirement);
    protectedRoutes.delete(
      '/api/v1/scholarships/requirements/:requirementId',
      controller.deleteRequirement
    );

    // Eligibility Matching & Scoring
    protectedRoutes.post('/api/v1/scholarships/:id/eligibility/check', controller.evaluateEligibility);
    protectedRoutes.get('/api/v1/scholarships/:id/eligibility', controller.getEligibilityResult);
  });
};
