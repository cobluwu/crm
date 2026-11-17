import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';

function extractCleanMessage(raw: string, fallback: string): string {
  const match = raw.match(/ERROR:\s*([^\n\r]+)/i);
  if (match && match[1] && match[1].trim().length > 0) {
    return match[1].trim();
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines[0] || fallback;
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<Request>();
    const response = ctx.getResponse<Response>();
    const requestId = (request.headers['x-request-id'] as string) || 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();

      if (typeof body === 'string') {
        message = body;
      } else if (typeof body === 'object' && body !== null) {
        const obj = body as Record<string, unknown>;
        message = (obj['message'] as string) ?? message;
        details = obj['details'];
      }

      code = HttpExceptionFilter.codeFor(status);
    } else {
      const rawMessage =
        exception instanceof Error ? exception.message : String(exception);

      if (
        rawMessage.includes('Only workspace owners') ||
        rawMessage.includes('violates row-level security policy') ||
        rawMessage.includes('permission denied') ||
        rawMessage.includes('Authentication required') ||
        rawMessage.includes('Invitation email does not match')
      ) {
        status = HttpStatus.FORBIDDEN;
        code = 'FORBIDDEN';
        message = extractCleanMessage(rawMessage, 'Forbidden');
      } else if (
        rawMessage.includes('Cannot remove or demote the last remaining') ||
        rawMessage.includes('Invitation has expired')
      ) {
        status = HttpStatus.BAD_REQUEST;
        code = 'BAD_REQUEST';
        message = extractCleanMessage(rawMessage, 'Bad Request');
      } else if (
        rawMessage.includes('Invitation has already been accepted') ||
        rawMessage.includes('Workspace slug already taken') ||
        rawMessage.includes('Email already registered') ||
        (exception instanceof Prisma.PrismaClientKnownRequestError &&
          exception.code === 'P2002')
      ) {
        status = HttpStatus.CONFLICT;
        code = 'CONFLICT';
        message = extractCleanMessage(rawMessage, 'Conflict');
      } else if (
        exception instanceof Prisma.PrismaClientKnownRequestError &&
        exception.code === 'P2025'
      ) {
        status = HttpStatus.NOT_FOUND;
        code = 'NOT_FOUND';
        message = 'Resource not found';
      } else {
        // Unknown or unexpected internal error: log server-side with request ID
        this.logger.error(
          `[${requestId}] Unhandled exception: ${
            exception instanceof Error ? exception.message : String(exception)
          }`,
          exception instanceof Error ? exception.stack : undefined,
        );
      }
    }

    response.status(status).json({
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
      },
    });
  }

  private static codeFor(status: number): string {
    const map: Record<number, string> = {
      400: 'BAD_REQUEST',
      401: 'UNAUTHORIZED',
      403: 'FORBIDDEN',
      404: 'NOT_FOUND',
      409: 'CONFLICT',
      422: 'UNPROCESSABLE_ENTITY',
      429: 'TOO_MANY_REQUESTS',
      500: 'INTERNAL_ERROR',
      503: 'SERVICE_UNAVAILABLE',
    };
    return map[status] ?? 'UNKNOWN_ERROR';
  }
}
