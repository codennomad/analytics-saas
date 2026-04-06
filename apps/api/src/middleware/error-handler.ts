import type { FastifyRequest, FastifyReply } from 'fastify';
import type { FastifyError } from 'fastify';
import { AppError } from '../errors';

export function errorHandler(
  error: FastifyError | AppError,
  request: FastifyRequest,
  reply: FastifyReply,
): void {
  // Validation errors (from Fastify/Zod)
  if ('validation' in error && error.validation != null) {
    void reply.status(422).send({
      code: 'VALIDATION_ERROR',
      message: 'Request validation failed',
      details: error.validation,
    });
    return;
  }

  // AppError (domain errors)
  if (error instanceof AppError) {
    void reply.status(error.statusCode).send({
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    });
    return;
  }

  // Unknown errors — log and return generic 500
  request.log.error({ err: error }, 'Unhandled error');
  void reply.status(500).send({
    code: 'INTERNAL_ERROR',
    message: 'Internal server error',
  });
}
